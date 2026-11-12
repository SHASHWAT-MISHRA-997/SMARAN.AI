import sys
import threading
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pytest
from fastapi import FastAPI, APIRouter
from fastapi.testclient import TestClient
from app import media_library as lib

@pytest.fixture
def setup(tmp_path, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, 'DATA_DIR', str(tmp_path))
    jobs = {}
    router = APIRouter(prefix='/api/image')
    lib.attach(router,'image',jobs,threading.Lock())
    app=FastAPI(); app.include_router(router)
    folder=tmp_path/'images'; folder.mkdir()
    return TestClient(app), folder, jobs

def test_legacy_files_survive_restart_and_rename(setup):
    client, folder, jobs=setup
    (folder/'abcdef123456.png').write_bytes(b'picture')
    assert client.get('/api/image/library').json()['items'][0]['id']=='abcdef123456'
    assert client.patch('/api/image/library/abcdef123456',json={'name':'My scene'}).status_code==200
    jobs.clear()
    assert client.get('/api/image/library').json()['items'][0]['name']=='My scene'

def test_delete_removes_file_metadata_and_job_references(setup):
    client,folder,jobs=setup
    (folder/'abcdef123456-1.png').write_bytes(b'picture')
    lib.remember('image','abcdef123456-1',prompt='two people')
    jobs['abcdef123456']={'status':'completed','result':{'files':['abcdef123456-1']}}
    assert client.delete('/api/image/library/abcdef123456-1').status_code==200
    assert list(folder.iterdir())==[]
    assert jobs['abcdef123456']['result']['files']==[]
    assert client.get('/api/image/library').json()['items']==[]

def test_running_files_and_foreign_names_are_not_exposed(setup):
    client,folder,jobs=setup
    for name in ['abcdef123456.png','photo.png','abcdef123456-longer.mp4']:
        (folder/name).write_bytes(b'x')
    jobs['abcdef123456']={'status':'running'}
    assert client.get('/api/image/library').json()['items']==[]
    assert client.delete('/api/image/library/abcdef123456').status_code==409
    assert client.patch('/api/image/library/photo',json={'name':'oops'}).status_code==404
    assert (folder/'photo.png').exists()

def test_whitespace_name_is_rejected(setup):
    client,folder,_=setup
    (folder/'abcdef123456.png').write_bytes(b'x')
    assert client.patch('/api/image/library/abcdef123456',json={'name':'   '}).status_code==400

from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
from app.config import settings
from app.companion import get_current_user_dep
from app.main import app

@pytest.fixture
def session(tmp_path,monkeypatch):
    monkeypatch.setattr(settings,'DATA_DIR',str(tmp_path))
    owner={'id':1}
    app.dependency_overrides[get_current_user_dep]=lambda:SimpleNamespace(id=owner['id'])
    yield TestClient(app,client=('127.0.0.1',50000)),owner
    app.dependency_overrides.pop(get_current_user_dep,None)

def test_partial_work_survives_new_connections_and_can_be_renamed_edited_deleted(session):
    client,_=session
    original={'prompt':'Design a library','content':'<html>saved partial work</html>','state':'generating'}
    saved=client.post('/api/design/projects',json=original).json();ident=saved['id']
    # Every endpoint opens a fresh database connection, as after an app restart.
    reopened=client.get('/api/design/projects/'+ident).json()
    assert reopened['content']==original['content'] and reopened['state']=='generating'
    listing=client.get('/api/design/projects').json()['projects']
    assert listing[0]['id']==ident and 'content' not in listing[0]
    assert client.patch('/api/design/projects/'+ident,json={'name':'My library'}).status_code==200
    edited=client.put('/api/design/projects/'+ident,json={**original,'content':'<html>refined work</html>','version':1,'state':'ready'})
    assert edited.status_code==200 and edited.json()['name']=='My library'
    assert client.get('/api/design/projects/'+ident).json()['content']=='<html>refined work</html>'
    assert client.delete('/api/design/projects/'+ident).status_code==200
    assert client.get('/api/design/projects/'+ident).status_code==404
    assert client.put('/api/design/projects/'+ident,json={**original,'version':2}).status_code==404

def test_stale_saves_cannot_replace_a_newer_design_or_cross_accounts(session):
    client,owner=session
    saved=client.post('/api/design/projects',json={'content':'first'}).json();url='/api/design/projects/'+saved['id']
    assert client.put(url,json={'content':'newer','version':1}).status_code==200
    assert client.put(url,json={'content':'stale','version':1}).status_code==409
    assert client.get(url).json()['content']=='newer'
    owner['id']=2
    assert client.get('/api/design/projects').json()['projects']==[]
    for method,body in [('get',None),('put',{'content':'bad','version':2}),('patch',{'name':'bad'}),('delete',None)]:
        response=getattr(client,method)(url,**({'json':body} if body else {}))
        assert response.status_code==404

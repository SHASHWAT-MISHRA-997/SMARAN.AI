import json
from pathlib import Path
import sys
import time

import pytest
from app import cloud_media, local_media, resource_budget

@pytest.fixture(autouse=True)
def ample_test_memory(monkeypatch):
    monkeypatch.setattr(resource_budget,'available_memory',lambda:16*1024**3)

def test_unconfigured_local_engine_never_calls_a_cloud_provider(monkeypatch,tmp_path):
    monkeypatch.setattr(local_media,'configuration',lambda:None)
    monkeypatch.setattr(cloud_media.httpx,'post',lambda *a,**k:pytest.fail('No cloud fallback is allowed'))
    with pytest.raises(cloud_media.CloudMediaError,match='not configured') as error:
        cloud_media.generate_image('local','sdxl-base-1.0','a mountain','1:1',str(tmp_path/'out.png'),lambda _:None)
    assert error.value.retryable is False

def test_local_stop_terminates_only_its_worker_and_discards_late_output(monkeypatch,tmp_path):
    worker=tmp_path/'worker.py'
    worker.write_text("import json,sys,time\nr=json.load(sys.stdin)\nprint(json.dumps({'type':'loading'}),flush=True)\ntime.sleep(20)\nopen(r['output'],'wb').write(b'late')\n",encoding='utf-8')
    monkeypatch.setattr(local_media,'configuration',lambda:{'python':sys.executable,'model_path':str(tmp_path)})
    monkeypatch.setattr(local_media,'_worker_path',lambda:worker)
    stopped=[]
    def note(message):
        if 'Loading SDXL' in message: stopped.append(True)
    output=tmp_path/'late.png'; began=time.monotonic()
    with pytest.raises(cloud_media.CloudMediaError,match='Stopped'):
        local_media.generate_image('sdxl-base-1.0','a mountain','1:1',str(output),note,'standard',42,lambda:bool(stopped))
    assert time.monotonic()-began<5
    assert not output.exists()
    assert local_media._gpu_lock.acquire(blocking=False)
    local_media._gpu_lock.release()

def test_local_progress_and_output_use_offline_worker_contract(monkeypatch,tmp_path):
    worker=tmp_path/'worker.py'
    worker.write_text("import json,sys,os\nr=json.load(sys.stdin)\nassert os.environ['HF_HUB_OFFLINE']=='1'\nassert 'FAKE_API_KEY' not in os.environ\nassert r['width']==1024 and r['height']==576\nprint(json.dumps({'type':'progress','step':1,'total':12}),flush=True)\nopen(r['output'],'wb').write(b'fixture')\nprint(json.dumps({'type':'complete'}),flush=True)\n",encoding='utf-8')
    monkeypatch.setattr(local_media,'configuration',lambda:{'python':sys.executable,'model_path':str(tmp_path)})
    monkeypatch.setattr(local_media,'_worker_path',lambda:worker)
    monkeypatch.setenv('FAKE_API_KEY','not-a-real-secret')
    output=tmp_path/'output.png'; notes=[]
    result=local_media.generate_image('sdxl-base-1.0','a mountain','16:9',str(output),notes.append,'speed',42)
    assert result['used']==('local','sdxl-base-1.0')
    assert output.read_bytes()==b'fixture'
    assert 'Local image: step 1 of 12.' in notes


def test_low_memory_preflight_does_not_launch_a_worker_or_cloud_call(monkeypatch,tmp_path):
    monkeypatch.setattr(local_media,'configuration',lambda:{'python':sys.executable,'model_path':str(tmp_path)})
    monkeypatch.setattr(resource_budget,'available_memory',lambda:2*1024**3)
    monkeypatch.setattr(local_media.subprocess,'Popen',lambda *a,**k:pytest.fail('Worker must not launch'))
    monkeypatch.setattr(cloud_media.httpx,'post',lambda *a,**k:pytest.fail('No cloud fallback'))
    with pytest.raises(cloud_media.CloudMediaError,match='8 GB of free'):
        local_media.generate_image('sdxl-base-1.0','a mountain','1:1',str(tmp_path/'out.png'),lambda _:None,'standard',42)
    assert local_media._gpu_lock.acquire(blocking=False)
    local_media._gpu_lock.release()


def test_lighter_model_can_use_its_smaller_budget_without_relaxing_sdxl(monkeypatch):
    monkeypatch.setattr(resource_budget,'available_memory',lambda:6.5*1024**3)
    resource_budget.MemoryBudget(minimum_start_gib=6).before_start()
    with pytest.raises(resource_budget.MemoryPressure,match='8 GB'):
        resource_budget.MemoryBudget().before_start()
    monkeypatch.setattr(resource_budget,'available_memory',lambda:0)
    with pytest.raises(resource_budget.MemoryPressure,match='keep this PC responsive'):
        resource_budget.MemoryBudget(minimum_start_gib=6).check()


def test_runtime_memory_pressure_stops_only_the_owned_worker(monkeypatch,tmp_path):
    worker=tmp_path/'worker.py'
    worker.write_text("import json,sys,time\nr=json.load(sys.stdin)\nprint(json.dumps({'type':'loading'}),flush=True)\ntime.sleep(20)\nopen(r['output'],'wb').write(b'late')\n",encoding='utf-8')
    monkeypatch.setattr(local_media,'configuration',lambda:{'python':sys.executable,'model_path':str(tmp_path)})
    monkeypatch.setattr(local_media,'_worker_path',lambda:worker)
    pressure=[]
    monkeypatch.setattr(resource_budget,'available_memory',lambda:0 if pressure else 16*1024**3)
    def note(message):
        if 'Loading SDXL' in message:pressure.append(True)
    output=tmp_path/'late.png';began=time.monotonic()
    with pytest.raises(cloud_media.CloudMediaError,match='keep this PC responsive'):
        local_media.generate_image('sdxl-base-1.0','a mountain','1:1',str(output),note,'standard',42)
    assert time.monotonic()-began<5
    assert not output.exists()
    assert local_media._gpu_lock.acquire(blocking=False)
    local_media._gpu_lock.release()

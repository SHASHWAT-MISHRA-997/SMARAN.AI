import asyncio
import threading
import time
from pathlib import Path

from app import cloud_media
from app.imaging import routes as images
from app.video import routes as videos


def record(ident):
    return dict(id=ident,status='running',messages=[],result=None,error=None,started=time.time(),updated=time.time())


def test_image_stop_returns_before_provider_finishes_and_drops_late_output(monkeypatch,tmp_path):
    entered=threading.Event(); release=threading.Event(); calls=[]
    def provider(*args,**kwargs):
        calls.append(args[4]); entered.set(); assert release.wait(3)
        Path(args[4]).write_bytes(b'late image')
        return {'path':args[4]}
    monkeypatch.setattr(cloud_media,'generate_image',provider)
    ident='aa0123456789'; images._jobs[ident]=record(ident)
    worker=threading.Thread(target=images._run_cloud,args=(ident,images.CloudImageRequest(prompt='a mountain',count=4),str(tmp_path/(ident+'.png'))))
    worker.start()
    try:
        assert entered.wait(2)
        assert asyncio.run(images.stop_job(ident))=={'status':'stopped'}
        assert worker.is_alive()
        assert images._jobs[ident]['status']=='stopped'
    finally:
        release.set(); worker.join(3)
    assert not worker.is_alive()
    assert len(calls)==1
    assert images._jobs[ident]['status']=='stopped'
    assert not list(tmp_path.iterdir())


def test_quota_failure_stops_batch_without_retrying_every_image(monkeypatch,tmp_path):
    calls=[]
    def refused(*args,**kwargs):
        calls.append(1)
        raise cloud_media.CloudMediaError('Google quota is used up.',retryable=False,status=429)
    monkeypatch.setattr(cloud_media,'generate_image',refused)
    ident='bb0123456789'; images._jobs[ident]=record(ident)
    images._run_cloud(ident,images.CloudImageRequest(prompt='a mountain',provider='gemini',count=4),str(tmp_path/(ident+'.png')))
    assert len(calls)==1
    assert images._jobs[ident]['status']=='failed'
    assert 'quota' in images._jobs[ident]['error']


def test_video_stop_does_not_resurrect_a_late_provider_result(monkeypatch,tmp_path):
    entered=threading.Event(); release=threading.Event()
    def provider(*args,**kwargs):
        entered.set(); assert release.wait(3)
        Path(args[5]).write_bytes(b'late video')
        return {'path':args[5]}
    monkeypatch.setattr(cloud_media,'generate_video',provider)
    ident='cc0123456789'; videos._jobs[ident]=record(ident)
    worker=threading.Thread(target=videos._run_cloud,args=(ident,videos.CloudRequest(prompt='a mountain',provider='gemini'),str(tmp_path/(ident+'.mp4'))))
    worker.start()
    try:
        assert entered.wait(2)
        assert asyncio.run(videos.stop(ident))=={'status':'stopped'}
        assert worker.is_alive()
    finally:
        release.set(); worker.join(3)
    assert videos._jobs[ident]['status']=='stopped'
    assert not list(tmp_path.iterdir())

import sys, base64
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import pytest
from app import cloud_media as media

class Response:
    status_code=200
    def __init__(self,data): self.data=data
    def json(self): return self.data

def test_video_retains_native_audio_and_request_dialogue(monkeypatch,tmp_path):
    monkeypatch.setenv('GEMINI_API_KEY','test-only')
    seen=[]
    raw=b'\x00\x00\x00\x18ftypisomnative-audio-video'
    def post(url,**kwargs):
        seen.append((url,kwargs))
        return Response({'steps':[{'type':'thought','content':[{'type':'video','data':'ignore'}]},
                                  {'type':'model_output','content':[{'type':'video','data':base64.b64encode(raw).decode()}]}]})
    monkeypatch.setattr(media.httpx,'post',post)
    out=tmp_path/'clip.mp4'
    prompt='Two people. Mother says: beta, aao. Slow dolly shot.'
    result=media.generate_video('gemini','gemini-omni-1.2-flash',prompt,'9:16',15,str(out),lambda _:None)
    assert result['native_audio'] and out.read_bytes()==raw
    assert seen[0][1]['json']['input']==prompt
    assert seen[0][1]['json']['response_format']['duration']=='15s'
    assert seen[0][1]['json']['response_format']['aspect_ratio']=='9:16'

def test_no_fallback_or_fake_video_when_google_returns_text(monkeypatch,tmp_path):
    monkeypatch.setenv('GEMINI_API_KEY','test-only')
    monkeypatch.setattr(media.httpx,'post',lambda *a,**k:Response({'steps':[]}))
    out=tmp_path/'clip.mp4'
    with pytest.raises(media.CloudMediaError,match='no video'):
        media.generate_video('gemini','gemini-omni-1.2-flash','a lake','9:16',5,str(out),lambda _:None)
    assert not out.exists()

def test_unsupported_video_shape_is_rejected_before_spending(monkeypatch,tmp_path):
    monkeypatch.setattr(media.httpx,'post',lambda *a,**k:pytest.fail('must not call API'))
    with pytest.raises(media.CloudMediaError,match='supports'):
        media.generate_video('gemini','gemini-omni-1.2-flash','a lake','1:1',15,str(tmp_path/'x.mp4'),lambda _:None)

def test_unknown_hf_error_is_not_called_definite_quota():
    error=media._space_error('LTX','null')
    assert 'exact cause is unknown' in error
    assert 'almost always' not in error

def test_no_silent_logo_fallback_when_authenticated_credit_runs_out(monkeypatch,tmp_path):
    monkeypatch.setenv('POLLINATIONS_API_KEY','test-only')
    calls=[]
    class Refused:
        status_code=402
        headers={'content-type':'application/json'}
        text='{}'
    def get(*args,**kwargs): calls.append(kwargs); return Refused()
    monkeypatch.setattr(media.httpx,'get',get)
    with pytest.raises(media.CloudMediaError,match='fallback was not used'):
        media.generate_image('pollinations','image-model','a village','9:16',str(tmp_path/'x.png'),lambda _:None)
    assert len(calls)==1

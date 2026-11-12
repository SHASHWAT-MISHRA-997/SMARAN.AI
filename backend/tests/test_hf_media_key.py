import asyncio
import httpx
import pytest
from fastapi import HTTPException
from app.hf_media_key import verify

def test_spaces_token_does_not_require_unrelated_inference_grant(monkeypatch):
    async def get(self,url,**kwargs):
        assert url=='https://huggingface.co/api/whoami-v2'
        return httpx.Response(200,json={'auth':{'accessToken':{'role':'fineGrained','fineGrained':{'global':[]}}}})
    monkeypatch.setattr(httpx.AsyncClient,'get',get)
    assert asyncio.run(verify('test-only'))==(['huggingface-spaces'],False)

def test_invalid_token_is_not_saved_as_verified(monkeypatch):
    async def get(self,*args,**kwargs): return httpx.Response(401)
    monkeypatch.setattr(httpx.AsyncClient,'get',get)
    with pytest.raises(HTTPException) as err: asyncio.run(verify('test-only'))
    assert err.value.status_code==401

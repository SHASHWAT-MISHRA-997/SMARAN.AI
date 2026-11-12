"""Spaces tokens are authenticated without requiring unrelated chat-inference grants."""
import httpx
from fastapi import HTTPException

async def verify(api_key):
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.get('https://huggingface.co/api/whoami-v2', headers={'Authorization': f'Bearer {api_key}'})
    if response.status_code in (401,403):
        raise HTTPException(401, 'Hugging Face did not accept this token.')
    if response.status_code != 200:
        raise HTTPException(502, 'Hugging Face could not verify the token. Try later.')
    data = response.json()
    if not (data.get('auth') or {}).get('accessToken'):
        raise HTTPException(401, 'Hugging Face did not verify a user access token.')
    return ['huggingface-spaces'], False

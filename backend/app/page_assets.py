"""Account-scoped page media. Original bytes are never exposed across accounts."""
import hashlib
import io
import re
from pathlib import Path

from fastapi import HTTPException
from app.config import settings

MAX_FILE = 25 * 1024 * 1024
ASSET = re.compile(r'^/api/pages/assets/([a-f0-9]{64}\.(?:png|jpg|gif|webp|mp4|webm))$')
TYPES = {'png':'image/png','jpg':'image/jpeg','gif':'image/gif','webp':'image/webp',
         'mp4':'video/mp4','webm':'video/webm'}

def folder(user_id):
    root = Path(settings.DATA_DIR)/'pages'/str(int(user_id))/'assets'
    root.mkdir(parents=True, exist_ok=True)
    return root

def store(user_id, data, name='media'):
    if not data or len(data)>MAX_FILE:
        raise HTTPException(413,'Media must be non-empty and at most 25 MB.')
    extension = None
    if len(data)>12 and data[4:8]==b'ftyp':
        extension='mp4'
    elif data.startswith(b'\x1aE\xdf\xa3') and b'webm' in data[:4096]:
        extension='webm'
    else:
        from PIL import Image
        try:
            image=Image.open(io.BytesIO(data))
            if image.width*image.height>36_000_000 or getattr(image,'n_frames',1)>500:
                raise ValueError('Image is too large')
            extension={'PNG':'png','JPEG':'jpg','GIF':'gif','WEBP':'webp'}.get(image.format)
            image.verify()
        except Exception:
            raise HTTPException(400,'Use a valid PNG, JPEG, GIF, WebP, MP4 or WebM file.') from None
    if not extension:
        raise HTTPException(400,'This media format is not supported.')
    ident=hashlib.sha256(data).hexdigest()+'.'+extension
    root=folder(user_id)
    target=root/ident
    if not target.exists():
        # Immutable, content-addressed name; no uploaded filename becomes a path.
        import os, tempfile
        fd, temporary=tempfile.mkstemp(dir=root,suffix='.pending')
        try:
            with os.fdopen(fd,'wb') as out: out.write(data)
            os.replace(temporary,target)
        finally:
            Path(temporary).unlink(missing_ok=True)
    return {'url':'/api/pages/assets/'+ident,'kind':'video' if extension in ('mp4','webm') else 'gif' if extension=='gif' else 'photo',
            'name':Path(name).name[:120], 'bytes':len(data)}

def read(user_id, url):
    matched=ASSET.fullmatch(url or '')
    if not matched:
        raise HTTPException(404,'No such page media.')
    target=folder(user_id)/matched[1]
    if not target.is_file():
        raise HTTPException(404,'No such page media in this account.')
    return target.read_bytes(),TYPES[target.suffix[1:]]

def picture_bytes(url, user_id=None):
    if ASSET.fullmatch(url or ''):
        if user_id is None: return None
        data,mime=read(user_id,url)
        return data if mime.startswith('image/') else None
    # Generated URLs are untrusted. Block local/metadata networks and check
    # every redirect; stream with a byte cap instead of buffering an entire URL.
    from app.utils import _validate_public_url
    import httpx
    from urllib.parse import urljoin
    current=url
    for _ in range(5):
        _validate_public_url(current)
        with httpx.stream('GET',current,headers={'User-Agent':'SMARAN.AI page media'},
                          timeout=12,follow_redirects=False) as response:
            if response.is_redirect:
                current=urljoin(current,response.headers.get('location',''))
                continue
            response.raise_for_status()
            if not response.headers.get('content-type','').startswith('image/'):
                return None
            data=bytearray()
            for chunk in response.iter_bytes():
                data.extend(chunk)
                if len(data)>MAX_FILE: return None
            return bytes(data)
    return None

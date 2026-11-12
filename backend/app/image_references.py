"""Private, local-only reference photos for the offline image worker."""
import hashlib
import io
import os
from pathlib import Path
import re
import tempfile
from fastapi import HTTPException
from app.config import settings

MAX_BYTES=10*1024*1024

def folder(owner):
    target=Path(settings.DATA_DIR)/'image-references'/str(int(owner))
    target.mkdir(parents=True,exist_ok=True)
    return target

def save(owner,data):
    if not data or len(data)>MAX_BYTES:raise HTTPException(413,'Choose a reference image under 10 MB.')
    from PIL import Image,ImageOps
    try:
        image=Image.open(io.BytesIO(data))
        if image.width*image.height>16_000_000 or image.format not in ('PNG','JPEG','WEBP'):
            raise ValueError('Unsupported reference')
        image=ImageOps.exif_transpose(image).convert('RGB')
        # Bound storage and inference memory; preserve the entire photograph.
        image.thumbnail((2048,2048))
        output=io.BytesIO();image.save(output,format='PNG');clean=output.getvalue()
    except Exception:
        raise HTTPException(400,'Use a valid PNG, JPEG or WebP reference photo up to 16 megapixels.') from None
    ident=hashlib.sha256(clean).hexdigest()
    root=folder(owner);target=root/(ident+'.png')
    if not target.exists():
        fd,temporary=tempfile.mkstemp(dir=root,suffix='.pending')
        try:
            with os.fdopen(fd,'wb') as handle:handle.write(clean)
            os.replace(temporary,target)
        finally:Path(temporary).unlink(missing_ok=True)
    return {'reference_id':ident,'width':image.width,'height':image.height,'local_only':True}

def resolve(owner,ident):
    if not re.fullmatch('[a-f0-9]{64}',ident or ''):raise HTTPException(404,'No such reference.')
    target=folder(owner)/(ident+'.png')
    if not target.is_file():raise HTTPException(404,'No reference image in this account.')
    return str(target)

import io
from types import SimpleNamespace
import pytest
from PIL import Image
from app import image_references,cloud_media
from app.config import settings
from app.imaging import routes

def test_reference_upload_is_scoped_and_metadata_is_removed(tmp_path,monkeypatch):
    monkeypatch.setattr(settings,'DATA_DIR',str(tmp_path))
    image=Image.new('RGB',(100,60),'green');out=io.BytesIO();image.save(out,format='JPEG',comment=b'private metadata')
    asset=image_references.save(1,out.getvalue());path=image_references.resolve(1,asset['reference_id'])
    assert Image.open(path).info.get('comment') is None
    with pytest.raises(Exception) as failure:image_references.resolve(2,asset['reference_id'])
    assert failure.value.status_code==404

def test_reference_never_reaches_a_cloud_provider(monkeypatch):
    import asyncio
    monkeypatch.setattr(cloud_media,'generate_image',lambda *a,**k:pytest.fail('No cloud generation'))
    request=routes.CloudImageRequest(prompt='a motorcycle',provider='gemini',reference_id='a'*64)
    with pytest.raises(Exception) as failure:asyncio.run(routes.cloud_generate(request,SimpleNamespace(id=1)))
    assert failure.value.status_code==400

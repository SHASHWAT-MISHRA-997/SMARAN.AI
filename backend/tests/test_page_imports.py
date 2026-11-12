import io
import zipfile
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from app import pages, page_assets, page_import
from app.main import app
from app.config import settings
from app.companion import get_current_user_dep

@pytest.fixture
def session(tmp_path,monkeypatch):
    monkeypatch.setattr(settings,'DATA_DIR',str(tmp_path))
    owner={'id':1}
    app.dependency_overrides[get_current_user_dep]=lambda:SimpleNamespace(id=owner['id'])
    yield TestClient(app,client=('127.0.0.1',50000)),owner
    app.dependency_overrides.pop(get_current_user_dep,None)

def png():
    output=io.BytesIO();Image.new('RGB',(80,40),'navy').save(output,format='PNG');return output.getvalue()

def test_word_import_media_survives_export_and_stays_account_scoped(session):
    from docx import Document
    client,owner=session
    doc=Document();doc.add_heading('Solar energy',1);doc.add_paragraph('Panels convert sunlight.')
    doc.add_picture(io.BytesIO(png()))
    source=io.BytesIO();doc.save(source)
    response=client.post('/api/pages/import',files={'file':('solar.docx',source.getvalue())})
    assert response.status_code==200,response.text
    page=response.json();assert 'Solar energy' in page['content']
    media=[block for block in pages.blocks(page['content']) if block['type']=='media']
    assert len(media)==1
    assert client.get(media[0]['url']).content==png()
    exported=client.get(f"/api/pages/{page['id']}/export?format=docx")
    assert exported.status_code==200
    with zipfile.ZipFile(io.BytesIO(exported.content)) as archive:
        assert any(name.startswith('word/media/') for name in archive.namelist())
    html=client.get(f"/api/pages/{page['id']}/export?format=html")
    assert 'data:image/' in html.text
    import pymupdf
    pdf=client.get(f"/api/pages/{page['id']}/export?format=pdf")
    with pymupdf.open(stream=pdf.content,filetype='pdf') as document:
        assert sum(len(sheet.get_images()) for sheet in document)>0
    owner['id']=2
    assert client.get(media[0]['url']).status_code==404

def test_pptx_import_and_export_preserve_picture_and_slide_text(session):
    from pptx import Presentation
    from pptx.util import Inches
    client,_=session
    deck=Presentation();slide=deck.slides.add_slide(deck.slide_layouts[5]);slide.shapes.title.text='Water cycle'
    slide.shapes.add_picture(io.BytesIO(png()),Inches(1),Inches(2),width=Inches(2))
    output=io.BytesIO();deck.save(output)
    response=client.post('/api/pages/import',files={'file':('water.pptx',output.getvalue())})
    assert response.status_code==200,response.text
    page=response.json();assert page['content'].count('# Water cycle')==1
    exported=client.get(f"/api/pages/{page['id']}/export?format=pptx")
    assert exported.status_code==200
    restored=Presentation(io.BytesIO(exported.content))
    assert any(hasattr(shape,'image') for slide in restored.slides for shape in slide.shapes)

def test_office_xml_entities_and_excessive_expansion_are_refused():
    archive=io.BytesIO()
    with zipfile.ZipFile(archive,'w') as out:out.writestr('word/document.xml',b'<!DOCTYPE x [<!ENTITY a SYSTEM "file:///private">]><x/>')
    with pytest.raises(Exception) as error:page_import.guard_archive(archive.getvalue())
    assert error.value.status_code==400

def test_upload_names_cannot_escape_asset_folder(session):
    client,_=session
    response=client.post('/api/pages/assets',files={'file':('../../outside.png',png())})
    assert response.status_code==200
    url=response.json()['url'];assert page_assets.ASSET.fullmatch(url)
    assert client.get(url).content==png()

def test_remote_private_media_is_refused_before_fetch(monkeypatch):
    import socket
    monkeypatch.setattr(socket,'getaddrinfo',lambda *a,**k:[(2,1,6,'',('127.0.0.1',80))])
    with pytest.raises(ValueError,match='blocked'):
        page_assets.picture_bytes('http://example.test/image.png')

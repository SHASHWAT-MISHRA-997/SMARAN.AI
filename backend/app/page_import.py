"""Bounded Office imports into editable blocks, preserving supported embedded media."""
import io
from pathlib import Path
import zipfile
from fastapi import HTTPException
from app import page_assets

MAX_UPLOAD=25*1024*1024

def guard_archive(data):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries=archive.infolist()
            if len(entries)>5000 or sum(x.file_size for x in entries)>128*1024*1024:
                raise ValueError('Archive expands beyond supported limits')
            for entry in entries:
                if entry.flag_bits&1 or entry.file_size>40*1024*1024:
                    raise ValueError('Encrypted or oversized archive entry')
                if entry.filename.endswith(('.xml','.rels')):
                    text=archive.read(entry)
                    if b'<!DOCTYPE' in text.upper() or b'<!ENTITY' in text.upper():
                        raise ValueError('External XML entities are not accepted')
    except (ValueError,zipfile.BadZipFile,RuntimeError):
        raise HTTPException(400,'This Office file is damaged, encrypted or exceeds safe import limits.') from None

def _caption(text):
    return str(text or 'Imported media').replace('[','(').replace(']',')').replace('\n',' ')[:180]

def _media_line(user_id, data, filename, caption=''):
    asset=page_assets.store(user_id,data,filename)
    return f"![{asset['kind']}: {_caption(caption or asset['name'])}]({asset['url']})"

def from_upload(name,data,user_id):
    if not data or len(data)>MAX_UPLOAD:
        raise HTTPException(413,'Choose a non-empty document under 25 MB.')
    suffix=Path(name).suffix.lower()
    if suffix not in ('.docx','.pptx'):
        raise HTTPException(400,'Import Word .docx, PowerPoint .pptx, Excel .xlsx or CSV.')
    guard_archive(data)
    title=Path(name).stem[:200] or 'Imported document'
    lines=[]
    warnings=[]
    try:
        if suffix=='.docx':
            from docx import Document
            from docx.oxml.ns import qn
            doc=Document(io.BytesIO(data))
            for child in doc.element.body:
                if child.tag==qn('w:p'):
                    from docx.text.paragraph import Paragraph
                    paragraph=Paragraph(child,doc)
                    text=paragraph.text.strip()
                    style=paragraph.style.name if paragraph.style else ''
                    prefix=''
                    if style.startswith('Heading '):
                        try: prefix='#'*min(3,int(style.split()[-1]))+' '
                        except ValueError: prefix=''
                    elif style.startswith('List'): prefix='- '
                    if text: lines.append(prefix+text)
                    for blip in child.iter(qn('a:blip')):
                        relation=blip.get(qn('r:embed'))
                        part=doc.part.related_parts.get(relation)
                        if part:
                            try: lines.append(_media_line(user_id,part.blob,str(part.partname)))
                            except HTTPException: warnings.append('An unsupported embedded image was skipped.')
                elif child.tag==qn('w:tbl'):
                    from docx.table import Table
                    for row in Table(child,doc).rows:
                        lines.append(' | '.join(cell.text.replace('\n',' ') for cell in row.cells))
        else:
            from pptx import Presentation
            deck=Presentation(io.BytesIO(data))
            if len(deck.slides)>250: raise HTTPException(400,'Import at most 250 slides at a time.')
            for number,slide in enumerate(deck.slides,1):
                heading=slide.shapes.title.text if slide.shapes.title else f'Slide {number}'
                lines.append('# '+heading.replace('\n',' '))
                for shape in slide.shapes:
                    if slide.shapes.title is not None and shape.shape_id==slide.shapes.title.shape_id: continue
                    if shape.has_text_frame:
                        lines.extend(p.text for p in shape.text_frame.paragraphs if p.text.strip())
                    if shape.has_table:
                        lines.extend(' | '.join(c.text.replace('\n',' ') for c in row.cells) for row in shape.table.rows)
                    if hasattr(shape,'image'):
                        try: lines.append(_media_line(user_id,shape.image.blob,'slide-image.'+shape.image.ext))
                        except HTTPException: warnings.append(f'An unsupported image on slide {number} was skipped.')
                    # Relationships resolve bytes from the uploaded package only.
                    # Never fetch linked external media or follow document URLs.
                    for node in shape._element.iter():
                        local=node.tag.rsplit('}',1)[-1]
                        if local not in ('videoFile','media'): continue
                        for key,value in node.attrib.items():
                            if key.rsplit('}',1)[-1] not in ('embed','link'): continue
                            relation=slide.part.rels.get(value)
                            if relation and not relation.is_external:
                                try: lines.append(_media_line(user_id,relation.target_part.blob,'slide-video.mp4'))
                                except HTTPException: warnings.append(f'An unsupported video on slide {number} was skipped.')
                lines.append('')
    except HTTPException: raise
    except Exception:
        raise HTTPException(400,'This document could not be read. Save it as a standard .docx or .pptx file and retry.') from None
    content='\n'.join(lines).strip()
    if len(content)>2_000_000: raise HTTPException(413,'The imported document has too much text.')
    return title,content,list(dict.fromkeys(warnings))+['Imported as editable content; original Office layout, animations and unsupported objects may differ.']

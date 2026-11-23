"""Durable local media catalogue, including files made before the library existed."""
import json
import os
import re
import threading
from pathlib import Path
from fastapi import HTTPException
from pydantic import BaseModel, Field

_lock = threading.RLock()
_ID = re.compile(r"[a-f0-9]{12}(-[1-3])?")

def folder(kind):
    from app.config import settings
    return Path(settings.DATA_DIR) / ('images' if kind == 'image' else 'video')

def paths(kind, ident):
    if not _ID.fullmatch(ident) or (kind == 'video' and '-' in ident):
        raise HTTPException(404, 'No such media.')
    return [folder(kind) / (ident + ext) for ext in (('.png', '.jpg') if kind == 'image' else ('.mp4',))]

def remember(kind, ident, directory=None, **metadata):
    with _lock:
        target = (Path(directory) if directory is not None else folder(kind)) / (ident + '.json')
        target.parent.mkdir(parents=True, exist_ok=True)
        old = {}
        if target.exists():
            try: old = json.loads(target.read_text(encoding='utf-8'))
            except (OSError, ValueError): pass
        temp = target.with_suffix('.json.tmp')
        temp.write_text(json.dumps({**old, **metadata}, ensure_ascii=False), encoding='utf-8')
        os.replace(temp, target)

def listing(kind, jobs):
    result = []
    with _lock:
        for path in folder(kind).glob('*'):
            if path.suffix.lower() not in (('.png', '.jpg') if kind == 'image' else ('.mp4',)):
                continue
            ident = path.stem
            if not _ID.fullmatch(ident) or path.is_symlink() or not path.stat().st_size:
                continue
            if jobs.get(ident.split('-')[0], {}).get('status') == 'running':
                continue
            meta = {}
            try: meta = json.loads(path.with_suffix('.json').read_text(encoding='utf-8'))
            except (OSError, ValueError): pass
            result.append({'id': ident, 'name': meta.get('name') or f'{kind.title()} {ident}',
                           'prompt': meta.get('prompt', ''), 'provider': meta.get('provider', ''),
                           'model': meta.get('model', ''), 'created': path.stat().st_mtime,
                           'bytes': path.stat().st_size,
                           **({'has_svg': True} if kind == 'image' and (bool(meta.get('has_svg')) or (folder(kind) / (ident + '.svg')).is_file()) else {}),
                           **({'dpi': meta['dpi']} if meta.get('dpi') else {})})
    return sorted(result, key=lambda x: x['created'], reverse=True)

class Rename(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)

def attach(router, kind, jobs, jobs_lock):
    @router.get('/library')
    def library():
        with jobs_lock:
            return {'items': listing(kind, jobs)}

    @router.patch('/library/{ident}')
    def rename(ident: str, req: Rename):
        if not any(p.is_file() and not p.is_symlink() for p in paths(kind, ident)):
            raise HTTPException(404, 'No such media.')
        name = req.name.strip()
        if not name:
            raise HTTPException(400, 'Enter a name.')
        remember(kind, ident, name=name)
        return {'id': ident, 'name': name}

    @router.delete('/library/{ident}')
    def delete(ident: str):
        candidates = paths(kind, ident)
        with jobs_lock, _lock:
            if jobs.get(ident.split('-')[0], {}).get('status') == 'running':
                raise HTTPException(409, 'Wait for generation to finish before deleting.')
            for path in candidates:
                if path.is_symlink():
                    raise HTTPException(400, 'Linked files cannot be deleted here.')
            for path in candidates:
                path.unlink(missing_ok=True)
            if kind == 'image':
                (folder(kind) / (ident + '.svg')).unlink(missing_ok=True)
            (folder(kind) / (ident + '.json')).unlink(missing_ok=True)
            # Remove in-memory references too, so old job cards cannot redisplay deleted files.
            for record in jobs.values():
                files = (record.get('result') or {}).get('files')
                if files and ident in files:
                    files.remove(ident)
            jobs.pop(ident, None)
        return {'deleted': ident, 'scope': 'this device; exported copies and provider retention are separate'}

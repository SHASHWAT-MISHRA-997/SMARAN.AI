"""Drive: the files SMARAN makes and fetches for you, in one place.

Podcasts, music, research pages and downloads all land here
(DATA_DIR/drive), each with where it came from. It is a folder on this
computer, nothing more - "Open folder" shows it in Explorer - and an index
beside it holds names, kinds and sources.

Serving is careful about one thing: a file in here may have come from the
web or from a model. An HTML or SVG file opened inside the app would run
with the app's own address and cookies, so pages are served with a sandbox
policy (no scripts, an origin of their own) and anything that is not a
picture, a sound, a video, a PDF or plain text is served as a download,
never opened in place.

A file can be shared with the team (app/team.py). Members see shared files
and the files they added; nothing else here.
"""
from __future__ import annotations

import json
import mimetypes
import os
import re
import secrets
import shutil
import threading
import time
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.config import settings

KINDS = ("podcast", "music", "page", "download", "team", "file")
_ID = re.compile(r"^[a-f0-9]{12}$")
_lock = threading.Lock()

#: Opened in place. Everything else downloads.
_INLINE = re.compile(r"^(image/(png|jpeg|gif|webp|bmp)|audio/|video/|application/pdf$|text/plain)")


def root() -> str:
    folder = os.path.join(settings.DATA_DIR, "drive")
    os.makedirs(folder, exist_ok=True)
    return folder


def _index_path() -> str:
    return os.path.join(root(), ".index.json")


def _load() -> Dict[str, Dict]:
    try:
        with open(_index_path(), encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(items: Dict[str, Dict]) -> None:
    tmp = _index_path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(items, fh, indent=1, ensure_ascii=False)
    os.replace(tmp, _index_path())


def safe_name(name: str, fallback: str = "file") -> str:
    """A file name that is only a name: no folders, no device names, no
    characters Windows refuses."""
    name = os.path.basename(str(name or "").replace("\\", "/")).strip().strip(".")
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name)[:120]
    stem = name.split(".")[0].upper()
    if not name or stem in {"CON", "PRN", "AUX", "NUL"} or re.fullmatch(r"(COM|LPT)\d", stem):
        name = fallback
    return name


def _unique(name: str) -> str:
    base, ext = os.path.splitext(name)
    candidate, n = name, 2
    while os.path.exists(os.path.join(root(), candidate)):
        candidate = "%s (%d)%s" % (base, n, ext)
        n += 1
    return candidate


def add(data: bytes = b"", *, name: str, kind: str, source: str = "", meta: Optional[Dict] = None,
        from_path: str = "", owner: Optional[int] = None, shared: bool = False) -> Dict:
    """Put a file in the Drive - bytes, or a file to move in - and index it."""
    if kind not in KINDS:
        raise ValueError("Unknown kind %r." % kind)
    with _lock:
        filename = _unique(safe_name(name))
        target = os.path.join(root(), filename)
        if from_path:
            shutil.move(from_path, target)
        else:
            with open(target, "wb") as fh:
                fh.write(data)
        item = {
            "id": secrets.token_hex(6), "name": filename, "kind": kind, "file": filename,
            "size": os.path.getsize(target),
            "mime": mimetypes.guess_type(filename)[0] or "application/octet-stream",
            "created": time.time(), "source": str(source or "")[:2000], "meta": meta or {},
            "owner": owner, "shared": bool(shared),
        }
        items = _load()
        items[item["id"]] = item
        _save(items)
        return item


def listing(kind: str = "", query: str = "", *, visible_to: Optional[int] = None,
            member: bool = False) -> List[Dict]:
    """Newest first. A team member sees shared files and their own."""
    items = list(_load().values())
    if member:
        items = [i for i in items if i.get("shared") or i.get("owner") == visible_to]
    if kind:
        items = [i for i in items if i["kind"] == kind]
    if query:
        q = query.lower()
        items = [i for i in items if q in i["name"].lower() or q in str(i.get("source", "")).lower()
                 or q in json.dumps(i.get("meta") or {}, ensure_ascii=False).lower()]
    return sorted(items, key=lambda i: i["created"], reverse=True)


def get(item_id: str) -> Optional[Dict]:
    if not _ID.match(item_id or ""):
        return None
    return _load().get(item_id)


def path(item: Dict) -> str:
    """The file on disk - and only ever inside the Drive folder."""
    full = os.path.realpath(os.path.join(root(), item["file"]))
    if os.path.dirname(full) != os.path.realpath(root()):
        raise ValueError("outside the drive")
    return full


def update(item_id: str, **fields) -> Dict:
    with _lock:
        items = _load()
        item = items.get(item_id)
        if item is None:
            raise KeyError(item_id)
        if "name" in fields and fields["name"]:
            new = _unique(safe_name(fields["name"]))
            if os.path.splitext(new)[1].lower() != os.path.splitext(item["file"])[1].lower():
                new = _unique(safe_name(fields["name"]) + os.path.splitext(item["file"])[1])
            os.replace(path(item), os.path.join(root(), new))
            item["file"] = item["name"] = new
        if "shared" in fields and fields["shared"] is not None:
            item["shared"] = bool(fields["shared"])
        if "cover" in fields:
            item.setdefault("meta", {})["cover"] = fields["cover"]
        _save(items)
        return item


def remove(item_id: str) -> None:
    with _lock:
        items = _load()
        item = items.pop(item_id, None)
        if item is None:
            raise KeyError(item_id)
        try:
            os.remove(path(item))
        except OSError:
            pass
        _save(items)


def response(item: Dict, download: bool = False) -> FileResponse:
    """The file, served so that nothing in it can act as the app."""
    mime = item.get("mime") or "application/octet-stream"
    headers = {"X-Content-Type-Options": "nosniff"}
    inline = not download and (_INLINE.match(mime) or mime == "text/html")
    if mime == "text/html":
        # A page made from web sources: shown, never trusted. No scripts, no
        # forms, and an origin of its own so it cannot read the app's cookies.
        headers["Content-Security-Policy"] = "sandbox; default-src 'none'; img-src data: https:; style-src 'unsafe-inline'"
    return FileResponse(path(item), media_type=mime, filename=item["name"], headers=headers,
                        content_disposition_type="inline" if inline else "attachment")


# --- API -------------------------------------------------------------------

router = APIRouter(prefix="/api/drive", tags=["drive"])

from app.companion import get_current_user_dep as _user  # noqa: E402


class Edit(BaseModel):
    name: Optional[str] = Field(None, max_length=120)
    shared: Optional[bool] = None


def _found(item_id: str) -> Dict:
    item = get(item_id)
    if item is None or not os.path.isfile(path(item)):
        raise HTTPException(status_code=404, detail="That file is not in your Drive.")
    return item


@router.get("")
async def list_files(kind: str = "", q: str = "", _u=Depends(_user)):
    total = sum(i["size"] for i in _load().values())
    return {"items": listing(kind, q), "folder": root(), "total_bytes": total}


MAX_UPLOAD = 25 * 1024 * 1024


@router.post("/upload")
async def upload_file(file: UploadFile = File(...), _u=Depends(_user)):
    """Save an uploaded document, note, image, or media file into the user's Drive vault."""
    data = await file.read(MAX_UPLOAD + 1)
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(data) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail="Uploaded file exceeds the 25 MB limit.")
    item = add(
        data,
        name=file.filename or "Uploaded File",
        kind="file",
        source="Uploaded to Second Brain",
        owner=getattr(_u, "id", None),
    )
    return {"item": item}


@router.post("/{item_id}/cover")
async def upload_podcast_cover(item_id: str, file: UploadFile = File(...), _u=Depends(_user)):
    import base64
    import io
    from PIL import Image, ImageOps

    item = _found(item_id)
    if item.get("kind") != "podcast" or item.get("owner") not in (None, _u.id):
        raise HTTPException(404, "Podcast not found.")
    data = await file.read(5 * 1024 * 1024 + 1)
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "Cover image must be 5 MB or smaller.")

    def thumbnail():
        with Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as photo:
            if photo.width * photo.height > 20_000_000:
                raise ValueError("Image dimensions are too large.")
            cover = ImageOps.fit(ImageOps.exif_transpose(photo).convert("RGB"), (320, 320))
            output = io.BytesIO()
            cover.save(output, format="JPEG", quality=80)
            return "data:image/jpeg;base64," + base64.b64encode(output.getvalue()).decode("ascii")

    import asyncio
    try:
        cover = await asyncio.to_thread(thumbnail)
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "Choose a valid JPEG, PNG or WebP cover.") from exc
    try:
        return {"item": update(item_id, cover=cover)}
    except KeyError as exc:
        raise HTTPException(404, "Podcast not found.") from exc


@router.post("/{item_id}/cover/auto")
async def auto_podcast_cover(item_id: str, _u=Depends(_user)):
    """Artwork for an episode made before covers were automatic."""
    import asyncio
    from app import podcast

    item = _found(item_id)
    if item.get("kind") != "podcast" or item.get("owner") not in (None, _u.id):
        raise HTTPException(404, "Podcast not found.")
    if (item.get("meta") or {}).get("cover"):
        return {"item": item}
    title = str((item.get("meta") or {}).get("title") or item.get("name") or "Podcast")[:80]
    cover = await asyncio.to_thread(podcast.cover_for, title)
    try:
        return {"item": update(item_id, cover=cover)}
    except KeyError as exc:
        raise HTTPException(404, "Podcast not found.") from exc


@router.get("/{item_id}/file")
async def get_file(item_id: str, download: bool = False, _u=Depends(_user)):
    return response(_found(item_id), download)


@router.patch("/{item_id}")
async def edit_file(item_id: str, body: Edit, _u=Depends(_user)):
    _found(item_id)
    return update(item_id, name=body.name, shared=body.shared)


@router.delete("/{item_id}")
async def delete_file(item_id: str, _u=Depends(_user)):
    _found(item_id)
    remove(item_id)
    return {"deleted": True}


@router.post("/open-folder")
async def open_folder(_u=Depends(_user)):
    if not hasattr(os, "startfile"):
        raise HTTPException(status_code=501, detail="Opening folders works on Windows. The folder is %s" % root())
    os.startfile(root())  # noqa: S606 - the Drive's own folder
    return {"folder": root()}

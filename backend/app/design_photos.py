"""Photos that match the page, for Design Studio.

Generated pages pointed at Unsplash photo ids the model remembered: real
photos, of something else - a circuit board on a photographer's portfolio, a
video call on a bakery's landing page (owner's PC, 2026-10-11). Each image's
alt text is searched on Openverse (openverse.org, Creative Commons images, no
key needed) and the page gets a photo of that subject, with the credit the
licence asks for.

Only licences that allow commercial use and changes are asked for, so a page
made here can be used. Nothing is sent but the short search words.
"""
from __future__ import annotations

import json
import logging
import re
import threading
import urllib.parse
import urllib.request
from typing import Dict, List, Optional

from fastapi import APIRouter, Cookie, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db

logger = logging.getLogger(__name__)

_API = "https://api.openverse.org/v1/images/"
_CACHE: Dict[str, Optional[dict]] = {}
_LOCK = threading.Lock()
_STOP = {"a", "an", "the", "of", "with", "and", "for", "in", "on", "at", "to", "image", "photo", "picture",
         "background", "hero", "banner", "img", "icon", "logo", "our", "your", "my"}


def _words(alt: str) -> str:
    words = [w for w in re.findall(r"[a-zA-Z]{3,}", (alt or "").lower()) if w not in _STOP]
    return " ".join(words[:4])


def _licence(code: str) -> str:
    code = code.lower().strip()
    if code == "cc0":
        return "CC0"
    if code == "pdm":
        return "Public Domain"
    return "CC " + code.upper() if code else "CC"


def find(alt: str, used: Optional[set] = None) -> Optional[dict]:
    """A photo for `alt` - {url, title, creator, license, page} - or None.
    "Assorted fresh bakery items" found nothing; "bakery items" does. So a
    search that finds nothing is tried again without its first word."""
    words = _words(alt).split()
    while words:
        found = _find_query(" ".join(words), used)
        if found:
            return found
        words = words[1:]
        if len(words) == 1 and len(words[0]) < 4:
            break
    return None


def _find_query(query: str, used: Optional[set] = None) -> Optional[dict]:
    if not query:
        return None
    with _LOCK:
        if query in _CACHE and _CACHE[query] is not None and _CACHE[query]["url"] not in (used or set()):
            return _CACHE[query]
    url = _API + "?" + urllib.parse.urlencode({
        "q": query, "page_size": 8, "license_type": "commercial,modification", "mature": "false"})
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "SMARAN.AI design studio"})
        with urllib.request.urlopen(request, timeout=12) as response:
            results = json.load(response).get("results") or []
    except Exception as exc:  # noqa: BLE001 - no photo is not an error; the page keeps its own
        logger.info("Openverse search failed for %r: %s", query, exc)
        return None
    for item in results:
        link = str(item.get("url") or "")
        if not link.startswith("https://") or link in (used or set()):
            continue
        found = {"url": link, "title": str(item.get("title") or query)[:80],
                 "creator": str(item.get("creator") or "unknown")[:60],
                 "license": _licence(str(item.get("license") or "")),
                 "page": str(item.get("foreign_landing_url") or "")[:300]}
        with _LOCK:
            _CACHE[query] = found
        return found
    return None


class PhotoRequest(BaseModel):
    alts: List[str] = Field(default_factory=list, max_length=24)


def _current_user(request: Request, db: Session = Depends(get_db),
                  session_token: Optional[str] = Cookie(None)):
    from app.main import get_current_user
    return get_current_user(request, db, session_token)


router = APIRouter(prefix="/api/design", tags=["design"])


@router.post("/photos")
def photos(body: PhotoRequest, _user=Depends(_current_user)):
    """One matching photo per alt text, in order; null where none was found."""
    used: set = set()
    out = []
    for alt in body.alts[:24]:
        found = find(str(alt)[:200], used)
        if found:
            used.add(found["url"])
        out.append(found)
    return {"photos": out}

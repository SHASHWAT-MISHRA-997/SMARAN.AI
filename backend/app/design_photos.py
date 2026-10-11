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


_UNSAFE = re.compile(
    r"\b(nude|nudes|nudity|naked|topless|bottomless|sexy|sex|sexual|erotic|erotica|nsfw|porn|porno|xxx|"
    r"lingerie|underwear|bikini|boobs?|breasts?|nipples?|butt|ass|fetish|bdsm|strip|stripper|stripping|"
    r"playboy|onlyfans|hentai|lewd|seductive|sensual|undress|undressed|undressing|explicit|adult|"
    r"amateur|boudoir|gore|gory|blood|corpse|dead body|weapon|gun|guns)\b", re.I)


# Not a photo of the thing, whatever the title says: "An Exclusive First Look"
# was a LEGO book cover on a wedding page, "family portrait" LEGO figures.
# Skipped unless the search itself asks for one of them.
_OFF_TOPIC = re.compile(
    r"\b(lego|brick|bricks|minifig\w*|toy|toys|figurine|figure|action figure|doll|dolls|book|cover|poster|"
    r"flyer|logo|screenshot|screen shot|cartoon|comic|drawing|illustration|painting|sketch|map|diagram|"
    r"chart|meme|render|3d|cgi|statue|statuette|sculpture|mannequin|game|video game|"
    # A shop or a bar with the word in its name: "tea" on a tea estate's page
    # found "The Coffee Bean & Tea Leaf" and "Wine & Coffee Bar - The Tea Chest".
    r"bar|pub|cafe|café|coffee shop|restaurant|shop|store|storefront|signage|sign|menu|mall|"
    r"courthouse|supermarket)\b", re.I)


def _off_topic(item: dict, query: str) -> bool:
    found = {m.lower() for m in _OFF_TOPIC.findall(_text_of(item))}
    asked = {m.lower() for m in _OFF_TOPIC.findall(query)}
    return bool(found - asked)


def _text_of(item: dict) -> str:
    tags = " ".join(str(t.get("name") or "") for t in (item.get("tags") or []) if isinstance(t, dict))
    return " ".join([str(item.get("title") or ""), tags, str(item.get("description") or "")])


def _unsafe(item: dict) -> bool:
    return bool(item.get("mature")) or bool(_UNSAFE.search(_text_of(item)))


def _matches(item: dict, words: List[str]) -> int:
    text = _text_of(item).lower()
    return sum(1 for w in words if re.search(r"\b%s" % re.escape(w.lower()), text))


def _licence(code: str) -> str:
    code = code.lower().strip()
    if code == "cc0":
        return "CC0"
    if code == "pdm":
        return "Public Domain"
    return "CC " + code.upper() if code else "CC"


def find(alt: str, used: Optional[set] = None, topic: str = "") -> Optional[dict]:
    """A photo for `alt` - {url, title, creator, license, page} - or None.

    "Assorted fresh bakery items" found nothing; "bakery items" does. So a
    search that finds nothing is tried again without its first word - but the
    page's `topic` ("wedding") is never dropped: "first look" without it found
    a LEGO book cover on a wedding page. No photo beats the wrong one."""
    topic_words = [w for w in _words(topic).split() if w][:1]
    words = [w for w in _words(alt).split() if w not in topic_words]
    # Never below two words in all when there were more: one ("exchange")
    # matches anything. Decided once, from the length searched first.
    shortest = 1 if len(topic_words + words) == 1 else 2
    # Shorter searches keep words that sit together, from either end:
    # "tea gardens kanchenjunga" found nothing, and dropping only from the front
    # never tried "tea gardens". At most six searches for one photo.
    tried = 0
    for size in range(len(words), 0, -1):
        if len(topic_words) + size < shortest:
            break
        for start in range(len(words) - size + 1):
            if tried >= 6:
                break
            tried += 1
            found = _find_query(" ".join(topic_words + words[start:start + size]), used)
            if found:
                return found
    # Last, the topic alone: a wedding photo for "First look" on a wedding
    # page is on the subject; a LEGO cover never was.
    if topic_words:
        return _find_query(topic_words[0], used)
    return None


def _pexels(query: str, used: Optional[set] = None) -> Optional[dict]:
    """With a Pexels key (Model Hub -> Pexels): professional photos chosen by
    people, much closer to the subject than open-library titles. None when
    there is no key or Pexels does not answer, so Openverse is used."""
    import os
    key = os.getenv("PEXELS_API_KEY", "").strip()
    if not key:
        return None
    url = "https://api.pexels.com/v1/search?" + urllib.parse.urlencode({"query": query, "per_page": 15})
    try:
        request = urllib.request.Request(url, headers={"Authorization": key, "User-Agent": "SMARAN.AI design studio"})
        with urllib.request.urlopen(request, timeout=12) as response:
            results = json.load(response).get("photos") or []
    except Exception as exc:  # noqa: BLE001 - Openverse is tried instead
        logger.info("Pexels search failed for %r: %s", query, exc)
        return None
    for item in results:
        src = item.get("src") or {}
        link = str(src.get("large2x") or src.get("large") or "")
        alt = str(item.get("alt") or "")
        meta = {"title": alt, "tags": [], "description": ""}
        if not link.startswith("https://") or link in (used or set()) or _unsafe(meta) or _off_topic(meta, query):
            continue
        return {"url": link, "title": (alt or query)[:80], "creator": str(item.get("photographer") or "Pexels")[:60],
                "license": "Pexels License", "page": str(item.get("url") or "https://www.pexels.com")[:300]}
    return None


def _find_query(query: str, used: Optional[set] = None) -> Optional[dict]:
    if not query:
        return None
    found = _pexels(query, used)
    if found:
        return found
    with _LOCK:
        cached = _CACHE.get(query)
        if cached and cached["url"] not in (used or set()) \
                and cached["title"].strip().lower() not in (used or set()):
            return _CACHE[query]
    url = _API + "?" + urllib.parse.urlencode({
        "q": query, "page_size": 20, "license_type": "commercial,modification", "mature": "false",
        "category": "photograph"})
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "SMARAN.AI design studio"})
        with urllib.request.urlopen(request, timeout=12) as response:
            results = json.load(response).get("results") or []
    except Exception as exc:  # noqa: BLE001 - no photo is not an error; the page keeps its own
        logger.info("Openverse search failed for %r: %s", query, exc)
        return None
    # Never an adult photo. Openverse's own mature=false let one through for
    # "wedding bride getting ready" (2026-10-11), so its title, tags and
    # description are checked here as well.
    # About the subject: the words searched for must be in its title or tags -
    # "bakery croissant" returned a garden. Every word for a short search, all
    # but one for a longer one: half was not enough - "wedding ring exchange"
    # matched the Lumber Exchange Building.
    wanted = query.split()
    need = len(wanted) if len(wanted) <= 3 else len(wanted) - 1
    results = [r for r in results if not _unsafe(r) and not _off_topic(r, query) and _matches(r, wanted) >= need]
    # Big enough to fill a page: a 164-pixel "Sunset Coast" came out blurred
    # in a full-width card. Large ones first, small ones only if nothing else.
    results = sorted(results, key=lambda r: 0 if int(r.get("width") or 0) >= 800 else 1)
    for item in results:
        link = str(item.get("url") or "")
        # One photo per series: eight different links to "Meeting with Dr.
        # Rahul Gupta" filled a whole gallery once. The title counts too.
        title = str(item.get("title") or "").strip().lower()
        if not link.startswith("https://") or link in (used or set()) or (title and title in (used or set())):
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
    # What the page is about ("wedding"); every photo found must be about it.
    topic: str = Field("", max_length=80)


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
        found = find(str(alt)[:200], used, body.topic)
        if found:
            used.add(found["url"])
            used.add(found["title"].strip().lower())
        out.append(found)
    return {"photos": out}

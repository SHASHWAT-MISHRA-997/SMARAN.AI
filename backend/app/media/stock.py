"""Optional royalty-free Stock Photo & B-Roll search + safe local import.

Searches only openly licensed / royalty-free commercial-friendly sources:
  * Pexels API (optional free key: PEXELS_API_KEY) — HD/4K photos & videos
  * Pixabay API (optional free key: PIXABAY_API_KEY) — HD/4K photos & videos
  * Wikimedia Commons (zero key) — public domain / CC photos & MP4/WebM clips
  * Openverse (zero key, images) — CC commercial-use photos

Every imported item carries its honest source, creator, and license metadata
so stock media is never mislabeled as AI-generated.
"""
from __future__ import annotations

import io
import logging
import os
import re
import subprocess
import tempfile
import urllib.parse
import uuid
from typing import Any, Callable, Dict, List, Optional

import httpx

logger = logging.getLogger(__name__)

_AGENT = "SMARAN.AI/1.1 (+https://smaran-ai-os.vercel.app)"
_UNSAFE_RE = re.compile(
    r"\b(nude|nudes|nudity|naked|topless|bottomless|sexy|sex|sexual|erotic|erotica|nsfw|porn|porno|xxx|"
    r"lingerie|underwear|bikini|boobs?|breasts?|nipples?|butt|ass|fetish|bdsm|stripper|onlyfans|"
    r"hentai|lewd|explicit|adult|gore|gory|corpse|dead\s+body)\b",
    re.I,
)


def _key(name: str) -> str:
    return "".join((os.getenv(name) or "").split())


def _is_safe_text(text: str) -> bool:
    return not bool(_UNSAFE_RE.search(text or ""))


def _default_get(url: str, headers: Optional[Dict[str, str]] = None, params: Optional[Dict[str, Any]] = None, timeout: float = 12.0) -> httpx.Response:
    merged = {"User-Agent": _AGENT, **(headers or {})}
    return httpx.get(url, headers=merged, params=params, timeout=timeout, follow_redirects=True)


def _search_pexels(query: str, kind: str, orientation: str, per_page: int, http_get: Callable) -> List[Dict[str, Any]]:
    key = _key("PEXELS_API_KEY")
    if not key:
        return []
    params: Dict[str, Any] = {"query": query, "per_page": min(15, max(3, per_page))}
    if orientation in ("landscape", "portrait", "square"):
        params["orientation"] = orientation
    endpoint = "https://api.pexels.com/videos/search" if kind == "video" else "https://api.pexels.com/v1/search"
    try:
        resp = http_get(endpoint, headers={"Authorization": key}, params=params, timeout=12.0)
        if resp.status_code != 200:
            return []
        data = resp.json()
    except Exception as exc:  # noqa: BLE001
        logger.debug("Pexels stock search skipped: %s", exc)
        return []

    out: List[Dict[str, Any]] = []
    if kind == "video":
        for item in data.get("videos") or []:
            files = [f for f in (item.get("video_files") or []) if str(f.get("link") or "").startswith("https://") and f.get("file_type") == "video/mp4"]
            if not files:
                continue
            files.sort(key=lambda f: int(f.get("width") or 0), reverse=True)
            best = files[0]
            preview = str(item.get("image") or "")
            if not preview.startswith("https://"):
                continue
            title = str(item.get("url") or "").rstrip("/").rsplit("/", 1)[-1].replace("-", " ").title() or query
            if not _is_safe_text(title):
                continue
            creator = str(((item.get("user") or {}).get("name")) or "Pexels")[:80]
            out.append({
                "id": f"pexels-v-{item.get('id')}",
                "title": title[:90],
                "preview_url": preview,
                "download_url": best["link"],
                "width": int(best.get("width") or item.get("width") or 0),
                "height": int(best.get("height") or item.get("height") or 0),
                "duration": int(item.get("duration") or 0) or None,
                "source": "pexels",
                "creator": creator,
                "license": "Pexels License",
                "page_url": str(item.get("url") or "https://www.pexels.com"),
            })
    else:
        for item in data.get("photos") or []:
            src = item.get("src") or {}
            dl = str(src.get("large2x") or src.get("original") or src.get("large") or "")
            prev = str(src.get("medium") or src.get("large") or dl)
            alt = str(item.get("alt") or query)
            if not dl.startswith("https://") or not _is_safe_text(alt):
                continue
            out.append({
                "id": f"pexels-i-{item.get('id')}",
                "title": alt[:90],
                "preview_url": prev,
                "download_url": dl,
                "width": int(item.get("width") or 0),
                "height": int(item.get("height") or 0),
                "duration": None,
                "source": "pexels",
                "creator": str(item.get("photographer") or "Pexels")[:80],
                "license": "Pexels License",
                "page_url": str(item.get("url") or "https://www.pexels.com"),
            })
    return out


def _search_pixabay(query: str, kind: str, orientation: str, per_page: int, http_get: Callable) -> List[Dict[str, Any]]:
    key = _key("PIXABAY_API_KEY")
    if not key:
        return []
    params: Dict[str, Any] = {
        "key": key,
        "q": query[:100],
        "safesearch": "true",
        "per_page": min(15, max(3, per_page)),
    }
    if kind != "video":
        params["image_type"] = "photo"
        if orientation in ("landscape", "horizontal"):
            params["orientation"] = "horizontal"
        elif orientation in ("portrait", "vertical"):
            params["orientation"] = "vertical"
    endpoint = "https://pixabay.com/api/videos/" if kind == "video" else "https://pixabay.com/api/"
    try:
        resp = http_get(endpoint, params=params, timeout=12.0)
        if resp.status_code != 200:
            return []
        hits = resp.json().get("hits") or []
    except Exception as exc:  # noqa: BLE001
        logger.debug("Pixabay stock search skipped: %s", exc)
        return []

    out: List[Dict[str, Any]] = []
    for item in hits:
        tags = str(item.get("tags") or query)
        if not _is_safe_text(tags):
            continue
        creator = str(item.get("user") or "Pixabay")[:80]
        page_url = str(item.get("pageURL") or "https://pixabay.com")
        if kind == "video":
            vids = item.get("videos") or {}
            chosen = vids.get("large") or vids.get("medium") or vids.get("small") or {}
            dl = str(chosen.get("url") or "")
            prev = str(chosen.get("thumbnail") or "")
            if not dl.startswith("https://") or not prev.startswith("https://"):
                continue
            out.append({
                "id": f"pixabay-v-{item.get('id')}",
                "title": tags[:90],
                "preview_url": prev,
                "download_url": dl,
                "width": int(chosen.get("width") or 0),
                "height": int(chosen.get("height") or 0),
                "duration": int(item.get("duration") or 0) or None,
                "source": "pixabay",
                "creator": creator,
                "license": "Pixabay Content License",
                "page_url": page_url,
            })
        else:
            dl = str(item.get("largeImageURL") or item.get("webformatURL") or "")
            prev = str(item.get("webformatURL") or dl)
            if not dl.startswith("https://"):
                continue
            out.append({
                "id": f"pixabay-i-{item.get('id')}",
                "title": tags[:90],
                "preview_url": prev,
                "download_url": dl,
                "width": int(item.get("imageWidth") or 0),
                "height": int(item.get("imageHeight") or 0),
                "duration": None,
                "source": "pixabay",
                "creator": creator,
                "license": "Pixabay Content License",
                "page_url": page_url,
            })
    return out


def _search_commons(query: str, kind: str, per_page: int, http_get: Callable) -> List[Dict[str, Any]]:
    words = " ".join(re.findall(r"[\w'-]+", query))[:100]
    if not words:
        return []
    search = f"{words} filetype:video" if kind == "video" else f"{words} filetype:bitmap"
    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrsearch": search,
        "gsrnamespace": "6",
        "gsrlimit": str(min(12, max(4, per_page))),
        "prop": "imageinfo",
        "iiprop": "url|mime|size|extmetadata",
        "iiurlwidth": "1200" if kind != "video" else "640",
    }
    try:
        resp = http_get("https://commons.wikimedia.org/w/api.php", params=params, timeout=12.0)
        if resp.status_code != 200:
            return []
        pages = (resp.json().get("query") or {}).get("pages") or {}
    except Exception as exc:  # noqa: BLE001
        logger.debug("Commons stock search skipped: %s", exc)
        return []

    out: List[Dict[str, Any]] = []
    for page in sorted(pages.values(), key=lambda p: p.get("index", 99)):
        info = (page.get("imageinfo") or [{}])[0]
        url = str(info.get("url") or "")
        mime = str(info.get("mime") or "")
        if not url.startswith("https://"):
            continue
        if kind == "video":
            if not mime.startswith(("video/mp4", "video/webm")) or url.lower().endswith((".ogv", ".ogg")):
                continue
            if int(info.get("size") or 0) > 60 * 1024 * 1024:
                continue
        else:
            if mime not in ("image/jpeg", "image/png", "image/webp"):
                continue
        meta = info.get("extmetadata") or {}
        title = str(page.get("title") or "").replace("File:", "").rsplit(".", 1)[0].replace("_", " ")
        desc = re.sub(r"<[^>]+>", " ", str((meta.get("ImageDescription") or {}).get("value") or ""))
        if not _is_safe_text(title + " " + desc):
            continue
        lic = re.sub(r"<[^>]+>", " ", str((meta.get("LicenseShortName") or {}).get("value") or "CC / Wikimedia")).strip()[:40]
        creator = re.sub(r"<[^>]+>", " ", str((meta.get("Artist") or {}).get("value") or "Wikimedia Commons")).strip()[:70]
        prev = str(info.get("thumburl") or ("" if kind == "video" else url))
        dl = str(info.get("thumburl") or url) if kind != "video" else url
        out.append({
            "id": f"commons-{page.get('pageid') or uuid.uuid4().hex[:8]}",
            "title": (title or query)[:90],
            "preview_url": prev,
            "download_url": dl,
            "width": int(info.get("width") or 0),
            "height": int(info.get("height") or 0),
            "duration": None,
            "source": "commons",
            "creator": creator or "Wikimedia Commons",
            "license": lic or "CC / Wikimedia",
            "page_url": str(info.get("descriptionurl") or "https://commons.wikimedia.org"),
        })
    return out


def _search_openverse(query: str, per_page: int, http_get: Callable) -> List[Dict[str, Any]]:
    params = {
        "q": query[:100],
        "page_size": str(min(12, max(4, per_page))),
        "license_type": "commercial,modification",
        "mature": "false",
        "category": "photograph",
    }
    try:
        resp = http_get("https://api.openverse.org/v1/images/", params=params, timeout=12.0)
        if resp.status_code != 200:
            return []
        results = resp.json().get("results") or []
    except Exception as exc:  # noqa: BLE001
        logger.debug("Openverse stock search skipped: %s", exc)
        return []

    out: List[Dict[str, Any]] = []
    for item in results:
        if item.get("mature"):
            continue
        url = str(item.get("url") or "")
        title = str(item.get("title") or query)
        if not url.startswith("https://") or not _is_safe_text(title):
            continue
        lic = str(item.get("license") or "CC").upper()
        lic_label = "CC0" if lic == "CC0" else "Public Domain" if lic == "PDM" else f"CC {lic}"
        out.append({
            "id": f"openverse-{item.get('id') or uuid.uuid4().hex[:8]}",
            "title": title[:90],
            "preview_url": str(item.get("thumbnail") or url),
            "download_url": url,
            "width": int(item.get("width") or 0),
            "height": int(item.get("height") or 0),
            "duration": None,
            "source": "openverse",
            "creator": str(item.get("creator") or "Openverse")[:80],
            "license": lic_label,
            "page_url": str(item.get("foreign_landing_url") or "https://openverse.org"),
        })
    return out


def search_stock(
    query: str,
    kind: str = "image",
    orientation: str = "",
    limit: int = 12,
    *,
    http_get: Optional[Callable] = None,
) -> Dict[str, Any]:
    """Search royalty-free stock photos or videos across Pexels, Pixabay, Commons, and Openverse."""
    clean_q = re.sub(r"\s+", " ", (query or "").strip())
    if not clean_q:
        return {"items": [], "providers_used": [], "has_pexels": bool(_key("PEXELS_API_KEY")), "has_pixabay": bool(_key("PIXABAY_API_KEY"))}

    getter = http_get or _default_get
    norm_kind = "video" if kind == "video" else "image"
    cap = max(1, min(24, int(limit or 12)))

    items: List[Dict[str, Any]] = []
    used_sources: List[str] = []

    for fn in (
        lambda: ("pexels", _search_pexels(clean_q, norm_kind, orientation, cap, getter)),
        lambda: ("pixabay", _search_pixabay(clean_q, norm_kind, orientation, cap, getter)),
        lambda: ("commons", _search_commons(clean_q, norm_kind, cap, getter)),
        *([] if norm_kind == "video" else [lambda: ("openverse", _search_openverse(clean_q, cap, getter))]),
    ):
        src_name, found = fn()
        if found:
            used_sources.append(src_name)
            items.extend(found)

    seen_urls = set()
    deduped: List[Dict[str, Any]] = []
    for item in items:
        dl = item.get("download_url")
        if not dl or dl in seen_urls:
            continue
        seen_urls.add(dl)
        deduped.append(item)
        if len(deduped) >= cap:
            break

    return {
        "items": deduped,
        "providers_used": used_sources,
        "has_pexels": bool(_key("PEXELS_API_KEY")),
        "has_pixabay": bool(_key("PIXABAY_API_KEY")),
    }


def import_stock_item(
    kind: str,
    download_url: str,
    title: str = "Stock media",
    source: str = "stock",
    creator: str = "",
    license_name: str = "Royalty-Free",
    page_url: str = "",
    *,
    http_get: Optional[Callable] = None,
) -> Dict[str, Any]:
    """Download a royalty-free stock photo or clip safely into the local media library."""
    from PIL import Image
    from app import media_library
    from app.config import settings
    from app.utils import _validate_public_url

    norm_kind = "video" if kind == "video" else "image"
    _validate_public_url(download_url)

    getter = http_get or _default_get
    max_bytes = (80 if norm_kind == "video" else 25) * 1024 * 1024
    resp = getter(download_url, timeout=90.0)
    # Redirects are followed, so where it ended up is checked too: a public
    # link must not be able to bounce the download to a private address.
    try:
        final_url = str(resp.url or "")
    except Exception:  # noqa: BLE001 - a response built without a request has no URL
        final_url = ""
    if final_url and final_url != download_url:
        _validate_public_url(final_url)
    if resp.status_code != 200 or not resp.content:
        raise RuntimeError(f"Could not download stock file (HTTP {resp.status_code}).")
    if len(resp.content) > max_bytes:
        raise RuntimeError("Stock media file exceeds maximum allowed size.")

    item_id = uuid.uuid4().hex[:12]
    folder = os.path.join(settings.DATA_DIR, "video" if norm_kind == "video" else "images")
    os.makedirs(folder, exist_ok=True)

    if norm_kind == "image":
        out_path = os.path.join(folder, f"{item_id}.png")
        with Image.open(io.BytesIO(resp.content)) as img:
            img.convert("RGB").save(out_path, format="PNG", optimize=True)
    else:
        out_path = os.path.join(folder, f"{item_id}.mp4")
        raw = resp.content
        is_mp4 = len(raw) >= 8 and raw[4:8] == b"ftyp"
        if is_mp4:
            with open(out_path, "wb") as handle:
                handle.write(raw)
        else:
            from app.video.continuity import ffmpeg_path
            ffmpeg = ffmpeg_path()
            if not ffmpeg:
                raise RuntimeError("ffmpeg is required to convert non-MP4 stock video.")
            with tempfile.NamedTemporaryFile(prefix="smaran-stock-", suffix=".webm", delete=False) as tmp:
                tmp.write(raw)
                tmp_path = tmp.name
            try:
                done = subprocess.run(
                    [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", tmp_path,
                     "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
                     "-movflags", "+faststart", out_path],
                    capture_output=True, text=True, timeout=300,
                )
                if done.returncode != 0 or not os.path.isfile(out_path):
                    raise RuntimeError(f"Could not convert stock clip: {done.stderr.strip()[:160]}")
            finally:
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass

    provider_label = f"stock-{source}" if not str(source).startswith("stock-") else str(source)
    media_library.remember(
        norm_kind, item_id, directory=folder,
        prompt=title[:200], provider=provider_label, model=license_name[:80],
        creator=creator[:80], license=license_name[:80], source_url=page_url[:300],
    )
    return {
        "id": item_id,
        "kind": norm_kind,
        "file_url": f"/api/{norm_kind}/file/{item_id}",
        "provider": provider_label,
        "license": license_name,
        "creator": creator,
    }

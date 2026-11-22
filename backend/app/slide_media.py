"""Pictures, GIFs and video clips for a deck the AI writes.

Asked for slides with pictures, videos and GIFs, the AI wrote text and
nothing else (2026-11-10): Pages had no media at all. Now a deck may carry
media lines - the same Markdown image syntax Pages stores:

    ![photo: a farmer checking rice plants](https://...)
    ![gif: a rotating globe](https://...)
    ![video: waves on a beach](https://...)

The model writes them with an empty link, ![photo: ...](), describing what
the slide should show; resolve() finds a real, openly licensed file for each:

  * photos, GIFs and video clips from Wikimedia Commons, free to reuse;
    photos Commons has none of come from the Design studio's own search
    (app/design_photos.py: Pexels with a key, else Openverse).

A missing file stays as an editable upload target instead of an unrelated
picture. Each file found is credited in the page's text.
"""
from __future__ import annotations

import json
import os
import logging
import re
import urllib.parse
import urllib.request
from typing import Dict, List, Optional

logger = logging.getLogger(__name__)

MEDIA_LINE = re.compile(r"^!\[(photo|image|picture|gif|video)\s*:\s*([^\]]+)\]\(\s*([^)]*)\)\s*$", re.I)
_COMMONS = "https://commons.wikimedia.org/w/api.php"
_AGENT = {"User-Agent": "SMARAN.AI slides (https://smaran-ai-os.vercel.app)"}


def commons(query: str, kind: str, used: Optional[set] = None, topic: str = "") -> Optional[Dict]:
    """A GIF or a video clip from Wikimedia Commons: {url, title, page}."""
    words = " ".join(re.findall(r"[\w'-]+", query))[:120]
    if not words:
        return None
    search = ("%s filemime:image/gif" % words if kind == "gif" else "%s filetype:video" % words if kind == "video"
              else "%s filetype:bitmap" % words)
    params = {"action": "query", "format": "json", "generator": "search", "gsrsearch": search,
              "gsrnamespace": "6", "gsrlimit": "10", "prop": "imageinfo", "iiprop": "url|mime|size|extmetadata",
              # A photo at slide size, not the camera original (often 10-20 MB).
              **({"iiurlwidth": "1600"} if kind == "photo" else {})}
    try:
        request = urllib.request.Request(_COMMONS + "?" + urllib.parse.urlencode(params), headers=_AGENT)
        with urllib.request.urlopen(request, timeout=12) as response:
            pages = (json.load(response).get("query") or {}).get("pages") or {}
    except Exception as exc:  # noqa: BLE001 - no clip is not an error
        logger.info("Commons search failed for %r: %s", query, exc)
        return None
    for page in sorted(pages.values(), key=lambda p: p.get("index", 99)):
        info = (page.get("imageinfo") or [{}])[0]
        url, mime = info.get("url", ""), info.get("mime", "")
        if not url or url in (used or set()):
            continue
        metadata=info.get('extmetadata') or {}
        description=' '.join(str((metadata.get(key) or {}).get('value','')) for key in ('ImageDescription','ObjectName'))
        title=page.get('title','').replace('File:','')
        about = title + ' ' + re.sub('<[^>]+>', ' ', description)
        if not relevant(about, query) or not on_subject(about, topic):
            continue
        if kind == "gif" and mime != "image/gif":
            continue
        if kind == "video" and (not mime.startswith(("video/mp4", "video/webm")) or url.lower().endswith((".ogv", ".ogg"))): continue
        if kind == "video" and not mime.startswith(("video/mp4", "video/webm")):
            continue
        if kind == "photo" and mime not in ("image/jpeg", "image/png", "image/webp"):
            continue
        # Keep slides light: no 200 MB lecture recordings.
        if kind != "photo" and info.get("size", 0) > (60 if kind == "video" else 15) * 1024 * 1024:
            continue
        if kind == "photo" and info.get("thumburl"):
            url = info["thumburl"]
        return {"url": url, "title": title, "page": info.get("descriptionurl", ""),
                'license':re.sub('<[^>]+>',' ',str((metadata.get('LicenseShortName') or {}).get('value',''))).strip(),
                'creator':re.sub('<[^>]+>',' ',str((metadata.get('Artist') or {}).get('value',''))).strip()[:150]}
    return None


from app.media_subject import on_subject, relevant, shorter as _shorter


def find(kind: str, query: str, topic: str = "", used: Optional[set] = None) -> Optional[Dict]:
    kind = "photo" if kind in ("photo", "image", "picture") else kind
    found = None
    for attempt in _shorter(query):
        found = commons(attempt, kind, used, topic)
        if found:
            break
    if not found and kind == "photo":
        # The Design studio's search (Pexels with a key, else Openverse).
        # Openverse alone took 80 s to find nothing (2026-11-10), so Commons,
        # which answers in about a second, is asked first.
        from app import design_photos
        photo = design_photos.find(query, used, topic=topic)
        found = {key:photo.get(key,'') for key in ('url','title','page','creator','license')} if photo else None
    if not found and topic:
        found = commons("%s %s" % (topic, query), kind, used, topic)
    if not found and topic:
        # Last: the subject itself, so an AGV-vs-AMR slide gets an AGV or an
        # AMR rather than nothing (2026-11-22).
        from app.media_subject import topic_phrases
        for phrase in topic_phrases(topic):
            found = commons(phrase, kind, used, topic)
            if found:
                break
    if not found and kind in ("gif", "video"):
        # No clip of this exists on Commons. A relevant still is better than
        # the empty "upload a file" box the slide showed instead (2026-11-21).
        photo = find("photo", query, topic, used)
        if photo:
            found = {**photo, "as": "photo"}
    return found


def asked_for(markdown: str, instruction: str) -> str:
    """Media the request named and the model left out, added to slides.

    Asked for "photos, a gif and a video", a model wrote three photos and
    nothing else (2026-11-10). A slide with no media gets the missing kind,
    described by its own title.
    """
    lines = (markdown or "").split("\n")
    have = {m.group(1).lower() for m in (MEDIA_LINE.match(line.strip()) for line in lines) if m}
    wanted = [k for k in ("gif", "video") if re.search(r"\b%ss?\b" % k, instruction or "", re.I) and k not in have]
    if re.search(r'\b(images?|pictures?|photos?)\b',instruction or '',re.I) and not have.intersection({'photo','image','picture'}):
        wanted.insert(0,'photo')
    if not wanted:
        return markdown
    titles = [i for i, line in enumerate(lines) if line.startswith("# ")]
    bare = []
    for n, at in enumerate(titles):
        end = titles[n + 1] if n + 1 < len(titles) else len(lines)
        if not any(MEDIA_LINE.match(line.strip()) for line in lines[at + 1:end]):
            bare.append(at)
    # Spread over the middle of the deck rather than piled on one slide.
    spots = bare[1:] if len(bare) - 1 >= len(wanted) else bare
    step = max(1, len(spots) // len(wanted))
    for kind, at in sorted(zip(wanted, spots[::step]), key=lambda pair: -pair[1]):
        lines.insert(at + 1, "![%s: %s]()" % (kind, lines[at][2:].strip()))
    return "\n".join(lines)


MAX_EMBED = 25 * 1024 * 1024


def _slide_clip(data: bytes) -> bytes:
    """A video as a slide needs it: at most 20 s and 720p, no sound, MP4."""
    import subprocess
    import tempfile

    from app.video.continuity import ffmpeg_path
    ffmpeg = ffmpeg_path()
    if not ffmpeg:
        return b""
    work = tempfile.mkdtemp(prefix="smaran-clip-")
    source, target = os.path.join(work, "in.bin"), os.path.join(work, "out.mp4")
    try:
        with open(source, "wb") as handle:
            handle.write(data)
        done = subprocess.run([ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", source, "-t", "20",
                               "-vf", "scale=-2:'min(720,ih)'", "-an", "-c:v", "libx264", "-preset", "veryfast",
                               "-crf", "28", "-pix_fmt", "yuv420p", "-movflags", "+faststart", target],
                              capture_output=True, timeout=300)
        return open(target, "rb").read() if done.returncode == 0 and os.path.isfile(target) else b""
    except Exception:  # noqa: BLE001 - the original file is used instead
        return b""
    finally:
        import shutil
        shutil.rmtree(work, ignore_errors=True)


def keep_copy(url: str, user_id) -> str:
    """The found file, downloaded and kept with the person's pages: the slide
    then shows its own copy, not a link to someone else's server, and still
    works if that page changes or goes (owner, 2026-11-22). The web address
    is kept if the download fails, so the slide still has its picture."""
    if user_id is None or not url.startswith(("http://", "https://")):
        return url
    try:
        from app.page_assets import store
        from app.utils import _validate_public_url
        _validate_public_url(url)
        request = urllib.request.Request(url, headers=_AGENT)
        is_video = urllib.parse.urlparse(url).path.lower().endswith((".webm", ".mp4", ".mov"))
        with urllib.request.urlopen(request, timeout=60) as response:
            data = response.read((80 if is_video else 25) * 1024 * 1024 + 1)
        if is_video:
            # A slide plays a short muted loop: keep a slide-sized copy (a
            # 27 MB Commons clip did not fit the 25 MB limit, 2026-11-22).
            data = _slide_clip(data) or data
        if len(data) > MAX_EMBED:
            return url
        return store(user_id, data, os.path.basename(urllib.parse.urlparse(url).path) or "media")["url"]
    except Exception as exc:  # noqa: BLE001 - a link is better than no picture
        logger.info("could not keep a copy of %s: %s", url[:120], exc)
        return url


def resolve(markdown: str, topic: str = "", user_id=None) -> str:
    """Fill every empty media line with a real file, or drop it. The look-ups
    run side by side: one after another took over a minute for a deck. With
    a user, each file is downloaded and kept with their pages (keep_copy)."""
    import concurrent.futures

    lines = (markdown or "").split("\n")
    jobs = {}
    for index, line in enumerate(lines):
        match = MEDIA_LINE.match(line.strip())
        if match and not match.group(3).strip().startswith(("http://", "https://", "/api/pages/assets/")):
            jobs[index] = (match.group(1).lower(), match.group(2).strip())
    if not jobs:
        return markdown
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futures = {index: pool.submit(find, kind, what, topic) for index, (kind, what) in jobs.items()}
        found = {index: future.result() for index, future in futures.items()}
        if user_id is not None:
            copies = {index: pool.submit(keep_copy, hit["url"], user_id) for index, hit in found.items() if hit}
            for index, future in copies.items():
                found[index] = {**found[index], "remote": found[index]["url"], "url": future.result()}
    used: set = set()
    out: List[str] = []
    for index, line in enumerate(lines):
        if index not in jobs:
            out.append(line)
            continue
        kind, what = jobs[index]
        hit = found.get(index)
        if hit and hit["url"] not in used:
            used.add(hit["url"])
            shown = hit.get("as") or ("photo" if kind in ("image", "picture") else kind)
            out.append("![%s: %s](%s)" % (shown, what, hit["url"]))
            if hit.get('page'):
                # The credit a free licence asks for, as words - the file itself is kept here.
                label=re.sub(r'[\[\]\r\n]',' ',hit.get('title') or 'Media source')[:100]
                credit=(' · '+hit.get('license','')+' · '+hit.get('creator','')).rstrip(' ·')
                out.append('Source: %s%s' % (label, credit) if hit["url"].startswith("/api/pages/assets/")
                           else 'Source: [%s](%s)%s' % (label, hit['page'], credit))
        else:
            logger.info("no %s found for %r", kind, what)
            # Keep an editable upload target; do not silently erase the
            # requested media or substitute an unrelated search result.
            out.append('![%s: %s]()' % (kind,what))
    return "\n".join(out)

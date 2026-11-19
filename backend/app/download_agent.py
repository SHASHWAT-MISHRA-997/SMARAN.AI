"""Find a file on the web and download it into the Drive - after you pick it.

"Download the RBI annual report 2024 PDF", "the latest 7-Zip installer".
Two steps, never one:

  find()   searches the web, opens the top results and collects links to
           files (PDF, ZIP, installers, documents, audio, video, images),
           and ranks them. Nothing is downloaded.
  fetch()  downloads the one the person chose.

What it will not do:
  * fetch from this computer or the local network - checked for the first
    address and again at every redirect, so a link cannot bounce it inward;
  * save a web page and call it the file - when the answer is HTML for a
    link that promised a PDF, it says so;
  * fetch more than MAX_BYTES;
  * run anything. A program is saved, marked as coming from the internet
    (Windows' Mark of the Web), so SmartScreen checks it when it is opened,
    and its SHA-256 is kept so it can be compared with the publisher's.
"""
from __future__ import annotations

import hashlib
import html
import logging
import os
import re
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Callable, Dict, List, Optional

logger = logging.getLogger(__name__)

MAX_BYTES = 2 * 1024 ** 3
PAGE_BYTES = 2 * 1024 ** 2
FILE_TYPES = ("pdf", "zip", "7z", "rar", "tar", "gz", "exe", "msi", "msix", "dmg", "deb", "rpm", "apk",
              "doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx", "odt", "ods", "epub", "txt", "json",
              "mp3", "wav", "flac", "ogg", "m4a", "mp4", "mkv", "webm", "mov", "png", "jpg", "jpeg",
              "gif", "webp", "svg", "iso")
PROGRAMS = ("exe", "msi", "msix", "bat", "cmd", "ps1", "vbs", "js", "scr", "com", "jar", "apk", "dmg")
_HREF = re.compile(r"""<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>(.*?)</a>""", re.I | re.S)
_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) SMARAN.AI download"
Emit = Callable[[str], None]


class DownloadError(RuntimeError):
    """A message written to be shown to the person."""


def _ext(url: str) -> str:
    path = urllib.parse.urlparse(url).path.lower()
    return path.rsplit(".", 1)[-1] if "." in path.rsplit("/", 1)[-1] else ""


def _checked(url: str) -> str:
    from app.live_browser import Refused, check_url
    try:
        return check_url(url)
    except Refused as exc:
        raise DownloadError(str(exc)) from exc
    except ValueError as exc:
        raise DownloadError("Enter a valid HTTP or HTTPS address.") from exc


class _Redirects(urllib.request.HTTPRedirectHandler):
    """Every hop is checked, not only the first address."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        _checked(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_opener = urllib.request.build_opener(_Redirects)


def links_in(page_html: str, base: str) -> List[Dict]:
    """Links to files on a page: [{"url", "text", "ext"}]."""
    found, seen = [], set()
    for href, text in _HREF.findall(page_html or ""):
        url = urllib.parse.urljoin(base, html.unescape(href.strip()))
        ext = _ext(url)
        if ext in FILE_TYPES and url.startswith(("http://", "https://")) and url not in seen:
            seen.add(url)
            label = " ".join(html.unescape(re.sub(r"<[^>]+>", " ", text)).split())[:140]
            found.append({"url": url, "text": label, "ext": ext})
    return found


def _get_page(url: str) -> str:
    request = urllib.request.Request(_checked(url), headers={"User-Agent": _AGENT})
    with _opener.open(request, timeout=15) as response:
        if "html" not in (response.headers.get("Content-Type") or ""):
            return ""
        return response.read(PAGE_BYTES).decode(response.headers.get_content_charset() or "utf-8", "replace")


def site(url: str) -> str:
    """The registrable part of the host: docs.python.org -> python.org."""
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    parts = host.split(".")
    keep = 3 if (len(parts) > 2 and len(parts[-1]) == 2
                 and parts[-2] in ("co", "com", "gov", "ac", "org", "net", "edu", "nic")) else 2
    return ".".join(parts[-keep:])


_ARCH = {"arm64": "arm64", "aarch64": "arm64", "arm": "arm", "x64": "x64", "amd64": "x64", "win64": "x64",
         "x86_64": "x64", "x86": "x86", "win32": "x86", "i386": "x86"}


def _machine_arch() -> str:
    import platform
    return _ARCH.get((platform.machine() or "").lower(), "x64")


def _score(request: str, candidate: Dict) -> float:
    asked = request.lower()
    words = set(re.findall(r"[a-z0-9]{3,}", asked)) - {"download", "the", "latest", "file", "official"}
    text = (candidate["url"] + " " + candidate["text"] + " " + candidate.get("page_title", "")).lower()
    hits = sum(1 for w in words if w in text)
    # A type only when it stands as a type: the "zip" in "7-Zip" is a name,
    # and read as a type it put a 2010 zip above the installer asked for.
    wanted = [e for e in FILE_TYPES if re.search(r"(?<![\w-])\.?%s\b" % e, asked)]
    if re.search(r"\b(installer|setup|install|program)\b", asked):
        wanted += ["exe", "msi"]
    # The build for this PC: an ARM installer on an x64 machine will not run.
    # Read from the whole path: VLC names the build in the folder
    # (.../win32/vlc-3.0.24-win32.7z), and the 32-bit archive was listed
    # first for a 64-bit PC (2026-11-10).
    fit = 0
    builds = re.findall(r"(arm64|aarch64|arm|x64|amd64|x86_64|x86|win32|win64|i386)",
                        urllib.parse.urlsplit(candidate["url"]).path.lower())
    if builds:
        fit = 1 if any(_ARCH.get(b) == _machine_arch() for b in builds) else -2
    # Asked for a program with no file type named: the installer, not an
    # archive of the same program.
    if not wanted and candidate["ext"] in PROGRAMS:
        fit += 2
    # The publisher's own site first. Asked for the Python docs, the first
    # files found were on docs.pyth.onl - a copy - while docs.python.org had
    # them. A site whose name is one of the words asked for is very likely
    # the publisher's.
    own = 4 if site(candidate["url"]).split(".")[0] in words else 0
    same_page = 1 if site(candidate["url"]) == site(candidate.get("page", "")) else 0
    return (hits + own + same_page + fit + (3 if candidate["ext"] in wanted else 0)
            - (1 if candidate["ext"] in ("png", "jpg", "gif", "svg") else 0))


def find(request: str, emit: Emit = lambda _t: None, search=None, get_page=None, *,
         include_sources: bool = False) -> List[Dict]:
    """Ranked candidates for what was asked: [{"url", "name", "ext", "page", "page_title", "text"}].
    `search` and `get_page` are replaceable in tests."""
    from app import answer_engine
    request = " ".join(str(request or "").split())[:2000]
    if len(request) < 3:
        raise DownloadError("Say what to download.")
    search = search or (lambda q: answer_engine.search(q, "web", 8))
    get_page = get_page or _get_page
    emit("Searching the web")
    direct = request.lower().startswith(("https://", "http://")) and not any(ch.isspace() for ch in request)
    if direct:
        results = [{"url": _checked(request), "title": ""}]
    else:
        suffix = "" if re.search(r"\b(release notes|changelog)\b", request, re.I) else " download"
        results = search(request[:300] + suffix)
    candidates: List[Dict] = []
    sources: List[Dict] = []
    for row in results[:6]:
        page = row.get("url") or ""
        try:
            _checked(page)
        except DownloadError:
            continue
        if _ext(page) in FILE_TYPES:
            candidates.append({"url": page, "text": row.get("title", ""), "ext": _ext(page), "page": page,
                               "page_title": row.get("title", "")})
            continue
        if include_sources:
            sources.append({"url": page, "name": row.get("title") or site(page), "site": site(page),
                            "web_page": True})
        emit("Looking for files on %s" % urllib.parse.urlparse(page).netloc)
        try:
            for link in links_in(get_page(page), page):
                candidates.append({**link, "page": page, "page_title": row.get("title", "")})
        except Exception as exc:  # noqa: BLE001 - one unreadable page is not the end
            logger.info("download: could not read %s: %s", page, exc)
    unique: Dict[str, Dict] = {}
    for c in candidates:
        unique.setdefault(c["url"], c)
    ranked = sorted(unique.values(), key=lambda c: _score(request, c), reverse=True)[:8]
    for c in ranked:
        c["name"] = urllib.parse.unquote(urllib.parse.urlparse(c["url"]).path.rsplit("/", 1)[-1]) or "download"
        c["program"] = c["ext"] in PROGRAMS
        c["site"] = site(c["url"])
    if not ranked:
        if sources:
            return list({source["url"]: source for source in sources}.values())
        raise DownloadError("No downloadable file was found for that. Try naming the site or the file type "
                            "(\"... PDF\", \"... installer\").")
    return ranked


def _mark_of_the_web(path: str, url: str) -> None:
    """Zone 3 (Internet): Windows checks the file before it runs."""
    if os.name != "nt":
        return
    try:
        with open(path + ":Zone.Identifier", "w", encoding="utf-8") as fh:
            fh.write("[ZoneTransfer]\nZoneId=3\nHostUrl=%s\n" % url.replace("\n", ""))
    except OSError:
        logger.info("could not mark %s as downloaded", path)


def fetch(url: str, name: str = "", emit: Emit = lambda _t: None, max_bytes: int = MAX_BYTES,
          opener=None) -> Dict:
    from app import drive
    url = _checked(url)
    expected = _ext(url)
    request = urllib.request.Request(url, headers={"User-Agent": _AGENT})
    folder = tempfile.mkdtemp(prefix="smaran-download-")
    part = os.path.join(folder, "download.part")
    digest = hashlib.sha256()
    got, started, last = 0, time.time(), 0.0
    try:
        opened = (opener or _opener).open(request, timeout=30)
    except urllib.error.HTTPError as exc:
        raise DownloadError("The site answered %s (%s): the file is not there, or not for us. Try another "
                            "of the results." % (exc.code, exc.reason)) from exc
    except OSError as exc:
        raise DownloadError("The site could not be reached (%s)." % str(exc)[:120]) from exc
    with opened as response:
        kind = (response.headers.get("Content-Type") or "").lower()
        if "text/html" in kind and expected not in ("html", "htm"):
            raise DownloadError("That link leads to a web page, not the file - the site may want you to click "
                                "through or sign in. Open it yourself: %s" % url)
        size = int(response.headers.get("Content-Length") or 0)
        if size > max_bytes:
            raise DownloadError("That file is %.1f GB, over the %.0f GB limit." % (size / 1e9, max_bytes / 1e9))
        final_url = response.geturl()
        disposition = response.headers.get("Content-Disposition") or ""
        with open(part, "wb") as out:
            while True:
                block = response.read(1024 * 256)
                if not block:
                    break
                got += len(block)
                if got > max_bytes:
                    raise DownloadError("The file went past the %.0f GB limit, so it was stopped." % (max_bytes / 1e9))
                digest.update(block)
                out.write(block)
                if time.time() - last > 1:
                    last = time.time()
                    emit("Downloaded %.1f MB%s" % (got / 1e6, " of %.1f MB" % (size / 1e6) if size else ""))
    m = re.search(r"filename\*?=(?:UTF-8'')?\"?([^\";]+)", disposition)
    filename = name or (urllib.parse.unquote(m.group(1)) if m else "") or \
        urllib.parse.unquote(urllib.parse.urlparse(final_url).path.rsplit("/", 1)[-1]) or "download"
    item = drive.add(name=filename, kind="download", source=final_url, from_path=part,
                     meta={"sha256": digest.hexdigest(), "seconds": round(time.time() - started, 1),
                           "program": _ext(filename) in PROGRAMS or _ext(final_url) in PROGRAMS,
                           "content_type": kind})
    _mark_of_the_web(drive.path(item), final_url)
    return item

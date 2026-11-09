"""Phase 6: Drive, podcasts, music, research pages, downloads - without the
network (the real runs are recorded in the 1.1.36 notes)."""
import asyncio
import io
import os
import wave

import pytest

from app import download_agent, drive, music, podcast, research_pages


@pytest.fixture(autouse=True)
def data(tmp_path, monkeypatch):
    monkeypatch.setattr(drive.settings, "DATA_DIR", str(tmp_path))
    return tmp_path


# --- Drive --------------------------------------------------------------------------

def test_drive_keeps_names_safe_and_files_inside_it():
    a = drive.add(b"x", name="..\\..\\Windows\\evil.txt", kind="file")
    assert a["name"] == "evil.txt" and os.path.dirname(drive.path(a)) == os.path.realpath(drive.root())
    b = drive.add(b"y", name="evil.txt", kind="file")
    assert b["name"] == "evil (2).txt"
    assert drive.safe_name("CON") == "file" and drive.safe_name('a<b>:c?.pdf') == "a_b__c_.pdf"


def test_drive_lists_searches_renames_and_removes():
    a = drive.add(b"1", name="Podcast - solar.wav", kind="podcast", meta={"transcript": "photons"})
    drive.add(b"2", name="notes.txt", kind="file")
    assert [i["id"] for i in drive.listing("podcast")] == [a["id"]]
    assert [i["id"] for i in drive.listing(query="photons")] == [a["id"]]
    renamed = drive.update(a["id"], name="Solar episode")
    assert renamed["name"] == "Solar episode.wav" and os.path.isfile(drive.path(renamed))
    drive.remove(a["id"])
    assert drive.get(a["id"]) is None


def test_a_page_from_the_web_cannot_act_as_the_app():
    page = drive.add(b"<script>alert(1)</script>", name="r.html", kind="page")
    r = drive.response(page)
    assert "sandbox" in r.headers["content-security-policy"] and r.headers["x-content-type-options"] == "nosniff"
    exe = drive.add(b"MZ", name="setup.exe", kind="download")
    assert drive.response(exe).headers["content-disposition"].startswith("attachment")
    wav = drive.add(b"RIFF", name="a.wav", kind="music")
    assert drive.response(wav).headers["content-disposition"].startswith("inline")


def test_a_member_sees_shared_files_and_their_own_only():
    mine = drive.add(b"1", name="private.txt", kind="file")
    shared = drive.add(b"2", name="shared.txt", kind="file", shared=True)
    theirs = drive.add(b"3", name="riya.txt", kind="team", owner=7, shared=False)
    seen = {i["id"] for i in drive.listing(visible_to=7, member=True)}
    assert seen == {shared["id"], theirs["id"]} and mine["id"] not in seen


# --- podcast ------------------------------------------------------------------------

def test_a_script_is_read_as_json_or_as_lines():
    assert podcast.parse_script('[{"speaker": "Asha", "text": "Hi"}, {"speaker": "Dev", "text": "Hello"}]') == \
        [("Asha", "Hi"), ("Dev", "Hello")]
    assert podcast.parse_script("**Asha:** Welcome!\nDev: Thanks.\nNarrator: ignored") == \
        [("Asha", "Welcome!"), ("Dev", "Thanks.")]


def test_a_long_script_is_recorded_in_parts():
    turns = [("Asha" if i % 2 else "Dev", "word " * 100) for i in range(20)]
    parts = podcast.chunks(turns, limit=1800)
    assert len(parts) > 1 and sum(len(p) for p in parts) == 20


def _wav(seconds, rate=24000):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"\x01\x00" * int(rate * seconds))
    return buf.getvalue()


def test_the_offline_voice_takes_over_when_gemini_fails():
    def gemini(piece, voices):
        raise RuntimeError("HTTP 429")
    said = []

    def offline(text, gender):
        said.append(gender)
        return _wav(0.5, rate=22050)                    # resampled to 24 kHz
    pcm, voice = podcast.speak([("Asha", "a"), ("Dev", "b")], gemini=gemini, offline=offline)
    assert voice == "offline" and said == ["female", "male"]
    assert abs(len(pcm) / 2 / podcast.RATE - (0.5 * 2 + 0.35 * 2)) < 0.05


def test_a_podcast_lands_in_the_drive(monkeypatch):
    monkeypatch.setattr(podcast, "gather", lambda topic, url, emit: {"title": topic, "text": "Solar cells...",
                                                                      "sources": [{"n": 1, "title": "S", "url": "https://x"}]})

    async def script(material, minutes, language):
        return [("Asha", "Welcome"), ("Dev", "Thanks"), ("Asha", "So?"), ("Dev", "Photons.")]
    monkeypatch.setattr(podcast, "write_script", script)
    monkeypatch.setattr(podcast, "speak", lambda turns, emit: (b"\x00\x00" * 24000, "Gemini"))
    item = asyncio.run(podcast.make(topic="Solar"))
    assert item["kind"] == "podcast" and item["meta"]["seconds"] == 1.0 and "Dev: Photons." in item["meta"]["transcript"]
    with wave.open(drive.path(item)) as w:
        assert w.getframerate() == 24000


def test_a_local_link_is_refused_for_a_podcast():
    with pytest.raises(podcast.PodcastError):
        podcast.gather(url="http://192.168.1.1/admin")


# --- music --------------------------------------------------------------------------

def test_when_neither_cloud_engine_plays_it_is_composed_here(monkeypatch):
    monkeypatch.setattr(music, "lyria", lambda prompt: (_ for _ in ()).throw(
        music.MusicError("Google's Lyria needs a Gemini plan with billing.")))
    from app import cloud_media, drive, music_synth
    monkeypatch.setattr(cloud_media, "generate_music", lambda *a, **k: (_ for _ in ()).throw(
        cloud_media.CloudMediaError("today's free GPU time is used up")))

    async def words_only(prompt):
        return music_synth.guess(prompt)
    monkeypatch.setattr(music_synth, "plan", words_only)
    kept = []
    monkeypatch.setattr(drive, "add", lambda *a, **k: kept.append((a, k)) or {"id": "x", **k})
    item = music.make("lo-fi piano beat")
    assert item["meta"]["engine"].startswith("Composed on this computer")
    assert "billing" in item["meta"]["why_not_cloud"] and "free GPU time" in item["meta"]["why_not_cloud"]
    assert kept[0][0][0][:4] == b"RIFF"


def test_without_lyria_the_free_cloud_makes_the_music(monkeypatch):
    monkeypatch.setattr(music, "lyria", lambda prompt: (_ for _ in ()).throw(
        music.MusicError("Google's Lyria needs a Gemini plan with billing.")))
    from app import cloud_media, drive

    def fake(prompt, out_path, note=lambda _m: None, should_stop=lambda: False):
        open(out_path, "wb").write(b"RIFF....WAVE")
        return out_path
    monkeypatch.setattr(cloud_media, "generate_music", fake)
    kept = []
    monkeypatch.setattr(drive, "add", lambda *a, **k: kept.append(k) or {"id": "x", **k})
    item = music.make("lo-fi piano beat")
    assert item["meta"]["engine"] == "MusicGen on Hugging Face (free)"
    assert "billing" in item["meta"]["why_not_lyria"]


def test_lyria_music_is_kept_with_its_engine(monkeypatch):
    monkeypatch.setattr(music, "lyria", lambda prompt: (b"ID3...", "audio/mpeg"))
    item = music.make("lo-fi piano beat")
    assert item["name"].endswith(".mp3") and "Lyria" in item["meta"]["engine"]


# --- research pages ------------------------------------------------------------------

def test_a_research_page_has_no_scripts_and_only_real_citations():
    sources = [{"n": 1, "title": "NASA", "url": "https://nasa.gov/webb", "domain": "nasa.gov", "date": "2025"},
               {"n": 2, "title": "Bad", "url": "javascript:alert(1)", "domain": "x", "date": ""}]
    md = "Webb sees infrared [1]. Made up [7].\n\n## More\n- A [link](javascript:alert(1)) here"
    page = research_pages.render("What is Webb?", md, sources)
    assert "<script" not in page.lower()
    # As words it is harmless; as a link it would run when clicked.
    assert 'href="javascript' not in page.lower() and "href='javascript" not in page.lower()
    assert 'href="#src-1"' in page and "[7]" not in page and 'href="https://nasa.gov/webb"' in page


# --- downloads ------------------------------------------------------------------------

def test_file_links_are_found_on_a_page():
    html = ('<a href="/files/report-2024.pdf">Annual report (PDF)</a><a href="/about">About</a>'
            '<a href="https://cdn.example.com/setup.exe?x=1">Installer</a>')
    found = download_agent.links_in(html, "https://example.com/reports/")
    assert [(f["ext"], f["url"]) for f in found] == [("pdf", "https://example.com/files/report-2024.pdf"),
                                                     ("exe", "https://cdn.example.com/setup.exe?x=1")]


def test_the_publishers_own_site_is_ranked_first():
    def search(q):
        return [{"url": "https://docs.pyth.onl/3/download.html", "title": "Python docs mirror"},
                {"url": "https://docs.python.org/3/download.html", "title": "Download Python documentation"}]

    def page(url):
        return '<a href="archives/python-docs-pdf-a4.zip">PDF A4</a>'
    found = download_agent.find("Python documentation PDF", search=search, get_page=page)
    assert found[0]["site"] == "python.org"


def test_a_name_with_a_type_in_it_is_not_a_type_and_the_build_fits(monkeypatch):
    monkeypatch.setattr(download_agent, "_machine_arch", lambda: "x64")
    page = "https://7-zip.org/download.html"
    found = [{"url": "https://7-zip.org/a/7za920.zip", "text": "Download", "ext": "zip", "page": page},
             {"url": "https://7-zip.org/a/7z2301-arm64.exe", "text": "Download", "ext": "exe", "page": page},
             {"url": "https://7-zip.org/a/7z2301-x64.exe", "text": "Download", "ext": "exe", "page": page}]

    def best(request):
        return max(found, key=lambda c: download_agent._score(request, c))["url"]
    assert best("7-Zip installer for Windows").endswith("7z2301-x64.exe")
    assert best("7-Zip portable zip").endswith(".zip")


def test_downloads_never_reach_this_computer_or_the_network():
    for url in ("http://127.0.0.1:3003/api/x", "http://192.168.1.1/fw.bin", "file:///C:/x"):
        with pytest.raises(download_agent.DownloadError):
            download_agent.fetch(url)
    with pytest.raises(download_agent.DownloadError):
        download_agent._Redirects().redirect_request(None, None, 302, "", {}, "http://10.0.0.5/inner")


class _Response:
    def __init__(self, body, kind, url="https://example.com/r.pdf"):
        self.body, self.headers, self.url = io.BytesIO(body), {"Content-Type": kind, "Content-Length": str(len(body))}, url

    def read(self, n=-1):
        return self.body.read(n)

    def geturl(self):
        return self.url

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class _Opener:
    def __init__(self, response):
        self.response = response

    def open(self, request, timeout=0):
        return self.response


def test_a_web_page_is_not_saved_as_the_file():
    with pytest.raises(download_agent.DownloadError) as err:
        download_agent.fetch("https://example.com/r.pdf", opener=_Opener(_Response(b"<html>login</html>", "text/html")))
    assert "web page" in str(err.value)


def test_a_download_is_kept_with_its_hash_and_marked_as_from_the_internet():
    item = download_agent.fetch("https://example.com/r.pdf", opener=_Opener(_Response(b"%PDF-1.7 hello", "application/pdf")))
    assert item["kind"] == "download" and len(item["meta"]["sha256"]) == 64
    if os.name == "nt":
        with open(drive.path(item) + ":Zone.Identifier", encoding="utf-8") as fh:
            assert "ZoneId=3" in fh.read()


def test_too_big_is_stopped():
    with pytest.raises(download_agent.DownloadError):
        download_agent.fetch("https://example.com/r.pdf", max_bytes=5,
                             opener=_Opener(_Response(b"%PDF-1.7 hello", "application/pdf")))


def test_the_app_keeps_a_drive_pages_sandbox(tmp_path, monkeypatch):
    """The security-headers middleware replaced the page's sandbox with the
    app's own policy (inline scripts allowed) - found by opening a research
    page in the Drive. It must keep the sandbox and allow only same-origin
    framing; every other response keeps DENY."""
    from fastapi.testclient import TestClient

    from app import main
    item = drive.add(b"<html><script>alert(1)</script></html>", name="r.html", kind="page")
    main.app.dependency_overrides[drive._user] = lambda: object()
    try:
        client = TestClient(main.app)
        page = client.get("/api/drive/%s/file" % item["id"])
    finally:
        main.app.dependency_overrides.pop(drive._user, None)
    assert page.status_code == 200
    assert page.headers["content-security-policy"].startswith("sandbox")
    assert "unsafe-inline' 'unsafe-eval" not in page.headers["content-security-policy"]
    assert page.headers["x-frame-options"] == "SAMEORIGIN"
    other = client.get("/health")
    assert other.headers["x-frame-options"] == "DENY" and "sandbox" not in other.headers["content-security-policy"]

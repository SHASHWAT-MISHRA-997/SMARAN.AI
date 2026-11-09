"""Asked for a program, the installer for this PC comes first."""
from app import download_agent


def _c(url, text):
    return {"url": url, "text": text, "ext": url.rsplit(".", 1)[1],
            "page": "https://www.videolan.org/vlc/download-windows.html",
            "page_title": "Download official VLC media player for Windows"}


def test_64_bit_installer_beats_32_bit_archive(monkeypatch):
    monkeypatch.setattr(download_agent, "_machine_arch", lambda: "x64")
    found = [_c("https://get.videolan.org/vlc/3.0.24/win32/vlc-3.0.24-win32.7z", "7zip package"),
             _c("https://get.videolan.org/vlc/3.0.24/win32/vlc-3.0.24-win32.exe", "Installer"),
             _c("https://get.videolan.org/vlc/3.0.24/win64/vlc-3.0.24-win64.exe", "Installer for 64bit version")]
    best = max(found, key=lambda c: download_agent._score("VLC media player for Windows", c))
    assert best["url"].endswith("win64.exe")

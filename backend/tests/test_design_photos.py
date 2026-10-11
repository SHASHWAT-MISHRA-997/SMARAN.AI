"""Design Studio photos match the page: alt text searched on Openverse."""
import io
import json

from app import design_photos


def _fake(results, seen):
    class Resp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def urlopen(request, timeout=0):
        seen.append(request.full_url)
        return Resp(json.dumps({"results": results}).encode())
    return urlopen


def test_alt_text_becomes_a_search_and_a_credited_photo(monkeypatch):
    seen = []
    design_photos._CACHE.clear()
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", _fake([
        {"url": "http://insecure/x.jpg"},
        {"url": "https://live.staticflickr.com/1/c.jpg", "title": "Croissants", "creator": "Ann",
         "license": "cc0", "foreign_landing_url": "https://flickr.com/p/1"}], seen))
    got = design_photos.find("Fresh croissants on a wooden table")
    assert got == {"url": "https://live.staticflickr.com/1/c.jpg", "title": "Croissants", "creator": "Ann",
                   "license": "CC0", "page": "https://flickr.com/p/1"}
    assert "q=fresh+croissants+wooden+table" in seen[0]
    assert "license_type=commercial%2Cmodification" in seen[0]


def test_nothing_to_search_or_a_failure_gives_none(monkeypatch):
    design_photos._CACHE.clear()
    assert design_photos.find("hero image") is None

    def boom(*a, **k):
        raise OSError("offline")
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", boom)
    assert design_photos.find("mountain lake") is None

"""Design Studio photos match the page: alt text searched on Openverse."""
import io
import json

from app import design_photos

def test_descriptive_style_words_cannot_push_a_product_id_out_of_search():
    query=design_photos._words('Create ultra realistic high quality attractive Kawasaki H2R motorcycle images')
    assert 'kawasaki' in query and 'h2r' in query

def test_last_resort_keeps_the_whole_page_topic(monkeypatch):
    queries=[]
    monkeypatch.setattr(design_photos,'_find_query',lambda query,used=None:queries.append(query) or None)
    assert design_photos.find('An empty rooftop',topic='solar energy') is None
    assert queries[-1]=='solar energy'
    assert 'solar' not in queries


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
        {"url": "https://live.staticflickr.com/1/c.jpg", "title": "Fresh croissants on a wooden table", "creator": "Ann",
         "license": "cc0", "foreign_landing_url": "https://flickr.com/p/1"}], seen))
    got = design_photos.find("Fresh croissants on a wooden table")
    assert got == {"url": "https://live.staticflickr.com/1/c.jpg", "title": "Fresh croissants on a wooden table", "creator": "Ann",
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


def test_large_photos_come_first(monkeypatch):
    seen = []
    design_photos._CACHE.clear()
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", _fake([
        {"url": "https://x.org/small.jpg", "width": 164, "title": "sunset coast small"},
        {"url": "https://x.org/big.jpg", "width": 1024, "title": "sunset coast big"}], seen))
    assert design_photos.find("sunset coast")["url"] == "https://x.org/big.jpg"


def test_never_an_adult_photo_and_never_an_unrelated_one(monkeypatch):
    seen = []
    design_photos._CACHE.clear()
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", _fake([
        {"url": "https://x.org/1.jpg", "title": "Sexy bride getting ready and topless", "width": 1024},
        {"url": "https://x.org/2.jpg", "title": "Bride getting ready", "mature": True, "width": 1024},
        {"url": "https://x.org/3.jpg", "title": "Morning", "tags": [{"name": "nude"}, {"name": "bride"}]},
        {"url": "https://x.org/4.jpg", "title": "Lumber Exchange Building", "width": 1024},
        {"url": "https://x.org/5.jpg", "title": "Bride getting ready", "tags": [{"name": "wedding"}],
         "width": 1024}], seen))
    assert design_photos.find("wedding bride getting ready")["url"] == "https://x.org/5.jpg"


def test_one_shared_word_is_not_a_match(monkeypatch):
    seen = []
    design_photos._CACHE.clear()
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", _fake([
        {"url": "https://x.org/4.jpg", "title": "Lumber Exchange Building", "width": 1024}], seen))
    assert design_photos.find("wedding ring exchange") is None
    assert all("q=exchange&" not in u for u in seen)          # never searched for one word alone


def test_toys_covers_and_drawings_are_not_photos_of_the_thing(monkeypatch):
    seen = []
    design_photos._CACHE.clear()
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", _fake([
        {"url": "https://x.org/lego.jpg", "title": "An Exclusive First Look! wedding", "tags": [{"name": "lego"}]},
        {"url": "https://x.org/real.jpg", "title": "Wedding first look", "width": 1024}], seen))
    assert design_photos.find("wedding first look")["url"] == "https://x.org/real.jpg"


def test_the_page_topic_is_never_dropped(monkeypatch):
    seen = []
    design_photos._CACHE.clear()
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", _fake([
        {"url": "https://x.org/lego.jpg", "title": "An Exclusive First Look", "width": 1024}], seen))
    assert design_photos.find("First look", topic="wedding") is None
    assert all("wedding" in u for u in seen), seen       # every search kept the topic


def test_one_photo_per_series(monkeypatch):
    seen = []
    design_photos._CACHE.clear()
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", _fake([
        {"url": "https://x.org/a.jpg", "title": "Wedding day", "width": 1024},
        {"url": "https://x.org/b.jpg", "title": "Wedding day", "width": 1024},
        {"url": "https://x.org/c.jpg", "title": "Wedding dance", "width": 1024}], seen))
    from app.design_photos import PhotoRequest, photos
    got = photos(PhotoRequest(alts=["wedding day", "wedding day", "wedding dance"]), _user=None)["photos"]
    assert [p and p["url"] for p in got] == ["https://x.org/a.jpg", None, "https://x.org/c.jpg"]


def _route(pexels, openverse, seen):
    class Resp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def urlopen(request, timeout=0):
        seen.append(request.full_url)
        if "pexels.com" in request.full_url:
            if pexels is None:
                raise OSError("429 Too Many Requests")
            return Resp(json.dumps({"photos": pexels}).encode())
        return Resp(json.dumps({"results": openverse}).encode())
    return urlopen


def test_with_a_pexels_key_pexels_is_asked_first(monkeypatch):
    seen = []
    design_photos._CACHE.clear()
    monkeypatch.setenv("PEXELS_API_KEY", "test-key")
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", _route([
        {"alt": "Topless model on a beach", "src": {"large2x": "https://images.pexels.com/bad.jpg"}},
        {"alt": "Bride and groom at sunset", "photographer": "Asha", "url": "https://www.pexels.com/photo/1/",
         "src": {"large2x": "https://images.pexels.com/1.jpg"}}], [], seen))
    got = design_photos.find("bride and groom", topic="wedding")
    assert got == {"url": "https://images.pexels.com/1.jpg", "title": "Bride and groom at sunset", "creator": "Asha",
                   "license": "Pexels License", "page": "https://www.pexels.com/photo/1/"}
    assert "pexels.com" in seen[0]


def test_pexels_failing_falls_back_to_openverse(monkeypatch):
    seen = []
    design_photos._CACHE.clear()
    monkeypatch.setenv("PEXELS_API_KEY", "test-key")
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", _route(None, [
        {"url": "https://x.org/w.jpg", "title": "wedding bride groom", "width": 1024}], seen))
    assert design_photos.find("bride groom", topic="wedding")["url"] == "https://x.org/w.jpg"


def test_without_a_key_pexels_is_never_called(monkeypatch):
    seen = []
    design_photos._CACHE.clear()
    monkeypatch.delenv("PEXELS_API_KEY", raising=False)
    monkeypatch.setattr(design_photos.urllib.request, "urlopen", _route([], [], seen))
    design_photos.find("bride groom", topic="wedding")
    assert seen and not any("pexels.com" in u for u in seen)

"""The Cloud tabs: offered by the keys actually held, and they make something."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest

from app import cloud_media


class _Resp:
    def __init__(self, status=200, content=b"", ctype="image/jpeg", text=""):
        self.status_code = status
        self.content = content
        self.headers = {"content-type": ctype}
        self.text = text


@pytest.fixture(autouse=True)
def no_keys(monkeypatch):
    for env in ("NVIDIA_API_KEY", "REPLICATE_API_TOKEN"):
        monkeypatch.delenv(env, raising=False)
    # The free limit's real waits (up to 90 s each) are not waited in tests.
    monkeypatch.setattr(cloud_media.time, "sleep", lambda _s: None)


def test_video_never_offers_replicate_even_with_a_key(monkeypatch):
    monkeypatch.setenv("REPLICATE_API_TOKEN", "r8_test")
    assert "replicate" not in {p["id"] for p in cloud_media.providers("video")}
    with pytest.raises(cloud_media.CloudMediaError):
        cloud_media.generate_video("replicate", "any/model", "a kite", "16:9", 4, "x.mp4", lambda _m: None)


def test_busy_wan_falls_back_to_ltx(monkeypatch, tmp_path):
    tried = []

    def fake(model, *args, **kwargs):
        tried.append(model)
        if model == "wan-2.2":
            raise cloud_media.CloudMediaError("Wan 2.2 on Hugging Face could not make it this time.")
        return {"path": "made.mp4"}

    monkeypatch.setattr(cloud_media, "_hf_video", fake)
    notes = []
    made = cloud_media.generate_video("huggingface", "wan-2.2", "a kite", "16:9", 4,
                                      str(tmp_path / "v.mp4"), notes.append)
    assert made == {"path": "made.mp4"} and tried == ["wan-2.2", "ltx-video"]
    assert "LTX-Video instead" in notes[-1]


@pytest.mark.parametrize('broken_job', [True, False])
def test_failed_motion_response_falls_back_with_the_same_source_image(monkeypatch, tmp_path, broken_job):
    from contextlib import nullcontext

    import httpx

    endpoints = []
    uploads = []
    payloads = []

    def upload(space, picture, label):
        uploads.append((label, picture))
        return '/tmp/frame.png'

    def post(url, **kwargs):
        endpoints.append(url.rsplit('/', 1)[-1])
        payloads.append(kwargs['json']['data'])
        return httpx.Response(200, json=[] if broken_job and len(endpoints) == 1 else {'event_id': 'valid-id'})

    monkeypatch.setattr(cloud_media, '_upload', upload)
    monkeypatch.setattr(cloud_media.httpx, 'post', post)
    response = httpx.Response(200, text='event: complete\ndata: [{"url":"https://example.com/video.mp4"}]')
    monkeypatch.setattr(cloud_media.httpx, 'stream', lambda *args, **kwargs: nullcontext(response))
    def download(_url, output, label):
        content = b'<html>unavailable</html>' if label == 'Wan 2.2' else b'\x00\x00\x00\x18ftypisom'
        Path(output).write_bytes(content)

    monkeypatch.setattr(cloud_media, '_download', download)
    picture = str(tmp_path / 'source.png')

    result = cloud_media.generate_video('huggingface', 'wan-2.2', 'A kite moves', '9:16', 2,
                                        str(tmp_path / 'video.mp4'), lambda _message: None, source_image=picture)

    assert result['model'] == 'ltx-video'
    assert endpoints == ['generate_video', 'image_to_video']
    assert uploads == [('Wan 2.2', picture), ('LTX-Video', picture)]
    assert payloads[-1][4:6] == [768, 448]


def test_stopped_motion_leaves_no_generated_starting_image_or_fallback(monkeypatch, tmp_path):
    attempts = []

    def paint(provider, model, prompt, aspect, path, note, *, should_stop):
        Path(path).touch()
        raise cloud_media.CloudMediaError('Stopped.', retryable=False)

    monkeypatch.setattr(cloud_media, 'generate_image', paint)
    monkeypatch.setattr(cloud_media, '_gradio', lambda *args: attempts.append(args))
    with pytest.raises(cloud_media.CloudMediaError, match='Stopped'):
        cloud_media.generate_video('huggingface', 'wan-2.2', 'A kite moves', '16:9', 2,
                                   str(tmp_path / 'video.mp4'), lambda _message: None)

    assert attempts == []
    assert list(tmp_path.iterdir()) == []


def test_undisclosed_space_error_is_not_marked_as_quota_used(monkeypatch):
    recorded = []
    monkeypatch.setattr(cloud_media, 'record_media_quota', lambda *args: recorded.append(args))
    assert 'did not supply a reason' in cloud_media._space_error('Wan', 'null')
    assert recorded == []
    assert 'used up' in cloud_media._space_error('Wan', '"GPU quota exceeded"')
    assert recorded[0][:2] == ('huggingface', 'quota_used')


def test_nvidia_busy_is_tried_again(monkeypatch, tmp_path):
    from app import media_router
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test")
    monkeypatch.setattr(cloud_media.time, "sleep", lambda _s: None)
    calls = []

    def flaky(entry, prompt, w, h, seed, out, note):
        calls.append(1)
        if len(calls) < 2:
            raise media_router._SourceFailed(504, "HTTP 504")
        return {"path": out}

    monkeypatch.setattr(media_router, "_nvidia_image", flaky)
    notes = []
    made = cloud_media.generate_image("nvidia", "black-forest-labs/flux.1-dev", "x y", "1:1",
                                      str(tmp_path / "n.png"), notes.append)
    assert made["path"].endswith("n.png") and len(calls) == 2
    assert any("trying again" in n for n in notes)


def test_images_work_with_no_key_at_all_and_nvidia_leads_when_saved(monkeypatch):
    listed = {p["id"]: p for p in cloud_media.providers("image")}
    assert listed["huggingface"]["ready"] and listed["huggingface"]["cost"] == "free"
    assert listed["aihorde"]["ready"] and str(listed["aihorde"]["cost"]).startswith("free")
    assert not listed["nvidia"]["ready"]
    # Only free services, and never Replicate.
    assert set(listed) <= {"local", "nvidia", "aihorde", "huggingface"} and "replicate" not in listed
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test")
    ids = [p["id"] for p in cloud_media.providers("image")]
    nvidia = next(p for p in cloud_media.providers("image") if p["id"] == "nvidia")
    assert nvidia["ready"] and nvidia["cost"] == "free" and ids.index("nvidia") < ids.index("huggingface")


def test_video_is_free_with_no_key_on_hugging_face_or_this_pc(monkeypatch, tmp_path):
    # FreeVideo (MiniMax H3 on this PC, app/freevideo.py) is the other free
    # way; here it is not installed, so it is listed but not ready.
    monkeypatch.setenv("FREEVIDEO_HOME", str(tmp_path / "none"))
    listed = {p["id"]: p for p in cloud_media.providers("video")}
    assert set(listed) == {"freevideo", "huggingface"}
    hf = listed["huggingface"]
    assert hf["ready"] and hf["cost"] == "free"
    assert [m["id"] for m in hf["models"]] == ["wan-2.2", "ltx-video"]
    assert not listed["freevideo"]["ready"] and listed["freevideo"]["cost"].startswith("free")


def _flux_answers(monkeypatch, tmp_path, answer):
    """Stand in for the Hugging Face Space and the file download."""
    asked = []

    def gradio(space, endpoint, data, should_stop, label):
        asked.append(data)
        if isinstance(answer, Exception):
            raise answer
        return {"url": answer}

    def download(url, path, label):
        # a real picture, in the format the address names
        from PIL import Image
        Image.new("RGB", (4, 4), "red").save(path, "WEBP" if path.endswith(".webp") else "PNG")

    monkeypatch.setattr(cloud_media, "_gradio", gradio)
    monkeypatch.setattr(cloud_media, "_download", download)
    return asked


def test_a_free_picture_is_made_with_flux_on_hugging_face(monkeypatch, tmp_path):
    asked = _flux_answers(monkeypatch, tmp_path, "https://space.example/file/out.webp")
    made = cloud_media.generate_image("huggingface", "flux-1-schnell", "a red apple", "16:9",
                                      str(tmp_path / "a.png"), lambda _m: None)
    assert made["used"] == ("huggingface", "flux-1-schnell")
    # WebP comes back; the library keeps PNG, so that is what is saved
    assert made["path"].endswith(".png") and Path(made["path"]).exists()
    assert not Path(made["path"]).with_suffix(".webp").exists()
    # the description, then seed, randomise, width, height, steps
    assert asked[0][0].startswith("a red apple") and asked[0][3:5] == [1344, 768] and asked[0][5] == 4


def test_quality_asks_flux_for_more_steps(monkeypatch, tmp_path):
    asked = _flux_answers(monkeypatch, tmp_path, "https://space.example/file/out.png")
    made = cloud_media.generate_image("huggingface", "flux-1-schnell", "a kite", "1:1",
                                      str(tmp_path / "b.png"), lambda _m: None, "quality")
    assert asked[0][5] == 8 and made["path"].endswith(".png")


def test_a_busy_hugging_face_is_made_on_ai_horde_and_said(monkeypatch, tmp_path):
    from app.updates import APP_VERSION
    _flux_answers(monkeypatch, tmp_path, cloud_media.CloudMediaError("FLUX.1-schnell on Hugging Face is busy."))
    sent = {}

    class Answer:
        def __init__(self, body, status=200):
            self._body, self.status_code = body, status

        def json(self):
            return self._body

    def post(url, headers=None, json=None, **_):
        sent.update(url=url, headers=headers, body=json)
        return Answer({"id": "job1"}, 202)

    def get(url, **_):
        if "/check/" in url:
            return Answer({"done": True})
        return Answer({"generations": [{"img": "https://horde.example/out.webp"}]})

    monkeypatch.setattr(cloud_media.httpx, "post", post)
    monkeypatch.setattr(cloud_media.httpx, "get", get)
    notes = []
    made = cloud_media.generate_image("huggingface", "flux-1-schnell", "a kite", "9:16",
                                      str(tmp_path / "c.png"), notes.append)
    assert made["used"] == ("huggingface", "ai-horde-fallback") and Path(made["path"]).exists()
    assert made["path"].endswith(".png")
    assert (made["width"], made["height"]) == (320, 576)
    assert any("AI Horde" in n for n in notes)
    # the service is told which build is calling, not a version typed in once
    assert sent["headers"]["Client-Agent"] == "SMARAN.AI:%s:app" % APP_VERSION
    assert sent["body"]["nsfw"] is False and sent["body"]["censor_nsfw"] is True


def test_stop_is_not_answered_by_another_service(monkeypatch, tmp_path):
    _flux_answers(monkeypatch, tmp_path, cloud_media.CloudMediaError("Stopped."))
    monkeypatch.setattr(cloud_media.httpx, "post", lambda *a, **k: pytest.fail("AI Horde was asked after Stop"))
    with pytest.raises(cloud_media.CloudMediaError, match="Stopped"):
        cloud_media.generate_image("huggingface", "flux-1-schnell", "a kite", "1:1",
                                   str(tmp_path / "d.png"), lambda _m: None)


def test_a_file_that_is_not_a_picture_is_said_not_saved(tmp_path):
    bad = tmp_path / "x.webp"
    bad.write_bytes(b"<html>busy</html>")
    with pytest.raises(cloud_media.CloudMediaError, match="could not be read"):
        cloud_media._as_png(str(bad))
    assert not bad.exists()
    kept = tmp_path / "y.jpg"
    kept.write_bytes(b"jpeg")
    assert cloud_media._as_png(str(kept)) == str(kept)


def test_pollinations_is_gone_from_the_code():
    import inspect
    source = inspect.getsource(cloud_media).lower()
    assert "pollinations.ai" not in source and "pollinations_key" not in source
    with pytest.raises(cloud_media.CloudMediaError):
        cloud_media.generate_video("pollinations", "x", "a kite", "16:9", 5, "unused.mp4", lambda _m: None)

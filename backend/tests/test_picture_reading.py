"""A picture attached to a chat is read by a model that can see (screen_vision),
not by a Docker image service the desktop app does not have."""
import pytest

from app import screen_vision, utils


def _picture(tmp_path):
    from PIL import Image
    path = tmp_path / "shop.png"
    Image.new("RGB", (40, 30), (200, 30, 30)).save(path)
    return str(path)


def test_a_picture_is_described_by_a_model_that_can_see(tmp_path, monkeypatch):
    monkeypatch.delenv("LOCAL_IMAGE_SERVICE_URL", raising=False)
    monkeypatch.setattr(screen_vision, "ask", lambda q, b64: {"answer": "A red square. Text: none", "model": "m"})
    text = utils.parse_file_content(_picture(tmp_path), "png")
    assert "A red square" in text and "shop.png" in text


def test_no_model_says_what_to_set_up(tmp_path, monkeypatch):
    monkeypatch.delenv("LOCAL_IMAGE_SERVICE_URL", raising=False)
    monkeypatch.setattr(screen_vision, "ask", lambda q, b64: {"error": "no model that can see is set up"})
    with pytest.raises(ValueError, match="Gemini key"):
        utils.parse_file_content(_picture(tmp_path), "png")

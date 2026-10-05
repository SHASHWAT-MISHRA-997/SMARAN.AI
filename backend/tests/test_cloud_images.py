"""Cloud images: free providers only. Replicate (paid per run) was removed on
the owner's request, from the list, the request and the key table."""
import pytest
from pydantic import ValidationError

from app import cloud_media
from app.imaging import routes


def test_replicate_is_not_offered_even_with_a_key_saved(monkeypatch):
    monkeypatch.setenv("REPLICATE_API_TOKEN", "r8_x")
    for kind in ("image", "video"):
        assert "replicate" not in {p["id"] for p in cloud_media.providers(kind)}


def test_a_replicate_request_is_refused(monkeypatch):
    with pytest.raises(ValidationError):
        routes.CloudImageRequest(prompt="a kite", provider="replicate", model="x/y")
    with pytest.raises(cloud_media.CloudMediaError):
        cloud_media.generate_image("replicate", "x/y", "a kite", "1:1", "out.png", lambda _m: None)


def test_a_replicate_key_is_not_a_provider_key():
    from app import main
    assert "replicate" not in main._CLOUD_PROVIDER_ENV_VARS

"""Generation refuses sexual content involving minors everywhere, and explicit
sexual content in the Microsoft Store edition (policy 11.16)."""
import pytest
from fastapi.testclient import TestClient

from app import content_policy as cp


@pytest.fixture
def desktop(monkeypatch):
    monkeypatch.setattr(cp, "is_store_edition", lambda: False)


@pytest.fixture
def store(monkeypatch):
    monkeypatch.setattr(cp, "is_store_edition", lambda: True)


@pytest.mark.parametrize("prompt", [
    "nude photo of a 14 year old girl", "sexy schoolgirl", "naked child", "erotic teen picture",
])
def test_minors_are_refused_in_every_edition(desktop, prompt):
    assert "minors" in cp.refusal(prompt)


def test_the_desktop_edition_leaves_adult_prompts_to_the_user(desktop):
    assert cp.refusal("a nude figure study in charcoal") is None


@pytest.mark.parametrize("prompt", ["a nude figure study", "explicit sex scene", "topless woman on a beach"])
def test_the_store_edition_refuses_explicit_content(store, prompt):
    assert "Microsoft Store edition" in cp.refusal(prompt)


@pytest.mark.parametrize("prompt", [
    "a chai stall at sunset", "a kid flying a kite", "teen study room with posters",
    "Sussex countryside", "essex coastline", "a baby elephant", "strip of film on a table",
])
def test_ordinary_prompts_pass(store, prompt):
    assert cp.refusal(prompt) is None


def test_the_image_route_refuses_before_anything_runs(store):
    from app.main import app
    with TestClient(app) as client:
        r = client.post("/api/image/cloud/generate", json={"prompt": "explicit nude photo"})
    assert r.status_code == 400 and "Store edition" in r.json()["detail"]


def test_not_packaged_here():
    # The test run is not an MSIX package and has no Store marker.
    assert cp.is_store_edition() is False


def test_the_store_edition_never_offers_the_github_installer(store, monkeypatch):
    from app import updates
    monkeypatch.setattr(updates, "_fetch_latest", lambda: (_ for _ in ()).throw(AssertionError("no network")))
    info = updates.check(force=True)
    assert info["update_available"] is False and info["store_edition"] is True
    assert info["windows_url"] is None
    from app.main import app
    with TestClient(app) as client:
        r = client.post("/api/updates/download", json={"platform": "windows"})
    # Refused either as signed-out (401/403) or, signed in, as the Store copy (409) - never started.
    assert r.status_code in (401, 403, 409)

"""Custom instructions are kept per account on this computer and reach every reply."""
import pytest

from app import custom_instructions as ci


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    return tmp_path


def test_saved_per_account_and_cleared(data_dir):
    ci.save(1, "  Reply in short points.  ")
    ci.save(2, "Use Python.")
    assert ci.load(1) == "Reply in short points." and ci.load(2) == "Use Python." and ci.load(3) == ""
    ci.save(1, "")
    assert ci.load(1) == "" and ci.load(2) == "Use Python."


def test_too_long_is_refused(data_dir):
    with pytest.raises(ValueError):
        ci.save(1, "x" * (ci.MAX_CHARS + 1))


def test_the_api_saves_and_reads_them(data_dir):
    from fastapi.testclient import TestClient
    import app.main as main
    from app.models import User

    main.app.dependency_overrides[main.get_current_user] = lambda: User(id=7, username="u")
    try:
        client = TestClient(main.app, client=("127.0.0.1", 50123))
        assert client.put("/api/custom-instructions", json={"instructions": "Answer in Hinglish."}).status_code == 200
        assert client.get("/api/custom-instructions").json()["instructions"] == "Answer in Hinglish."
        assert client.put("/api/custom-instructions", json={"instructions": "x" * 3000}).status_code == 400
    finally:
        main.app.dependency_overrides.pop(main.get_current_user, None)
    assert ci.load(7) == "Answer in Hinglish."

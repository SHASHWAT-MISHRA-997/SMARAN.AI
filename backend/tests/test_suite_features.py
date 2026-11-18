"""Backend API tests for Personalization, Custom Agents Store, Studios, and Workflow templates."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker


@pytest.fixture
def isolated_env(tmp_path, monkeypatch):
    from app.config import settings
    from app.database import Base
    from app.models import User, UserMemory
    import app.main as main
    from app.companion import get_current_user_dep

    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path / "data"))

    engine = create_engine(f"sqlite:///{tmp_path / 'test.db'}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    with TestingSessionLocal() as db:
        u = User(id=42, username="Test Owner", email="owner@example.com", password_hash="x", is_approved=True)
        db.add(u)
        db.add(UserMemory(user_id=42, fact="Works as an AI systems builder & entrepreneur", category="role"))
        db.add(UserMemory(user_id=42, fact="Builds with Python, FastAPI, React, and Android", category="stack"))
        db.commit()

    def override_user():
        return User(id=42, username="Test Owner", email="owner@example.com", is_approved=True)

    def override_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    main.app.dependency_overrides[main.get_current_user] = override_user
    main.app.dependency_overrides[get_current_user_dep] = override_user
    main.app.dependency_overrides[main.get_db] = override_db
    try:
        yield TestClient(main.app, client=("127.0.0.1", 50123)), tmp_path
    finally:
        main.app.dependency_overrides.pop(main.get_current_user, None)
        main.app.dependency_overrides.pop(get_current_user_dep, None)
        main.app.dependency_overrides.pop(main.get_db, None)


def test_personalization_crud_and_auto_research(isolated_env):
    client, _ = isolated_env
    res = client.get("/api/personalization")
    assert res.status_code == 200
    body = res.json()
    assert isinstance(body.get("trait_presets"), list) and len(body["trait_presets"]) >= 5

    put_res = client.put("/api/personalization", json={
        "nickname": "Architect",
        "occupation": "Staff Engineer",
        "profile": "Builds resilient multi-agent AI platforms.",
        "traits": ["Witty", "Straight Shooting"],
        "custom_instructions": "Prefer concise, verified answers.",
        "display_language": "English",
        "full_name": "Test Owner",
        "custom_dictionary": ["SMARAN.AI", "FastAPI"],
    })
    assert put_res.status_code == 200
    saved = put_res.json()["personalization"]
    assert saved["nickname"] == "Architect"
    assert saved["traits"] == ["Witty", "Straight Shooting"]
    assert "FastAPI" in saved["custom_dictionary"]

    from app import custom_instructions as ci
    prompt_block = ci.load_for_prompt(42)
    assert "Architect" in prompt_block
    assert "Straight Shooting" in prompt_block
    assert "Prefer concise, verified answers." in prompt_block
    assert "FastAPI" in prompt_block

    ar_res = client.post("/api/personalization/auto-research")
    assert ar_res.status_code == 200
    assert ar_res.json()["personalization"]["profile"]


def test_custom_agents_crud_and_launch(isolated_env):
    client, _ = isolated_env
    res = client.get("/api/custom-agents")
    assert res.status_code == 200
    agents = res.json()["agents"]
    ids = {a["id"] for a in agents}
    assert {"smartspend", "cyclecoach", "persona-pro", "multi-image-promptor", "viralpost", "autostartup"} <= ids

    created = client.post("/api/custom-agents", json={
        "name": "Legal Brief Summarizer",
        "tagline": "Distills contracts into obligations & red flags",
        "category": "Legal",
        "system_prompt": "Extract obligations, deadlines, and risk clauses cleanly.",
        "starter_prompt": "Review my NDA draft for risk.",
        "channels": ["telegram", "slack", "whatsapp"],
    })
    assert created.status_code == 200
    agent_id = created.json()["agent"]["id"]

    launched = client.post(f"/api/custom-agents/{agent_id}/launch")
    assert launched.status_code == 200
    assert launched.json()["agent"]["runs"] == 1

    # Deleting a built-in agent is rejected
    assert client.delete("/api/custom-agents/smartspend").status_code == 400

    deleted = client.delete(f"/api/custom-agents/{agent_id}")
    assert deleted.status_code == 200 and deleted.json()["deleted"] == agent_id


def test_studio_translate_and_audio(isolated_env, monkeypatch):
    client, _ = isolated_env
    from app import llm_text, drive
    from app.tts import kokoro

    async def fake_ask(sys_p, text):
        return f"[HI:{sys_p[:12]}] Namaste duniya"

    monkeypatch.setattr(llm_text, "ask", fake_ask)

    tr = client.post("/api/studio/translate", json={
        "text": "Hello world",
        "target_lang": "hi",
        "source_lang": "en",
        "tone": "standard",
    })
    assert tr.status_code == 200
    assert tr.json()["translated"].endswith("Namaste duniya")
    assert tr.json()["engine"] == "ai"

    # Audio studio returns a streaming job id and saves WAV via drive.add
    monkeypatch.setattr(kokoro, "synthesize", lambda text, lang, voice: b"RIFFfakewav")
    monkeypatch.setattr(drive, "add", lambda data=None, **kw: {"id": "drv_audio_1", "name": kw.get("name"), "kind": kw.get("kind")})

    aud = client.post("/api/studio/audio", json={
        "script": "Welcome to SMARAN Studio audio narration.",
        "voice": "female",
        "language": "en",
        "title": "Demo Narration",
    })
    assert aud.status_code == 200
    assert aud.json()["job_id"]


def test_workflow_blueprints_include_routine_templates(isolated_env):
    client, _ = isolated_env
    res = client.get("/api/agent/scheduler/blueprints")
    assert res.status_code == 200
    bps = {b["id"]: b for b in res.json()["blueprints"]}
    expected = {"daily-brief", "market-recap", "page-watcher", "research-watch", "content-planner", "company-watch"}
    assert expected <= set(bps.keys())
    for k in expected:
        assert bps[k].get("description")
        assert isinstance(bps[k].get("tags"), list) and bps[k]["tags"]
        assert bps[k].get("window")


def test_drive_upload_saves_document_into_vault(isolated_env):
    client, _ = isolated_env
    up = client.post(
        "/api/drive/upload",
        files={"file": ("enterprise_brief.txt", b"Q4 rollout plan verified.", "text/plain")},
    )
    assert up.status_code == 200
    item = up.json()["item"]
    assert item["name"] == "enterprise_brief.txt" and item["kind"] == "file"

    listing = client.get("/api/drive")
    assert listing.status_code == 200
    assert any(i["id"] == item["id"] for i in listing.json()["items"])

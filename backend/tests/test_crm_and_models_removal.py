"""Executive Dashboards & CRM: real persistence, real KPIs. And a model the
owner deleted stays deleted."""
import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import custom_agents
from app.config import settings


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(custom_agents, "_sync_crm_contact", lambda name, phone: None)
    app = FastAPI()
    app.include_router(custom_agents.crm_router)
    app.dependency_overrides[custom_agents._user] = lambda: object()
    return TestClient(app), tmp_path


def test_a_new_crm_starts_empty_with_its_stages(client):
    """No made-up sample deals: a new CRM holds only what the owner adds
    (sample data was removed - "only what is real")."""
    c, _ = client
    r = c.get("/api/crm")
    assert r.status_code == 200
    body = r.json()
    assert body["deals"] == []
    assert [s["id"] for s in body["stages"]] == ["lead", "qualified", "proposal", "negotiation", "won", "lost"]
    assert body["kpis"]["total_pipeline_value"] == 0 and body["kpis"]["won_revenue"] == 0


def test_deal_crud_updates_kpis_and_file(client):
    c, tmp = client
    won = c.post("/api/crm/deals", json={"title": "Pilot", "company": "Acme", "value": 165000, "stage": "won"})
    assert won.status_code == 200 and won.json()["kpis"]["won_revenue"] == 165000
    assert won.json()["kpis"]["win_rate_pct"] == 100.0
    assert (tmp / "crm_store.json").is_file()

    r = c.post("/api/crm/deals", json={"title": "Global  License", "company": "Nebula", "value": 320000, "stage": "lead"})
    assert r.status_code == 200
    deal = r.json()["deal"]
    assert deal["title"] == "Global License"
    assert r.json()["kpis"]["total_pipeline_value"] == 320000

    r = c.patch(f"/api/crm/deals/{deal['id']}", json={"stage": "lost"})
    assert r.status_code == 200
    k = r.json()["kpis"]
    assert k["lost_value"] == 320000
    assert k["win_rate_pct"] == 50.0

    assert c.patch(f"/api/crm/deals/{deal['id']}", json={"stage": "bogus"}).status_code == 400

    stored = json.loads((tmp / "crm_store.json").read_text(encoding="utf-8"))
    assert any(d["id"] == deal["id"] and d["stage"] == "lost" for d in stored["deals"])

    assert c.delete(f"/api/crm/deals/{deal['id']}").status_code == 200
    assert c.delete(f"/api/crm/deals/{deal['id']}").status_code == 404


def test_unknown_stage_on_create_falls_back_to_lead(client):
    c, _ = client
    r = c.post("/api/crm/deals", json={"title": "X", "stage": "nonsense"})
    assert r.json()["deal"]["stage"] == "lead"


def test_tasks_crud(client):
    c, _ = client
    before = c.get("/api/crm").json()["kpis"]["open_tasks_count"]
    t = c.post("/api/crm/tasks", json={"title": "Call Nebula CFO"}).json()
    assert t["kpis"]["open_tasks_count"] == before + 1
    tid = t["task"]["id"]
    done = c.patch(f"/api/crm/tasks/{tid}", json={"done": True}).json()
    assert done["task"]["done"] is True
    assert done["kpis"]["completed_tasks_count"] >= 1
    assert c.delete(f"/api/crm/tasks/{tid}").status_code == 200
    assert c.patch(f"/api/crm/tasks/{tid}", json={"done": False}).status_code == 404


def test_crm_writes_are_guarded():
    from app import local_guard
    for method in ("POST", "PATCH", "DELETE"):
        assert local_guard.needs_window(method, "/api/crm/deals/abc")
    assert not local_guard.needs_window("GET", "/api/crm")


def test_removed_model_stays_removed(tmp_path, monkeypatch):
    from app import models_catalog
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    models_catalog.mark_removed("muse-spark-open:cloud")
    assert "muse-spark-open:cloud" in models_catalog.removed_models()
    models_catalog.unmark_removed("muse-spark-open:cloud")
    assert "muse-spark-open:cloud" not in models_catalog.removed_models()

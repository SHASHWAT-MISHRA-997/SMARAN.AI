"""Apps inside chat: sandboxed pages, their own saved data, and only the
actions each declares."""
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app, client=("127.0.0.1", 5000))


def test_the_three_apps_are_listed_with_what_they_may_do():
    apps = {a["id"]: a for a in client.get("/api/apps").json()["apps"]}
    assert set(apps) >= {"notes", "tasks", "schedule"}
    assert apps["notes"]["actions"] == []
    assert apps["schedule"]["actions"] == ["create_job", "list_jobs", "run_job", "toggle_job"]


def test_every_page_forbids_itself_the_network():
    for app_id in ("notes", "tasks", "schedule"):
        html = client.get(f"/api/apps/{app_id}/page").json()["html"]
        assert "connect-src 'none'" in html and "default-src 'none'" in html
        assert "fetch(" not in html and "XMLHttpRequest" not in html


def test_state_is_kept_per_card_and_bounded():
    import glob, os
    from app.config import settings
    for leftover in glob.glob(os.path.join(settings.DATA_DIR, "chat_apps", "*", "notes--card_test_*.json")):
        os.remove(leftover)
    assert client.get("/api/apps/notes/state/card_test_1").json() == {"state": None}
    assert client.put("/api/apps/notes/state/card_test_1", json={"state": {"text": "milk, eggs"}}).json()["saved"]
    assert client.get("/api/apps/notes/state/card_test_1").json()["state"] == {"text": "milk, eggs"}
    assert client.get("/api/apps/notes/state/card_test_2").json()["state"] is None
    big = {"text": "x" * (300 * 1024)}
    assert client.put("/api/apps/notes/state/card_test_1", json={"state": big}).status_code == 413
    assert client.get("/api/apps/notes/state/..%2f..%2fetc").status_code in (400, 404)


def test_an_app_cannot_reach_an_action_it_did_not_declare():
    assert client.post("/api/apps/notes/call", json={"action": "list_jobs"}).status_code == 403
    assert client.post("/api/apps/nope/call", json={"action": "x"}).status_code == 404


def test_schedule_works_on_the_real_scheduler():
    made = client.post("/api/apps/schedule/call", json={"action": "create_job", "args": {
        "name": "Chat app test job", "schedule": "every 3 hours", "prompt": "say hello"}})
    assert made.status_code == 200, made.text
    job_id = made.json()["result"]["id"]
    try:
        jobs = client.post("/api/apps/schedule/call", json={"action": "list_jobs"}).json()["result"]["jobs"]
        mine = next(j for j in jobs if j["id"] == job_id)
        assert mine["schedule_expr"] == "every 3 hours" and mine["enabled"]
        assert isinstance(mine["next_run"], (int, float)) and mine["next_run"] > 0   # a real time, not blank
        assert client.post("/api/apps/schedule/call", json={"action": "toggle_job",
                                                            "args": {"id": job_id, "enabled": False}}).status_code == 200
        jobs = client.post("/api/apps/schedule/call", json={"action": "list_jobs"}).json()["result"]["jobs"]
        assert next(j for j in jobs if j["id"] == job_id)["enabled"] is False
        bad = client.post("/api/apps/schedule/call", json={"action": "create_job", "args": {
            "name": "x", "schedule": "whenever", "prompt": "y"}})
        assert bad.status_code == 422
    finally:
        from app.agent.scheduler import AutomationScheduler
        AutomationScheduler.get_instance().store.delete_job(job_id)

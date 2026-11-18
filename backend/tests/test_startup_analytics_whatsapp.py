"""Regression tests for v1.1.81 fixes:
1. Run on startup works in Microsoft Store MSIX + standard Windows installs.
2. Deep Analytics (/api/analytics/dashboard) supports real server-side filtering,
   route_health.json telemetry merge, workspace counts, and mode_breakdown.
3. 2-Way WhatsApp Linked Device Gateway routes, config, persistence, and LocalGuard.
"""

from __future__ import annotations

import json
import os
import time
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import desktop_prefs, local_guard
from app.agent.routes import get_current_user_dep
from app.gateway import saved as gateway_saved
from app.gateway.whatsapp_bot import WhatsAppGateway, _has_trigger_prefix, _strip_mention
from app.main import _signed_in, app, get_current_user


@pytest.fixture
def authed_client():
    class _FakeUser:
        id = 1
        username = "owner"
        email = "owner@local"

    app.dependency_overrides[get_current_user] = lambda: _FakeUser()
    app.dependency_overrides[get_current_user_dep] = lambda: _FakeUser()
    app.dependency_overrides[_signed_in] = lambda: _FakeUser()
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(get_current_user_dep, None)
        app.dependency_overrides.pop(_signed_in, None)


# ── 1. Run on startup (Store MSIX + Standard) ───────────────────────────────


def test_store_run_on_startup_supported_and_toggles(monkeypatch, tmp_path):
    store_state = {"enabled": False}

    monkeypatch.setattr(desktop_prefs, "installed", lambda: True)
    monkeypatch.setattr(desktop_prefs, "_store", lambda: True)
    monkeypatch.setattr(desktop_prefs, "_store_startup_reg_read", lambda: store_state["enabled"])
    monkeypatch.setattr(desktop_prefs, "_winrt_startup_task", lambda action: None)

    def fake_reg_set(on: bool) -> bool:
        store_state["enabled"] = bool(on)
        return True

    monkeypatch.setattr(desktop_prefs, "_store_startup_reg_set", fake_reg_set)
    monkeypatch.setattr(desktop_prefs, "_path", lambda: str(tmp_path / "desktop_prefs.json"))

    st0 = desktop_prefs.status()
    assert st0["supports"]["run_on_startup"] is True
    assert desktop_prefs.startup_registered() is False

    res_on = desktop_prefs.save({"run_on_startup": True})
    assert res_on["errors"] == []
    assert res_on["run_on_startup"] is True
    assert store_state["enabled"] is True
    assert desktop_prefs.status()["run_on_startup"] is True

    res_off = desktop_prefs.save({"run_on_startup": False})
    assert res_off["errors"] == []
    assert res_off["run_on_startup"] is False
    assert store_state["enabled"] is False
    assert desktop_prefs.status()["run_on_startup"] is False


# ── 2. Deep Analytics (/api/analytics/dashboard) ────────────────────────────


def test_analytics_dashboard_reads_route_health_and_filters(authed_client, monkeypatch, tmp_path):
    client = authed_client
    now_ts = time.time()
    now_dt = datetime.fromtimestamp(now_ts)
    today_str = now_dt.strftime("%Y-%m-%d")
    month_str = now_dt.strftime("%Y-%m")
    year_str = now_dt.strftime("%Y")

    # Populate realistic route_health.json + workspace assets in isolated DATA_DIR
    route_health = {
        "groq:llama-3.3-70b-versatile": {
            "ok": 7,
            "fail": 0,
            "latency_ms": 620.0,
            "first_token_ms": 180.0,
            "tokens_per_sec": 145.5,
            "updated": now_ts,
        },
        "gemini:gemini-2.5-flash": {
            "ok": 3,
            "fail": 0,
            "latency_ms": 940.0,
            "first_token_ms": 250.0,
            "tokens_per_sec": 88.2,
            "updated": now_ts - 86400 * 400,  # previous year
        },
    }
    (tmp_path / "route_health.json").write_text(json.dumps(route_health), encoding="utf-8")
    (tmp_path / "crm_store.json").write_text(json.dumps({"deals": [{"id": "d1"}, {"id": "d2"}]}), encoding="utf-8")
    pages_dir = tmp_path / "pages"
    pages_dir.mkdir()
    (pages_dir / "note1.json").write_text("{}", encoding="utf-8")

    from app.config import settings
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))

    # All time: both models included
    r_all = client.get("/api/analytics/dashboard?filter_type=all")
    assert r_all.status_code == 200
    d_all = r_all.json()
    assert d_all["summary"]["total_requests"] >= 10
    assert d_all["summary"]["avg_latency_ms"] is not None
    assert d_all["summary"]["avg_tokens_per_sec"] is not None
    assert d_all["mode_breakdown"]["available"] is True
    assert d_all["summary"]["total_crm_deals"] == 2
    assert d_all["summary"]["total_pages"] == 1
    assert len(d_all["model_breakdown"]) >= 2
    assert len(d_all["hourly_distribution"]) == 24
    assert sum(d_all["hourly_distribution"]) >= 10

    # Month filter: only current month's route_health entry (7 ok) should be counted
    r_month = client.get(f"/api/analytics/dashboard?filter_type=month&filter_value={month_str}")
    assert r_month.status_code == 200
    d_month = r_month.json()
    assert d_month["filter"]["type"] == "month"
    assert d_month["filter"]["value"] == month_str
    assert any(m["model"] == "groq:llama-3.3-70b-versatile" for m in d_month["model_breakdown"])
    assert not any(m["model"] == "gemini:gemini-2.5-flash" for m in d_month["model_breakdown"])

    # Date filter: today matches
    r_date = client.get(f"/api/analytics/dashboard?filter_type=date&filter_value={today_str}")
    assert r_date.status_code == 200
    assert r_date.json()["summary"]["total_requests"] >= 7

    # Year filter: current year matches
    r_year = client.get(f"/api/analytics/dashboard?filter_type=year&filter_value={year_str}")
    assert r_year.status_code == 200
    assert r_year.json()["summary"]["total_requests"] >= 7


# ── 3. WhatsApp 2-Way Linked Device Gateway ─────────────────────────────────


def test_whatsapp_trigger_helpers():
    assert _has_trigger_prefix("@smaran what is the weather?") is True
    assert _has_trigger_prefix("/task summarize downloads") is True
    assert _has_trigger_prefix("/dots") is True
    assert _has_trigger_prefix("hello friend") is False
    assert _strip_mention("@smaran: explain gravity") == "explain gravity"
    assert _strip_mention("/smaran status") == "status"
    assert _strip_mention("@smaran") == "/help"


def test_whatsapp_local_guard_protects_new_routes():
    assert local_guard.needs_window("POST", "/api/agent/gateway/whatsapp/start") is True
    assert local_guard.needs_window("POST", "/api/agent/gateway/whatsapp/unlink") is True
    assert local_guard.needs_window("POST", "/api/agent/gateway/whatsapp/send") is True
    assert local_guard.needs_window("PUT", "/api/agent/gateway/whatsapp/config") is True


def test_whatsapp_saved_tokenless_persistence(monkeypatch, tmp_path):
    monkeypatch.setattr(gateway_saved, "_path", lambda: str(tmp_path / "gateway_saved.json"))
    gateway_saved.save("whatsapp", {"enabled": True, "trigger_mode": "all_unread"})
    loaded = gateway_saved.load()
    assert "whatsapp" in loaded
    assert loaded["whatsapp"]["enabled"] is True
    assert loaded["whatsapp"]["trigger_mode"] == "all_unread"
    gateway_saved.forget("whatsapp")
    assert "whatsapp" not in gateway_saved.load()


def test_whatsapp_gateway_routes_status_config_and_send_guard(authed_client, monkeypatch, tmp_path):
    client = authed_client
    monkeypatch.setenv("SMARAN_WHATSAPP_PROFILE", str(tmp_path / "wa_prof"))
    monkeypatch.setattr(gateway_saved, "_path", lambda: str(tmp_path / "gateway_saved.json"))
    gw = WhatsAppGateway.get_instance()

    # Status includes whatsapp alongside telegram and slack
    res = client.get("/api/agent/gateway/status")
    assert res.status_code == 200
    body = res.json()
    assert "whatsapp" in body and "telegram" in body and "slack" in body
    assert body["whatsapp"]["state"] in ("stopped", "starting", "qr_ready", "connected", "error")

    # Config update changes trigger_mode
    cfg = client.put("/api/agent/gateway/whatsapp/config", json={"trigger_mode": "all_unread"})
    assert cfg.status_code == 200
    assert cfg.json()["trigger_mode"] == "all_unread"
    client.put("/api/agent/gateway/whatsapp/config", json={"trigger_mode": "self_and_mention"})

    # Direct send fails cleanly when not linked yet
    gw.state = "stopped"
    gw._running = False
    send_res = client.post("/api/agent/gateway/whatsapp/send", json={"to": "919876543210", "text": "Hi"})
    assert send_res.status_code == 400
    assert "not linked" in send_res.json()["detail"].lower()

    # Unlink succeeds cleanly
    unlink_res = client.post("/api/agent/gateway/whatsapp/unlink")
    assert unlink_res.status_code == 200
    assert unlink_res.json()["unlinked"] is True


# ── 4. Capabilities, SMARAN Code, Cowork, Sandbox & Security ────────────────


def test_capabilities_control_stop_and_self_test(authed_client, monkeypatch, tmp_path):
    from app import control_prefs
    monkeypatch.setattr(control_prefs, "_path", lambda: str(tmp_path / "control_prefs.json"))
    client = authed_client

    r_prefs = client.get("/api/control/preferences")
    assert r_prefs.status_code == 200
    assert r_prefs.json()["preferences"]["computer_use_enabled"] is True

    r_put = client.put("/api/control/preferences", json={"confirm_changes": False})
    assert r_put.status_code == 200
    assert r_put.json()["preferences"]["confirm_changes"] is False

    r_caps = client.get("/api/control/capabilities")
    assert r_caps.status_code == 200
    assert isinstance(r_caps.json()["checks"], list)

    # Open session, verify active count == 1, then emergency stop
    r_sess = client.post("/api/control/session", json={"reason": "test"})
    assert r_sess.status_code == 200
    assert len(r_sess.json()["active"]) >= 1

    r_stop = client.post("/api/control/stop", json={})
    assert r_stop.status_code == 200
    assert r_stop.json()["stopped"] >= 1
    assert r_stop.json()["active"] == []

    # Second stop when 0 active returns clean "All clear" message
    r_stop2 = client.post("/api/control/stop", json={})
    assert r_stop2.status_code == 200
    assert r_stop2.json()["stopped"] == 0
    assert "all clear" in r_stop2.json()["message"].lower()

    r_test = client.post("/api/control/test", json={})
    assert r_test.status_code == 200
    assert r_test.json()["session_roundtrip_ok"] is True


def test_smaran_code_cowork_and_sandbox_controls(authed_client, monkeypatch, tmp_path):
    from app.config import settings
    from app.agent import sandbox as sandbox_mod

    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(sandbox_mod, "_sandbox", None)
    client = authed_client

    # SMARAN Code Safety & Git
    r_sf = client.put("/api/agent/safety", json={"approval_mode": "manual", "redact_secrets": True, "allowlist": ["pytest"]})
    assert r_sf.status_code == 200
    assert r_sf.json()["preferences"]["approval_mode"] == "manual"
    client.put("/api/agent/safety", json={"approval_mode": "smart"})

    r_git = client.put("/api/agent/git-preferences", json={"branch_prefix": "smaran/", "merge_method": "rebase", "draft_prs": True})
    assert r_git.status_code == 200
    assert r_git.json()["preferences"]["branch_prefix"] == "smaran/"
    assert r_git.json()["preferences"]["merge_method"] == "rebase"
    assert r_git.json()["preferences"]["draft_prs"] is True

    # Cowork Settings (use default non-AppData folder)
    from app import cowork_prefs
    work_dir = cowork_prefs.defaults()["cowork_files_path"]
    r_cw = client.put("/api/cowork/settings", json={
        "dispatch_enabled": False,
        "cowork_files_path": work_dir,
        "trusted_folders": [work_dir],
        "preferred_browser": "edge",
    })
    assert r_cw.status_code == 200
    assert r_cw.json()["dispatch_enabled"] is False
    assert r_cw.json()["preferred_browser"] == "edge"

    # Sandbox & Security Config + Snapshot + Restore
    assert local_guard.needs_window("PUT", "/api/agent/sandbox/config") is True
    r_sb_cfg = client.put("/api/agent/sandbox/config", json={"mode": "strict", "timeout_seconds": 60})
    assert r_sb_cfg.status_code == 200
    assert r_sb_cfg.json()["mode"] == "strict"
    assert r_sb_cfg.json()["timeout_seconds"] == 60

    proj_dir = tmp_path / "proj"
    proj_dir.mkdir()
    sample = proj_dir / "hello.txt"
    sample.write_text("v1", encoding="utf-8")

    r_snap = client.post("/api/agent/sandbox/snapshots", json={"root": str(proj_dir), "description": "before change"})
    assert r_snap.status_code == 200
    snap_id = r_snap.json()["id"]

    sample.write_text("v2", encoding="utf-8")
    r_rest = client.post("/api/agent/sandbox/restore", json={"snapshot_id": snap_id, "root": str(proj_dir)})
    assert r_rest.status_code == 200
    assert r_rest.json()["success"] is True
    assert sample.read_text(encoding="utf-8") == "v1"


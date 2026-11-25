from app import site_builder, live_browser


def test_gemini_prefers_flash_and_expands_candidates_per_provider():
    assert site_builder.CANDIDATES_PER_PROVIDER >= 5
    ranked = site_builder.rank_models(
        "gemini",
        ["gemini-3.1-pro-preview", "gemini-4-neon", "gemini-2.5-flash", "gemini-3-flash-preview"],
    )
    spread = site_builder._spread("gemini", ranked)
    assert spread[0].endswith("flash") or "flash" in spread[0]


def test_live_browser_drops_zero_quota_models_and_succeeds(monkeypatch):
    calls = []

    class _FakeBrowser:
        def start(self): pass
        def close(self): pass
        def screenshot(self): return ""
        def snapshot(self):
            return {"url": "https://example.com", "title": "Example", "text": "hello", "elements": []}

    g_bad = site_builder.Generator("gemini", "gemini-4-neon", "k1")
    g_good = site_builder.Generator("gemini", "gemini-2.5-flash", "k1")
    monkeypatch.setattr(site_builder, "candidates", lambda: ([g_bad, g_good], []))

    def fake_ask(generator, system, user):
        calls.append(generator.model)
        if generator.model == "gemini-4-neon":
            return "", "gemini-4-neon is over a usage limit. limit: 0"
        return '{"action": "done", "answer": "Example title is Example."}', ""

    monkeypatch.setattr(site_builder, "ask", fake_ask)
    events = []
    live_browser.run_task(
        "Check example.com",
        emit=events.append,
        stopped=lambda: False,
        browser=_FakeBrowser(),
    )
    assert any(e.get("type") == "done" for e in events)
    assert calls[0] == "gemini-4-neon"
    assert "gemini-2.5-flash" in calls

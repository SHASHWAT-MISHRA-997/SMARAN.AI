"""Templates of your own for meeting notes, saved Ask AI recipes, and sending
a page to Telegram or Slack."""
import asyncio
import types

import pytest
from fastapi import HTTPException

from app import local_guard, meetings, pages
from app.config import settings

USER = types.SimpleNamespace(id=5)


@pytest.fixture(autouse=True)
def own_data(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))


def test_own_meeting_template_is_listed_used_and_removed(monkeypatch):
    made = meetings.add_template(meetings.NewTemplate(name="Board meeting", sections="Numbers\n## Risks\n\nVotes"), USER)
    assert made["sections"] == "## Numbers\n## Risks\n## Votes"
    listed = meetings.list_templates(USER)["templates"]
    assert listed[-1] == {"id": made["id"], "name": "Board meeting", "own": True, "sections": made["sections"]}
    assert listed[0]["id"] == "general"                         # the built-in ones are still there

    page = pages.create_page(pages.NewPage(title="Q3 board", content="- revenue up"), USER)
    asked = []

    async def model(messages, task="", wait=0, tries=0):
        asked.append(messages[1]["content"])
        return "## Numbers\n- revenue up"
    monkeypatch.setattr("app.agent.loop._ask_best_cloud", model)
    asyncio.run(meetings.enhance(page["id"], meetings.Enhance(template=made["id"]), USER))
    assert "Template: Board meeting" in asked[0] and "## Risks" in asked[0]

    meetings.remove_template(made["id"], USER)
    with pytest.raises(HTTPException) as err:
        asyncio.run(meetings.enhance(page["id"], meetings.Enhance(template=made["id"]), USER))
    assert err.value.status_code == 400


def test_recipes_are_saved_replaced_by_name_and_removed():
    first = pages.add_recipe(pages.Recipe(name="Five bullets", instruction="Summarise in 5 bullets"), USER)
    pages.add_recipe(pages.Recipe(name="five BULLETS", instruction="Summarise in five short bullets"), USER)
    recipes = pages.list_recipes(USER)["recipes"]
    assert [r["instruction"] for r in recipes] == ["Summarise in five short bullets"]   # same name: replaced
    with pytest.raises(HTTPException):
        pages.remove_recipe(first["id"], USER)                  # the replaced one is gone
    pages.remove_recipe(recipes[0]["id"], USER)
    assert pages.list_recipes(USER)["recipes"] == []


def test_there_is_a_limit_on_saved_items(monkeypatch):
    monkeypatch.setattr(pages, "MAX_SAVED", 2)
    for n in range(2):
        pages.add_recipe(pages.Recipe(name="r%d" % n, instruction="x"), USER)
    with pytest.raises(HTTPException) as err:
        pages.add_recipe(pages.Recipe(name="r3", instruction="x"), USER)
    assert err.value.status_code == 400


def test_a_page_goes_to_the_paired_chat(monkeypatch):
    sent = []

    async def send_to_owner(platform, text):
        sent.append((platform, text))
        return platform == "slack"
    monkeypatch.setattr("app.gateway.send_to_owner", send_to_owner)
    page = pages.create_page(pages.NewPage(title="Launch notes", content="## Decisions\n- launch on **15 Dec**"), USER)
    assert asyncio.run(pages.send_page(page["id"], pages.Send(to="slack"), USER))["sent"] == "slack"
    assert sent[0][1].startswith("Launch notes\n\n") and "launch on 15 Dec" in sent[0][1]
    with pytest.raises(HTTPException) as err:                    # Telegram not paired
        asyncio.run(pages.send_page(page["id"], pages.Send(to="telegram"), USER))
    assert err.value.status_code == 409 and "Gateway & Bots" in err.value.detail


def test_sending_a_page_needs_the_signed_in_window():
    assert local_guard.needs_window("POST", "/api/pages/abc123/send")

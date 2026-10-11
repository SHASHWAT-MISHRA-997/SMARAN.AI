"""edit_file can replace every occurrence when asked (replace_all)."""
from app.agent import tools


class Workspace:
    def __init__(self, text):
        self.text = text

    def read(self, path):
        return {"text": self.text}


def test_replace_all(monkeypatch):
    ws = Workspace("expect(1)\nexpect(2)\n")
    written = {}
    monkeypatch.setattr(tools, "write_file", lambda w, p, c: written.setdefault(p, c) and "ok")
    assert "set replace_all" in tools.execute("edit_file", {"path": "a.js", "find": "expect", "replace": "assert"}, ws)
    tools.execute("edit_file", {"path": "a.js", "find": "expect", "replace": "assert", "replace_all": "true"}, ws)
    assert written["a.js"] == "assert(1)\nassert(2)\n"

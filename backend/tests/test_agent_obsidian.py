"""The coding agent reads the person's Obsidian notes."""
from app.agent import obsidian, tools


def test_search_and_read_a_vault(tmp_path, monkeypatch):
    vault = tmp_path / "Brain"
    (vault / "Projects").mkdir(parents=True)
    (vault / ".obsidian").mkdir()
    (vault / ".obsidian" / "secret.md").write_text("payment gateway", encoding="utf-8")
    (vault / "Projects" / "Shop API.md").write_text(
        "# Shop API\nUse FastAPI. Payment gateway: Razorpay. Port 8080.", encoding="utf-8")
    monkeypatch.setenv("SMARAN_OBSIDIAN_VAULT", str(vault))
    monkeypatch.setenv("APPDATA", str(tmp_path / "none"))
    found = tools.execute("obsidian_search", {"query": "payment gateway"}, None)
    assert "Brain/Projects/Shop API.md" in found and "Razorpay" in found
    assert "secret" not in found                      # .obsidian is skipped
    assert "Port 8080" in tools.execute("obsidian_read", {"note": "Shop API"}, None)
    assert "no note" in obsidian.read("../../etc/passwd").lower()


def test_no_vault_says_so(tmp_path, monkeypatch):
    monkeypatch.delenv("SMARAN_OBSIDIAN_VAULT", raising=False)
    monkeypatch.setenv("APPDATA", str(tmp_path))
    monkeypatch.setattr(obsidian.Path, "home", staticmethod(lambda: tmp_path))
    assert "No Obsidian vault" in obsidian.search("anything here")

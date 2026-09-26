"""A temporary chat is not listed, not remembered, and does not outlive the app."""
import asyncio

from app import temporary_chats


def fresh(tmp_path, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(temporary_chats, "_ids", set())
    monkeypatch.setattr(temporary_chats, "_loaded", False)


def test_the_list_survives_a_restart_and_holds_ids_only(tmp_path, monkeypatch):
    fresh(tmp_path, monkeypatch)
    temporary_chats.mark("abc123")
    monkeypatch.setattr(temporary_chats, "_ids", set())
    monkeypatch.setattr(temporary_chats, "_loaded", False)
    assert temporary_chats.is_temporary("abc123")
    assert (tmp_path / "temporary_chats.json").read_text() == '["abc123"]'
    temporary_chats.forget("abc123")
    assert not temporary_chats.is_temporary("abc123")


def test_nothing_from_a_temporary_chat_reaches_memory(tmp_path, monkeypatch):
    fresh(tmp_path, monkeypatch)
    import app.main as main
    temporary_chats.mark("temp1")

    def boom(*a, **k):
        raise AssertionError("memory was opened for a temporary chat")
    monkeypatch.setattr(main, "SessionLocal", boom)
    asyncio.run(main._extract_and_save_memory(1, "temp1", "my name is Asha and I prefer tea", "Noted."))


def test_hidden_from_history_and_swept(tmp_path, monkeypatch):
    fresh(tmp_path, monkeypatch)
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.database import Base
    from app.models import ChatMessage, ChatSession, User

    engine = create_engine("sqlite:///" + str(tmp_path / "t.db"))
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    db.add(User(id=1, username="u", role="user", is_approved=True))
    db.add_all([ChatSession(id="keep", user_id=1, title="kept"), ChatSession(id="temp", user_id=1, title="temp")])
    db.add_all([ChatMessage(session_id="keep", role="user", content="hi"),
                ChatMessage(session_id="temp", role="user", content="secret")])
    db.commit()
    temporary_chats.mark("temp")

    import app.main as main
    listed = [row.id for row in main.list_sessions(section=None, db=db, current_user=db.get(User, 1))]
    assert listed == ["keep"]

    assert temporary_chats.sweep(db) == 1
    assert db.query(ChatSession).count() == 1 and db.query(ChatMessage).count() == 1
    assert temporary_chats.ids() == set()

"""Once someone has signed in on this computer, requests without the cookie
belong to them too - the history no longer splits across two accounts."""
from datetime import datetime, timedelta

from app.database import SessionLocal
from app.main import _local_owner
from app.models import User


def test_signed_in_person_is_the_owner_and_device_account_otherwise():
    db = SessionLocal()
    try:
        before = _local_owner(db)
        assert before.username.startswith("device_") or before.session_expires > datetime.now()
        person = User(username="owner_test_x", role="user", is_approved=True,
                      session_token="tok-owner-test", session_expires=datetime.now() + timedelta(days=400))
        db.add(person)
        db.commit()
        assert _local_owner(db).id == person.id
        person.session_expires = datetime.now() - timedelta(days=1)       # signed out / expired
        db.commit()
        assert _local_owner(db).id != person.id
    finally:
        db.query(User).filter(User.username == "owner_test_x").delete()
        db.commit()
        db.close()

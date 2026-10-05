"""The paired computer proves who it is without sending its token."""
import hashlib
import hmac

import pytest
from fastapi import HTTPException

from app import companion, lan_guard
from app.database import SessionLocal
from app.models import PairedDevice


def _device(db, token="tok_secret_123"):
    d = PairedDevice(id="dev_prove_test", user_id=1, name="Phone", kind="phone", token=token)
    db.merge(d)
    db.commit()
    return d


def test_proof_is_an_hmac_of_the_challenge_and_never_the_token():
    db = SessionLocal()
    try:
        _device(db)
        out = companion.prove_identity(companion.ProveRequest(device_id="dev_prove_test", nonce="a1" * 16), db)
        expected = hmac.new(b"tok_secret_123", ("smaran-prove:" + "a1" * 16).encode(), hashlib.sha256).hexdigest()
        assert out == {"app": "SMARAN.AI", "proof": expected}
        assert "tok_secret_123" not in str(out)
    finally:
        db.query(PairedDevice).filter(PairedDevice.id == "dev_prove_test").delete()
        db.commit()
        db.close()


def test_unknown_phone_and_bad_challenge_are_refused():
    db = SessionLocal()
    try:
        with pytest.raises(HTTPException) as err:
            companion.prove_identity(companion.ProveRequest(device_id="nobody", nonce="b2" * 16), db)
        assert err.value.status_code == 404
        with pytest.raises(HTTPException):
            companion.prove_identity(companion.ProveRequest(device_id="x", nonce="short"), db)
    finally:
        db.close()


def test_prove_is_reachable_from_the_network_without_a_token():
    assert lan_guard.is_public("/api/companion/prove")


def test_whoami_says_whether_this_computer_still_knows_the_phone():
    from fastapi.testclient import TestClient
    from app.main import app
    db = SessionLocal()
    try:
        _device(db, token="tok_whoami_1")
        client = TestClient(app, client=("192.168.1.50", 1234))
        ok = client.get("/api/companion/whoami", headers={"X-Companion-Token": "tok_whoami_1"})
        assert ok.status_code == 200 and ok.json()["paired"] is True
        gone = client.get("/api/companion/whoami", headers={"X-Companion-Token": "not-a-pairing"})
        assert gone.status_code == 401
    finally:
        db.query(PairedDevice).filter(PairedDevice.id == "dev_prove_test").delete()
        db.commit()
        db.close()

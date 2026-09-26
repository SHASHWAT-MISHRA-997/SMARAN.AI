"""A device on the local network cannot create an account (and so a session)."""
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app import main


def test_provider_login_refuses_a_new_account_from_the_network():
    request = SimpleNamespace(client=SimpleNamespace(host="192.168.1.50"))
    db = SimpleNamespace(query=lambda m: SimpleNamespace(filter=lambda c: SimpleNamespace(first=lambda: None)))
    with pytest.raises(HTTPException) as err:
        main._finish_provider_login({"email": "x@example.com"}, None, request, db)
    assert err.value.status_code == 403


def test_register_refuses_the_network():
    from fastapi.testclient import TestClient
    client = TestClient(main.app, client=("192.168.1.50", 5000), base_url="http://192.168.1.5")
    r = client.post("/api/auth/register", json={"email": "n@example.com", "password": "Str0ng!Passw0rd-xyz",
                    "security_questions": [{"question": "a1?", "answer": "answer1"}, {"question": "b2?", "answer": "answer2"},
                                           {"question": "c3?", "answer": "answer3"}]})
    assert r.status_code == 403

"""Probing local model servers must not cost seconds when they are off.

On Windows a refused connection to 127.0.0.1 takes about 2 s, and a Docker
service name takes seconds to fail DNS; the model chip and Settings waited
7-19 s on servers that were not running.
"""

import socket
import time

from app import local_engine


def test_closed_local_port_is_answered_fast():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]   # free now that nothing listens on it
    started = time.monotonic()
    assert local_engine.reachable("http://127.0.0.1:%d" % port) is False
    assert time.monotonic() - started < 0.5


def test_open_local_port_is_reachable():
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        server.listen(1)
        assert local_engine.reachable("http://127.0.0.1:%d/v1" % server.getsockname()[1]) is True


def test_docker_names_are_skipped_outside_docker(monkeypatch):
    monkeypatch.setattr(local_engine, "in_docker", lambda: False)
    for url in ("http://vllm:8001/v1", "http://ollama:11434", "http://host.docker.internal:11434"):
        assert local_engine.reachable(url) is False
    assert local_engine.reachable("https://api.groq.com/openai/v1") is True


def test_docker_names_are_tried_inside_docker(monkeypatch):
    monkeypatch.setattr(local_engine, "in_docker", lambda: True)
    assert local_engine.reachable("http://ollama:11434") is True
    assert "http://ollama:11434" in local_engine.ollama_bases()


def test_ollama_bases_outside_docker_are_local_only(monkeypatch):
    monkeypatch.setattr(local_engine, "in_docker", lambda: False)
    assert all("docker" not in b and "//ollama" not in b for b in local_engine.ollama_bases())

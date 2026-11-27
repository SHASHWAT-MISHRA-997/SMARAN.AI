"""Tests for OriginGuard host and origin allowlists including Tailscale CGNAT/MagicDNS."""

from app.origin_guard import host_allowed, origin_allowed


def test_tailscale_and_local_hosts_allowed():
    assert host_allowed("localhost:3003") is True
    assert host_allowed("192.168.1.5:3003") is True
    assert host_allowed("100.64.0.1:3003") is True
    assert host_allowed("100.100.50.10:3003") is True
    assert host_allowed("100.127.255.254") is True
    assert host_allowed("smaran-kvm4.tail1234.ts.net") is True
    assert host_allowed("smaran-kvm4.tail1234.ts.net:443") is True


def test_public_and_spoofed_hosts_rejected():
    assert host_allowed("100.63.255.255:3003") is False
    assert host_allowed("100.128.0.1:3003") is False
    assert host_allowed("8.8.8.8") is False
    assert host_allowed("evil.com") is False
    assert host_allowed("smaran.ts.net.evil.com") is False


def test_tailscale_origins_allowed_and_bad_origins_rejected():
    assert origin_allowed("http://100.100.50.10:3003", "100.100.50.10") is True
    assert origin_allowed("https://smaran-kvm4.tail1234.ts.net", "127.0.0.1") is True
    assert origin_allowed("http://100.64.0.1:3003", "127.0.0.1") is True
    assert origin_allowed("http://192.168.1.5:3003", "192.168.1.20") is True
    assert origin_allowed("http://localhost:5173", "127.0.0.1") is True

    assert origin_allowed("null", "127.0.0.1") is False
    assert origin_allowed("https://evil.com", "127.0.0.1") is False
    assert origin_allowed("https://smaran.ts.net.evil.com", "100.100.50.10") is False
    assert origin_allowed("http://100.63.255.255:3003", "100.63.255.255") is False
    assert origin_allowed("http://100.128.0.1:3003", "100.128.0.1") is False

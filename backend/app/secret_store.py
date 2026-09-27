"""Secrets kept on disk, encrypted for this Windows account.

On Windows a secret is sealed with DPAPI (CryptProtectData, per user): the
file can be read only by the same Windows account on the same computer - a
copy of it on another machine, or under another account, is useless. On
Linux and macOS it is stored as it is in a file only the owner may read
(0600), which is how the provider keys are kept.
"""
from __future__ import annotations

import base64
import sys

_PREFIX = "dpapi:"


def _blob(data: bytes):
    import ctypes
    from ctypes import wintypes

    class DATA_BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    buffer = ctypes.create_string_buffer(data, len(data))
    return DATA_BLOB(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_char))), buffer, DATA_BLOB


def _dpapi(data: bytes, seal: bool) -> bytes:
    import ctypes
    source, _keep, DATA_BLOB = _blob(data)
    out = DATA_BLOB()
    crypt32, kernel32 = ctypes.windll.crypt32, ctypes.windll.kernel32
    call = crypt32.CryptProtectData if seal else crypt32.CryptUnprotectData
    if seal:
        ok = call(ctypes.byref(source), "SMARAN.AI", None, None, None, 0x1, ctypes.byref(out))
    else:
        ok = call(ctypes.byref(source), None, None, None, None, 0x1, ctypes.byref(out))
    if not ok:
        raise OSError("Windows could not %s the secret." % ("seal" if seal else "open"))
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        kernel32.LocalFree(out.pbData)


def seal(secret: str) -> str:
    if not secret:
        return ""
    if sys.platform == "win32":
        return _PREFIX + base64.b64encode(_dpapi(secret.encode("utf-8"), True)).decode("ascii")
    return secret


def open_secret(stored: str) -> str:
    if not stored:
        return ""
    if stored.startswith(_PREFIX):
        return _dpapi(base64.b64decode(stored[len(_PREFIX):]), False).decode("utf-8")
    return stored

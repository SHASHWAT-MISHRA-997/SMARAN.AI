"""Obsidian vaults as knowledge for the coding agent.

Obsidian keeps every vault it knows in `%APPDATA%/obsidian/obsidian.json`
(`~/.config/obsidian` on Linux, `~/Library/Application Support/obsidian` on a
Mac). A vault is a folder of Markdown notes, so reading one needs nothing but
the files. SMARAN_OBSIDIAN_VAULT names a vault by hand when Obsidian is not
installed here. Notes are only read, and only .md files inside a vault.
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import List

MAX_HITS = 8
MAX_NOTE_CHARS = 12000


def _config_files() -> List[Path]:
    home = Path.home()
    out = []
    if os.getenv("APPDATA"):
        out.append(Path(os.environ["APPDATA"]) / "obsidian" / "obsidian.json")
    out.append(home / ".config" / "obsidian" / "obsidian.json")
    if sys.platform == "darwin":
        out.append(home / "Library" / "Application Support" / "obsidian" / "obsidian.json")
    return out


def vaults() -> List[Path]:
    """Every vault folder that exists: the hand-named one first, then the open one."""
    found: List[Path] = []
    named = os.getenv("SMARAN_OBSIDIAN_VAULT", "").strip()
    if named and Path(named).is_dir():
        found.append(Path(named))
    for cfg in _config_files():
        try:
            data = json.loads(cfg.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        entries = sorted((data.get("vaults") or {}).values(), key=lambda v: not v.get("open"))
        for entry in entries:
            path = Path(str(entry.get("path") or ""))
            if path.is_dir() and path not in found:
                found.append(path)
    return found


def _notes(vault: Path):
    for path in vault.rglob("*.md"):
        if any(part.startswith(".") for part in path.relative_to(vault).parts):
            continue  # .obsidian, .trash
        yield path


def search(query: str) -> str:
    words = [w for w in re.findall(r"\w+", query.lower()) if len(w) > 2]
    if not words:
        return "Give a few words to search the notes for."
    places = vaults()
    if not places:
        return ("No Obsidian vault was found on this computer. Open one in Obsidian, or set "
                "SMARAN_OBSIDIAN_VAULT to the vault folder.")
    hits = []
    for vault in places:
        for note in _notes(vault):
            try:
                text = note.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            low = (note.stem + "\n" + text).lower()
            score = sum(low.count(w) for w in words) + 5 * sum(w in note.stem.lower() for w in words)
            if score:
                at = min((low.find(w) for w in words if w in low), default=0)
                snippet = " ".join(text[max(0, at - 120): at + 240].split())
                hits.append((score, "%s/%s" % (vault.name, note.relative_to(vault).as_posix()), snippet))
    if not hits:
        return "No note in %s mentions %s." % (", ".join(v.name for v in places), query)
    hits.sort(key=lambda h: -h[0])
    return "\n\n".join("[%s]\n%s" % (name, snip) for _, name, snip in hits[:MAX_HITS])


def read(note: str) -> str:
    """A note by "Vault/path/Note.md", "path/Note" or its title."""
    wanted = note.strip().replace("\\", "/")
    for vault in vaults():
        rel = wanted[len(vault.name) + 1:] if wanted.startswith(vault.name + "/") else wanted
        candidates = [vault / rel, vault / (rel + ".md")]
        candidates += [n for n in _notes(vault) if n.stem.lower() == Path(rel).stem.lower()]
        for path in candidates:
            try:
                real = path.resolve()
                if real.is_file() and real.suffix == ".md" and vault.resolve() in real.parents:
                    text = real.read_text(encoding="utf-8", errors="ignore")
                    return text[:MAX_NOTE_CHARS] + ("\n... (cut)" if len(text) > MAX_NOTE_CHARS else "")
            except OSError:
                continue
    return "There is no note called %s in your Obsidian vaults." % note

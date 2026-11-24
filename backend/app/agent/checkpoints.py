"""Undo for one agent run: every file it wrote or edited, put back.

Before the agent's first write to a file in a run, the original is copied
aside - or, if the file did not exist, that fact is recorded. Undo restores
each original and deletes each file the run created. Exact and cheap: only
touched files are copied, unlike a snapshot of the whole folder, which was
slow on a real project and could not remove files the agent had added.

Commands the agent runs can change anything, so they are not covered; the
page says so next to the Undo button.
"""
from __future__ import annotations

import contextvars
import json
import os
import re
import shutil
import threading
import time
from typing import Dict, List, Optional

from app.config import settings

KEEP_RUNS = 50
_RUN_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
_lock = threading.Lock()
#: Bound by loop.run so write_file / create_folder / scaffold_project / subagents
#: automatically snapshot originals for 1-click Undo.
ACTIVE_RUN_ID: "contextvars.ContextVar[str]" = contextvars.ContextVar("smaran_active_run_id", default="")


def _base() -> str:
    return os.path.join(settings.DATA_DIR, "agent-checkpoints")


def _dir(run_id: str) -> str:
    if not _RUN_ID.match(run_id or ""):
        raise ValueError("Unknown run.")
    return os.path.join(_base(), run_id)


def _manifest_path(run_id: str) -> str:
    return os.path.join(_dir(run_id), "manifest.json")


def _load(run_id: str) -> Optional[Dict]:
    try:
        with open(_manifest_path(run_id), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def _write(run_id: str, manifest: Dict) -> None:
    tmp = _manifest_path(run_id) + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)
    os.replace(tmp, _manifest_path(run_id))


def _prune() -> None:
    try:
        runs = sorted((e for e in os.scandir(_base()) if e.is_dir()), key=lambda e: e.stat().st_mtime)
    except OSError:
        return
    for entry in runs[:-KEEP_RUNS]:
        shutil.rmtree(entry.path, ignore_errors=True)


def remember(run_id: str, root: str, absolute: str, is_folder: bool = False) -> None:
    """Keep the original of a file about to be written, once per run.
    `is_folder`: a folder about to be created - Undo removes it again if empty."""
    root = os.path.abspath(root)
    absolute = os.path.abspath(absolute)
    rel = os.path.relpath(absolute, root)
    if rel.startswith(".."):
        return
    with _lock:
        folder = _dir(run_id)
        fresh = not os.path.isdir(folder)
        os.makedirs(folder, exist_ok=True)
        manifest = _load(run_id) or {"root": root, "created": time.time(), "files": {}, "undone": False}
        if rel in manifest["files"]:
            return
        if is_folder:
            manifest["files"][rel] = {"existed": os.path.isdir(absolute), "folder": True}
            _write(run_id, manifest)
            if fresh:
                _prune()
            return
        entry = {"existed": os.path.isfile(absolute)}
        if entry["existed"]:
            backup = "%04d.bak" % (len(manifest["files"]) + 1)
            shutil.copy2(absolute, os.path.join(folder, backup))
            entry["backup"] = backup
        manifest["files"][rel] = entry
        _write(run_id, manifest)
        if fresh:
            _prune()


def changes(run_id: str) -> Dict:
    manifest = _load(run_id)
    if not manifest:
        return {"run_id": run_id, "files": [], "undone": False, "exists": False}
    files = [{"path": rel.replace("\\", "/"), "created": not entry["existed"]}
             for rel, entry in manifest["files"].items()]
    return {"run_id": run_id, "root": manifest["root"], "files": files,
            "undone": manifest.get("undone", False), "exists": True}


def undo(run_id: str) -> Dict:
    """Put every file the run touched back as it was."""
    with _lock:
        manifest = _load(run_id)
        if not manifest:
            raise ValueError("Nothing was changed in that run, so there is nothing to undo.")
        if manifest.get("undone"):
            raise ValueError("That run has already been undone.")
        root = os.path.abspath(manifest["root"])
        restored, removed, already, kept, errors = [], [], [], [], []
        # Undoing an old run puts back what was there before it - over anything
        # changed in those files since. The version being replaced is kept in
        # this run's folder first, so an Undo can never lose work.
        keep_dir = os.path.join(_dir(run_id), "replaced-by-undo")

        def keep(rel: str, target: str) -> None:
            copy = os.path.join(keep_dir, rel)
            os.makedirs(os.path.dirname(copy), exist_ok=True)
            shutil.copy2(target, copy)
            kept.append(rel)

        # Files first; then folders the run created, deepest first, removed
        # only when empty - so nothing that was not made by the run goes.
        ordered = sorted(manifest["files"].items(),
                         key=lambda item: (bool(item[1].get("folder")), -item[0].count(os.sep)))
        for rel, entry in ordered:
            target = os.path.abspath(os.path.join(root, rel))
            if entry.get("folder"):
                if not entry["existed"] and os.path.isdir(target):
                    try:
                        os.rmdir(target)
                        removed.append(rel)
                    except OSError:
                        already.append(rel)   # something else is in it now: kept
                else:
                    already.append(rel)
                continue
            if os.path.commonpath([root, target]) != root:
                errors.append("%s: outside the folder" % rel)
                continue
            try:
                if entry["existed"]:
                    original = os.path.join(_dir(run_id), entry["backup"])
                    if os.path.isfile(target) and _same(target, original):
                        already.append(rel)
                        continue
                    if os.path.isfile(target):
                        keep(rel, target)
                    os.makedirs(os.path.dirname(target), exist_ok=True)
                    shutil.copy2(original, target)
                    restored.append(rel)
                elif os.path.isfile(target):
                    keep(rel, target)
                    os.remove(target)
                    removed.append(rel)
                else:
                    already.append(rel)
            except OSError as exc:
                errors.append("%s: %s" % (rel, exc))
        manifest["undone"] = not errors
        _write(run_id, manifest)
    return {"restored": restored, "removed": removed, "already": already, "errors": errors,
            "kept": kept, "kept_in": keep_dir if kept else ""}


def _same(a: str, b: str) -> bool:
    try:
        if os.path.getsize(a) != os.path.getsize(b):
            return False
        with open(a, "rb") as fa, open(b, "rb") as fb:
            return fa.read() == fb.read()
    except OSError:
        return False


def list_runs(limit: int = 20) -> List[Dict]:
    try:
        entries = sorted((e for e in os.scandir(_base()) if e.is_dir()),
                         key=lambda e: e.stat().st_mtime, reverse=True)[:limit]
    except OSError:
        return []
    out = []
    for entry in entries:
        info = changes(entry.name)
        if info["exists"]:
            out.append({"run_id": entry.name, "root": info["root"], "files": len(info["files"]),
                        "undone": info["undone"], "modified": entry.stat().st_mtime})
    return out

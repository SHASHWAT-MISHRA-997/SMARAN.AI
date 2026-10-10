"""Undo of a SMARAN Code run puts files back - and never loses what was in
them since: whatever it overwrites or deletes is kept in the run's folder."""
import os

import pytest

from app.agent import checkpoints


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(checkpoints.settings, "DATA_DIR", str(tmp_path / "data"))


def _run(tmp_path, run_id="Abcdefgh12345678"):
    root = tmp_path / "proj"
    root.mkdir(exist_ok=True)
    return run_id, root


def test_later_edits_are_kept_not_lost(tmp_path):
    run_id, root = _run(tmp_path)
    f = root / "a.txt"
    f.write_text("original")
    checkpoints.remember(run_id, str(root), str(f))
    f.write_text("written by the run")
    f.write_text("the person's own edit, made later")       # after the run
    out = checkpoints.undo(run_id)
    assert f.read_text() == "original" and out["restored"] == ["a.txt"]
    kept = os.path.join(out["kept_in"], "a.txt")
    assert open(kept).read() == "the person's own edit, made later"


def test_created_file_removed_but_its_content_kept(tmp_path):
    run_id, root = _run(tmp_path)
    f = root / "new.txt"
    checkpoints.remember(run_id, str(root), str(f))
    f.write_text("made by the run")
    out = checkpoints.undo(run_id)
    assert not f.exists() and out["removed"] == ["new.txt"]
    assert open(os.path.join(out["kept_in"], "new.txt")).read() == "made by the run"


def test_nothing_to_do_says_so(tmp_path):
    run_id, root = _run(tmp_path)
    a, b = root / "a.txt", root / "gone.txt"
    a.write_text("same")
    checkpoints.remember(run_id, str(root), str(a))
    checkpoints.remember(run_id, str(root), str(b))       # created by the run, already deleted
    out = checkpoints.undo(run_id)
    assert sorted(out["already"]) == ["a.txt", "gone.txt"]
    assert out["restored"] == out["removed"] == out["kept"] == [] and out["kept_in"] == ""
    with pytest.raises(ValueError, match="already been undone"):
        checkpoints.undo(run_id)

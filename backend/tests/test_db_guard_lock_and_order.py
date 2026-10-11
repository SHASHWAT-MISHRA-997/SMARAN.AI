"""One SMARAN per data folder, and restores from the newest good snapshot by
time (2026-10-11: two backends on one folder left sqlite.db malformed)."""
import os
import sqlite3
import subprocess
import sys
import time

from app import db_guard


def _db(path, rows):
    con = sqlite3.connect(path)
    con.execute("create table t (x)")
    con.executemany("insert into t values (?)", [(i,) for i in range(rows)])
    con.commit()
    con.close()


def test_a_second_process_cannot_take_the_folder(tmp_path):
    url = "sqlite:///" + str(tmp_path / "sqlite.db").replace("\\", "/")
    assert db_guard.hold_data_folder(url) is True
    assert db_guard.hold_data_folder(url) is True             # the same process again: fine
    code = ("import sys; sys.path.insert(0, %r); from app import db_guard; "
            "print(db_guard.hold_data_folder(%r))") % (os.getcwd(), url)
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=60)
    assert out.stdout.strip() == "False", out.stderr


def test_the_newest_snapshot_by_time_wins_and_hand_made_copies_wait(tmp_path):
    database = str(tmp_path / "sqlite.db")
    backups = tmp_path / "backups"
    backups.mkdir()
    old_manual = backups / "sqlite-before-merge-90-011415.db"
    older = backups / "sqlite-20261011-174524.db"
    newest = backups / "sqlite-20261011-192030.db"
    for i, f in enumerate((older, newest, old_manual)):
        _db(str(f), 3)
    now = time.time()
    os.utime(older, (now - 7200, now - 7200))
    os.utime(newest, (now - 60, now - 60))
    os.utime(old_manual, (now - 86400 * 5, now - 86400 * 5))
    assert os.path.basename(db_guard.newest_good_snapshot(database)) == "sqlite-20261011-192030.db"


def test_pruning_keeps_hand_made_copies_and_the_newest_snapshots(tmp_path):
    folder = tmp_path
    manual = folder / "sqlite-before-account-merge-20261006-005650.db"
    manual.write_bytes(b"x")
    now = time.time()
    for i in range(db_guard.KEEP + 3):
        f = folder / ("sqlite-202610%02d-120000.db" % (i + 1))
        f.write_bytes(b"x")
        os.utime(f, (now - (100 - i) * 60, now - (100 - i) * 60))
    db_guard._prune(str(folder))
    left = sorted(os.listdir(folder))
    assert manual.name in left
    assert len([n for n in left if db_guard._is_auto_snapshot(n)]) == db_guard.KEEP
    assert "sqlite-20261001-120000.db" not in left            # the oldest went

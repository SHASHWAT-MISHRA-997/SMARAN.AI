import sqlite3
from pathlib import Path
import pytest
from app.account_storage import purge_account_files


def test_cleanup_is_account_scoped_and_preserves_exports(tmp_path):
    root = tmp_path / 'data'
    for owner in (1, 2):
        for name in ('pages', 'image-references'):
            folder = root / name / str(owner)
            folder.mkdir(parents=True)
            (folder / 'private.txt').write_text('private')
    with sqlite3.connect(root / 'design_projects.sqlite3') as db:
        db.execute('CREATE TABLE projects (owner INTEGER, content TEXT)')
        db.executemany('INSERT INTO projects VALUES (?,?)', [(1, 'one'), (2, 'two')])
    uploads = root / 'uploads'
    uploads.mkdir()
    own = uploads / 'one.docx'; own.write_text('one')
    other = uploads / 'two.docx'; other.write_text('two')
    original = tmp_path / 'export.docx'; original.write_text('export')
    for _ in range(2):
        purge_account_files(root, uploads, 1, [own, original])
    assert not own.exists() and original.exists() and other.exists()
    assert not (root / 'pages' / '1').exists()
    assert (root / 'pages' / '2' / 'private.txt').exists()
    with sqlite3.connect(root / 'design_projects.sqlite3') as db:
        assert db.execute('SELECT owner,content FROM projects').fetchall() == [(2, 'two')]


def test_invalid_owner_does_not_delete(tmp_path):
    with pytest.raises(ValueError):
        purge_account_files(tmp_path, tmp_path / 'uploads', 0)


def test_linked_account_folder_is_refused_before_deletion(tmp_path):
    outside = tmp_path / 'outside'; outside.mkdir()
    (outside / 'keep.txt').write_text('keep')
    root = tmp_path / 'data'; (root / 'pages').mkdir(parents=True)
    try:
        (root / 'pages' / '1').symlink_to(outside, target_is_directory=True)
    except OSError:
        pytest.skip('Creating symlinks requires Windows developer privileges')
    with pytest.raises(ValueError):
        purge_account_files(root, root / 'uploads', 1)
    assert (outside / 'keep.txt').read_text() == 'keep'


def test_junction_is_refused_without_requiring_link_privileges(tmp_path, monkeypatch):
    root = tmp_path / 'data'
    folder = root / 'pages' / '1'
    folder.mkdir(parents=True)
    sentinel = folder / 'keep.txt'; sentinel.write_text('keep')
    monkeypatch.setattr(Path, 'is_junction', lambda self: self == folder)
    with pytest.raises(ValueError, match='linked storage'):
        purge_account_files(root, root / 'uploads', 1)
    assert sentinel.read_text() == 'keep'


def test_failed_database_cleanup_keeps_files_for_retry(tmp_path):
    folder = tmp_path / 'pages' / '1'; folder.mkdir(parents=True)
    sentinel = folder / 'draft.md'; sentinel.write_text('draft')
    (tmp_path / 'design_projects.sqlite3').write_bytes(b'not a sqlite database')
    with pytest.raises(sqlite3.DatabaseError):
        purge_account_files(tmp_path, tmp_path / 'uploads', 1)
    assert sentinel.read_text() == 'draft'

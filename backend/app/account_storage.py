"""Remove managed account files without following links or touching exports."""
from pathlib import Path
import shutil
import sqlite3


def _linked(path):
    return path.is_symlink() or getattr(path, 'is_junction', lambda: False)()


def _managed(path, root):
    path, root = Path(path).absolute(), Path(root).absolute()
    if path == root or not path.is_relative_to(root):
        raise ValueError('Account cleanup path is outside managed storage')
    # A junction/symlink anywhere in the managed path must not redirect cleanup.
    for item in (root, *path.relative_to(root).parents):
        candidate = item if item == root else root / item
        if _linked(candidate):
            raise ValueError('Account cleanup refuses linked storage')
    if _linked(path):
        raise ValueError('Account cleanup refuses linked storage')
    if not path.resolve().is_relative_to(root.resolve()):
        raise ValueError('Account cleanup path escapes managed storage')
    return path


def purge_account_files(data_dir, upload_dir, user_id, document_paths=()):
    """Idempotent; caller must supply only this account's DB-owned upload paths.

    Validate every path before modifying anything. Legacy document paths outside
    uploads are user originals and are intentionally left alone.
    """
    owner = int(user_id)
    if owner < 1:
        raise ValueError('Invalid account ID')
    root = Path(data_dir).absolute()
    folders = [_managed(root / name / str(owner), root)
               for name in ('pages', 'image-references')]
    uploads = Path(upload_dir).absolute()
    files = []
    for value in document_paths:
        path = Path(value).absolute()
        if path.is_relative_to(uploads) and path != uploads:
            files.append(_managed(path, uploads))
    database = _managed(root / 'design_projects.sqlite3', root)
    for folder in folders:
        if folder.exists():
            # Refuse nested links too, before any directory is removed.
            for item in folder.rglob('*'):
                _managed(item, root)
    if database.exists():
        with sqlite3.connect(database, timeout=10) as db:
            db.execute('PRAGMA secure_delete=ON')
            if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='projects'").fetchone():
                db.execute('DELETE FROM projects WHERE owner=?', (owner,))
    for path in files:
        path.unlink(missing_ok=True)
    for folder in folders:
        if folder.exists():
            shutil.rmtree(folder)

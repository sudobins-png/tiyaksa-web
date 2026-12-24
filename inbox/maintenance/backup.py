#!/usr/bin/env python3
"""Online, local-only cabinet backup. Never prints data, credentials or row values."""
import argparse
from contextlib import closing
import datetime as dt
import fcntl
import hashlib
import os
import re
import shutil
import sqlite3
import tempfile
import time
from pathlib import Path

NAME = re.compile(r'^inbox-(\d{4}-\d{2}-\d{2})\.sqlite$')
TABLES = {'staff', 'sessions', 'login_limits', 'leads', 'files', 'events'}
RESERVE = 1024 ** 3


def secure_directory(path):
    if path.is_symlink():
        raise RuntimeError('backup directory may not be a symlink')
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = path.stat()
    if info.st_uid != os.geteuid() or info.st_mode & 0o077:
        raise RuntimeError('backup directory must be private and owner-only')


def open_ro(path):
    return sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True, timeout=10)


def fsync_file(path):
    with path.open('rb') as f:
        os.fsync(f.fileno())


def fsync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def sha(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.digest()


def validate(path):
    with closing(open_ro(path)) as con:
        if con.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
            raise RuntimeError('backup integrity check failed')
        if con.execute('PRAGMA foreign_key_check').fetchone() is not None:
            raise RuntimeError('backup relation check failed')
        found = {row[0] for row in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not TABLES.issubset(found):
            raise RuntimeError('backup schema incomplete')
        # Counts and file byte total are checked internally, never print row values.
        aggregate = tuple(con.execute(f'SELECT count(*) FROM {table}').fetchone()[0]
                          for table in sorted(TABLES))
        size = con.execute('SELECT coalesce(sum(length(bytes)),0) FROM files').fetchone()[0]
        return aggregate, size


def verify_restore(path, destination):
    expected = validate(path)
    with tempfile.TemporaryDirectory(prefix='.restore-', dir=destination) as folder:
        restored = Path(folder) / 'restored.sqlite'
        shutil.copyfile(path, restored)
        os.chmod(restored, 0o600)
        if sha(path) != sha(restored) or validate(restored) != expected:
            raise RuntimeError('isolated restoration comparison failed')
    return True


def backup(source, destination, today=None, keep_days=7):
    os.umask(0o077)
    if not source.is_file() or source.is_symlink():
        raise RuntimeError('source DB unavailable or not a regular file')
    if not 2 <= keep_days <= 30:
        raise RuntimeError('retention out of safe bounds')
    secure_directory(destination)
    today = today or dt.datetime.now(dt.timezone.utc).date()
    target = destination / f'inbox-{today.isoformat()}.sqlite'
    with (destination / '.backup.lock').open('a+b') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        # WAL can contain more data than main file. Reserve both backup and test restore,
        # plus free space for the live service; never fill production disk.
        estimate = source.stat().st_size
        wal = Path(str(source) + '-wal')
        if wal.exists():
            estimate += wal.stat().st_size
        if shutil.disk_usage(destination).free < RESERVE + 3 * estimate:
            raise RuntimeError('insufficient free disk reserve')
        if target.exists():
            if target.is_symlink() or target.stat().st_uid != os.geteuid() or target.stat().st_mode & 0o077:
                raise RuntimeError('existing copy is not private or regular')
            verify_restore(target, destination)
            result = 'verified existing daily copy'
        else:
            fd, tmpname = tempfile.mkstemp(prefix='.backup-', suffix='.sqlite', dir=destination)
            os.close(fd)
            tmp = Path(tmpname)
            try:
                deadline = time.monotonic() + 90
                def progress(status, remaining, total):
                    if time.monotonic() > deadline:
                        raise RuntimeError('online backup deadline exceeded')
                with closing(open_ro(source)) as src, closing(sqlite3.connect(tmp, timeout=10)) as dst:
                    src.backup(dst, pages=128, progress=progress, sleep=0.1)
                    dst.execute('PRAGMA journal_mode=DELETE')
                os.chmod(tmp, 0o600)
                verify_restore(tmp, destination)
                fsync_file(tmp)
                os.replace(tmp, target)
                fsync_dir(destination)
                result = 'created and restored daily copy'
            finally:
                tmp.unlink(missing_ok=True)
                for suffix in ('-wal','-shm','-journal'):
                    Path(str(tmp) + suffix).unlink(missing_ok=True)
        # Rotate only our own daily snapshots, after a newly verified copy exists.
        removed = 0
        cutoff = today - dt.timedelta(days=keep_days - 1)
        for p in destination.iterdir():
            match = NAME.fullmatch(p.name)
            if not match or p == target or p.is_symlink() or not p.is_file():
                continue
            try:
                day = dt.date.fromisoformat(match[1])
            except ValueError:
                continue
            st = p.stat()
            if day < cutoff and st.st_uid == os.geteuid() and not st.st_mode & 0o077:
                p.unlink()
                removed += 1
        fsync_dir(destination)
        print(f'PASS cabinet backup: {result}; bytes={target.stat().st_size}; rotated={removed}; UTC={today.isoformat()}', flush=True)
        return target


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, default=Path('/root/tiyaksa-inbox/store/inbox.sqlite'))
    parser.add_argument('--dest', type=Path, default=Path('/root/backups/tiyaksa-inbox'))
    parser.add_argument('--keep-days', type=int, default=7)
    args = parser.parse_args()
    try:
        backup(args.source, args.dest, keep_days=args.keep_days)
    except Exception:
        # Do not log SQLite errors containing arbitrary values/paths/SQL.
        print('FAIL cabinet backup: no rotation without verified snapshot; inspect service state', flush=True)
        raise SystemExit(1)


if __name__ == '__main__':
    main()

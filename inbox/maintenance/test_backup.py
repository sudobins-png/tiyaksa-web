#!/usr/bin/env python3
import datetime as dt
import os
import sqlite3
import tempfile
from pathlib import Path
from backup import backup, validate

with tempfile.TemporaryDirectory() as folder:
    root=Path(folder);source=root/'source.sqlite';dest=root/'backup';dest.mkdir(mode=0o700)
    con=sqlite3.connect(source)
    con.executescript('''PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE staff(id); CREATE TABLE sessions(id); CREATE TABLE login_limits(id);
    CREATE TABLE leads(id INTEGER PRIMARY KEY,payload); CREATE TABLE files(id INTEGER PRIMARY KEY REFERENCES leads(id),bytes BLOB); CREATE TABLE events(id);
    INSERT INTO leads VALUES(1,'synthetic'); INSERT INTO files VALUES(1,x'00010203');''')
    con.commit()
    # Source remains open in WAL mode; backup must include uncheckpointed bytes.
    assert Path(str(source)+'-wal').exists()
    date=dt.date(2026,12,24)
    old=dest/'inbox-2026-12-17.sqlite';old.write_bytes(b'old synthetic');os.chmod(old,0o600)
    unrelated=dest/'other.sqlite';unrelated.write_bytes(b'untouched');os.chmod(unrelated,0o600)
    recent=dest/'inbox-2026-12-18.sqlite';recent.write_bytes(b'recent synthetic');os.chmod(recent,0o600)
    target=backup(source,dest,today=date)
    assert validate(target)[1]==4 and not old.exists() and unrelated.exists() and recent.exists()
    with sqlite3.connect(target) as copy:
        assert copy.execute('SELECT bytes FROM files').fetchone()[0]==bytes([0,1,2,3])
    assert target.stat().st_mode&0o777==0o600
    # Daily repeated run verifies existing snapshot (not overwritten).
    assert backup(source,dest,today=date)==target
    con.close()
    assert not list(dest.glob('.restore-*')) and not list(dest.glob('.backup-*.sqlite'))
    print('PASS synthetic WAL online backup, BLOB, integrity, isolated restore, private permissions, rotation and idempotence')

#!/usr/bin/env python3
"""A consistent local snapshot. Run as the same isolated service user."""
import datetime as dt, gzip, os, shutil, sqlite3, tempfile
import store

def run():
    os.umask(0o077)
    store.init()
    now=dt.datetime.now(store.ZONE)
    cutoff=(now.date()-dt.timedelta(days=89)).isoformat()
    if store.ROOT is None:raise RuntimeError('Missing AF_STATE')
    folder=store.ROOT/'backups'
    folder.mkdir(mode=0o700,exist_ok=True)
    dest=folder/(now.strftime('%Y-%m-%d')+'.sqlite3.gz')
    with store.open_db() as db:
        db.execute('DELETE FROM events WHERE d<?',(cutoff,))
        db.execute('DELETE FROM visitors WHERE last<?',(cutoff,))
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        raw=store.Path(tmp)/'snapshot.sqlite3'
        archive=store.Path(tmp)/'snapshot.gz'
        with store.open_db() as db:
            copy=sqlite3.connect(raw)
            try:
                db.backup(copy,pages=256)
                if copy.execute('PRAGMA quick_check').fetchone()[0]!='ok':raise RuntimeError('snapshot failed')
                copy.execute('PRAGMA journal_mode=DELETE')
            finally:copy.close()
        with raw.open('rb') as src,gzip.open(archive,'wb',compresslevel=4) as target:shutil.copyfileobj(src,target)
        with gzip.open(archive,'rb') as src:
            while src.read(1048576):pass
        archive.replace(dest)
    snapshots=sorted(folder.glob('????-??-??.sqlite3.gz'),reverse=True)
    for old in snapshots[7:]:old.unlink()
    print('integrity ok',dest.name,dest.stat().st_size)
if __name__=='__main__':run()

"""Protect whole-event batches when the next chapter is enabled."""
import os
import tempfile
import time
with tempfile.TemporaryDirectory() as scratch:
    os.environ['AF_STATE'] = scratch
    import importlib.util
    from pathlib import Path
    spec = importlib.util.spec_from_file_location('candidate_store',Path(__file__).with_name('store.py'))
    store = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(store)
    store.init()
    now = int(time.time() * 1000)
    def batch(number):
        return dict(u='f'*32, s=f'{number:032x}', rows=[
            [n, now, k, v, x, 'field', 'a'*32, 1500, 'alliance']
            for n,(k,v,x) in enumerate([('start','campaign',''), ('no_elixir',str(number),''),
               ('enter','queue-reserve',str(number)), ('deploy',str(number),'ally'),
               ('enter','queue-deployed',str(number))], 1)])
    valid = [151,152,153,154,251,252,253,254]
    for n in valid:
        store.ingest(batch(n),now)
        store.ingest(batch(n),now)
    for n in (0,100,155,199,200,255,256,903,1151):
        try:
            store.ingest(batch(n),now)
        except ValueError:
            continue
        raise AssertionError(n)
    import sqlite3
    with sqlite3.connect(store.DB) as db:
        assert db.execute('SELECT COUNT(*) FROM events').fetchone()[0] == len(valid)*5
    for n in valid:
        data=batch(n)
        data['s']='c'+data['s'][1:]
        for row in data['rows']:
            if row[2] in ('no_elixir','deploy'):
                row[3]='unit:'+row[3]+':'+row[2]
                row[2]='enter'
        store.ingest(data,now)
        store.ingest(data,now)
    with sqlite3.connect(store.DB) as db:
        store.report_views(db)
        for kind in ('no_elixir','deploy'):
            assert db.execute('SELECT COUNT(*) FROM net_events WHERE k=?',(kind,)).fetchone()[0]==16
        assert db.execute("SELECT count(*) FROM events WHERE v LIKE 'unit:%'").fetchone()[0]==16
    print('PASS 8 candidate IDs, duplicate receipts, 9 invalid IDs rejected')

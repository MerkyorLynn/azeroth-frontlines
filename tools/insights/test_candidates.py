"""Protect whole-event batches when the next chapter is enabled."""
import os
import tempfile
import unittest
from unittest.mock import patch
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


class BountyPacketTest(unittest.TestCase):
    def test_split_batches_and_invalid_mode(self):
        import json
        from email.message import Message
        from io import BytesIO
        from types import SimpleNamespace
        from unittest.mock import Mock
        import server

        origin = 'https://frontlines.invalid'
        def post(rows):
            data = json.dumps(dict(u='c'*32, s='d'*32, rows=rows)).encode()
            headers = Message()
            headers['Origin'] = origin
            headers['Content-Type'] = 'application/json'
            headers['Content-Length'] = str(len(data))
            request = SimpleNamespace(server=SimpleNamespace(admin=False), path='/events',
                                      headers=headers, rfile=BytesIO(data), reply=Mock())
            server.Handler.do_POST(request)
            return request.reply.call_args.args[0]

        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
                store, ROOT=Path(tmp), DB=Path(tmp)/'activity.sqlite3'), patch.multiple(
                server, store=store, origin=origin, rates=server.collections.OrderedDict()):
            store.init()
            t, match = store.now()-58000, 'b'*32
            first = [[1,t,'start','bounty','durotar_elwynn','field',match,1,'horde'],
                     [2,t+1200,'deploy','136','ally','field',match,1200,'horde']]
            self.assertEqual(post([first[1], [3,t,'start','unknown','','field',match,1,'horde']]), 400)
            self.assertEqual(store.report(2)['quality']['raw']['events'], 0)
            self.assertEqual(post(first), 204)
            self.assertEqual(store.report(2)['quality']['net']['starts'], 1)
            self.assertEqual(post([[3,t+58000,'finish','win','3-0','field',match,58,'horde']]), 204)
            net = store.report(2)['quality']['net']
            self.assertEqual((net['starts'], net['games'], net['events']), (1, 1, 3))


if __name__ == '__main__':
    unittest.main()

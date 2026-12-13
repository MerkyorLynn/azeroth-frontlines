#!/usr/bin/env python3
import gzip,json,os,sqlite3,tempfile,time
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    os.environ["AF_STATE"]=tmp
    import store,backup
    store.init()
    now=store.now()
    def batch(index,t,rows,session=1):
        return {'u':str(index)*32,'s':str(session)*32,'rows':[[i+1,t+i,*r[:3],'field','a'*32,r[3],'horde'] for i,r in enumerate(rows)]}
    prior=batch(1,now-7*store.DAY,[['enter','hall','',0]])
    store.ingest(prior,now-7*store.DAY)
    for n in (1,3):
        clock=now-(7-n)*store.DAY
        store.ingest(batch(1,clock,[['enter','hall','',0]],n+1),clock)
    store.ingest(batch(2,now-7*store.DAY,[['enter','hall','',0]]),now-7*store.DAY)
    b=batch(1,now-5000,[['enter','hall','',0],['button','launch','campaign',0],['start','campaign','durotar_elwynn',1],
        ['time','battle','',15000],['deploy','136','ally',5000],['skill','136','ally',6500],
        ['finish','win','2-1',74],['vote','fun','',0],['vote','close','',0]],5)
    for _ in range(3):store.ingest(b)
    store.ingest(batch(3,now-3500,[['enter','hall','',0]]))
    a=store.report(30)
    assert (a['totals']['games'],a['totals']['users'],a['totals']['active'])==(1,3,15000)
    assert a['daily'][0]['users']==2 and a['cohorts'][0]['r1'] is None
    c=a['cohorts'][-1]
    assert (c['fresh'],c['r1'],c['r3'],c['r7'],c['r30'])==(2,1,1,1,None),c
    assert a['votes']==[dict(v='close',total=1,users=1)]
    assert a['modes'][0]['duration']==74 and len(a['units'])==2 and len(a['actions'])==1
    detail=store.report(1,store.alias('1'*32))
    assert len(detail['sessions'])==1 and len(detail['events'])==8
    for bad in [{},dict(b,u='phone'),dict(b,rows=[[]]),dict(b,rows=b['rows']*50),dict(b,extra='raw')]:
        try:store.ingest(bad)
        except ValueError:pass
        else:raise AssertionError('malformed event accepted')
    backup.run()
    archive=next((Path(tmp)/'backups').glob('*.gz'))
    target=Path(tmp)/'recover.sqlite3'
    target.write_bytes(gzip.decompress(archive.read_bytes()))
    with sqlite3.connect(target) as c:
        assert c.execute('PRAGMA integrity_check').fetchone()[0]=='ok' and c.execute('SELECT count(*) FROM events').fetchone()[0]==14
    print('PASS dedup x3, DAU=2, new cohort=2, D1/D3/D7=1 of 2, immature D30, vote changes, timeline, backup restore')

#!/usr/bin/env python3
import datetime as dt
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
    # The first episode crosses midnight, repeated warnings are deduplicated by game.
    midnight=int(dt.datetime.combine(dt.datetime.now(store.ZONE).date(),dt.time(),store.ZONE).timestamp()*1000)
    trial=batch(4,midnight-4,[
        ['start','campaign','map',1],['opening','v2','',0],
        ['no_elixir','136','',100],['no_elixir','136','',300],['hand_only','136','',3150],
        ['bad_zone','136','',3800],['deploy','136','ally',5200],['breach','1','ally',37000],
        ['finish','win','3-0',52],['button','double','',0],['reward','double','host',0],
        ['vote','stuck','',0],['vote','fun','',0]],8)
    store.ingest(trial,midnight+5000)
    store.ingest(trial,midnight+5000)
    new=batch(5,midnight+5,[['start','campaign','map',1],['opening','v2','',0],
        ['deploy','104','ally',5100],['bad_zone','104','',12000],['finish','surrender','0-0',19]],9)
    store.ingest(new,midnight+5000)
    left=batch(6,midnight+5,[['start','campaign','map',1],['opening','v2','',0],
        ['checkpoint','1-0','pagehide',65000],['leave','pagehide','',0]],7)
    store.ingest(left,midnight+5000)
    res=store.report(2,clock=midnight+90000)
    by_version={r['version']:r for r in res['openings']}
    r=by_version[1]
    assert all(r[k]==1 for k in ['no_elixir','hand_only','bad_zone','clicked','rewarded','voted',
        'wins','towers','finished','departed','surrender']),r
    assert (r['starts'],r['deployed'],r['within10'],r['unknown'],r['tower_sec'])==(3,2,2,0,37)
    assert by_version[0]['starts']==1
    assert res['samples']==[dict(mode='campaign',card='136',games=2,players=2,wins=2)],res['samples']
    rapid=batch(8,midnight+10,[['start','rapid','map',1],['opening','v3','',0],
        ['deploy','136','ally',1500],['finish','win','3-0',36]],3)
    store.ingest(rapid,midnight+5000)
    measured=store.report(2,clock=midnight+90000)
    grouped={r['version']:r for r in measured['openings']}
    assert grouped[1]==by_version[1] and grouped[0]==by_version[0]
    assert grouped[2]['starts']==grouped[2]['within10']==grouped[2]['finished']==1
    assert grouped[2]['win_sec']==36
    assert {s['mode']:s['games'] for s in measured['samples']}=={'campaign':2,'rapid':1}
    # Repeated taps, a start without a button event and a cross-day return.
    clickday=midnight-60000
    def add(index,stamp,rows,session):
        store.ingest(batch(index,stamp,rows,session),stamp)
    def counts(row):
        return row['interactive'],row['interactive_players']
    prev=counts(measured['totals'])
    add(7,clickday,[['button','guide-sortie','',0],['button','pace','',0]],7)
    add(7,midnight+2000,[['start','rapid','durotar_elwynn',1]],8)
    add(8,midnight+2000,[['start','rapid','durotar_elwynn',1]],8)
    add(9,midnight+2000,[['button','preview-sortie','',0]],8)
    daily=store.report(2,clock=midnight+90000,offset=1000)
    assert counts(daily['totals'])==(prev[0]+2,prev[1]+1)
    assert daily['players']==[]
    for new,old in zip(daily['daily'],measured['daily']):
        assert counts(new)==(old['interactive']+1,old['interactive_players'])
    print('PASS unique interactive visitors, intersection, cross-day and empty page')
    assert daily['invites']==dict(offers=0,clicks=0,starts=0,finishes=0)
    events=[['pace_offer','rapid','',2],['button','try-rapid','2',0],['button','try-rapid','2',0],
            ['start','rapid','durotar_elwynn',2],['pace_join','rapid','',2],['finish','win','3-0',44]]
    for index,count in [(4,6),(5,3),(6,1)]:
        offer=batch(index,midnight-2,events[:count],2)
        for row in offer['rows'][3:]:row[6]='b'*32
        for _ in range(2):store.ingest(offer,midnight+4000)
    assert store.report(2,clock=midnight+90000)['invites']==dict(offers=3,clicks=2,starts=1,finishes=1)
    assert store.report(1,clock=midnight+90000)['invites']['offers']==0
    print('PASS invitation views, duplicate clicks, next match and midnight')
    print('PASS isolated standard v2 and rapid v3 including card samples')
    for event in [['pace_offer','rapid','',5],['pace_join','rapid','',0],['bad_zone','136','coords',0],['opening','xx','',0],['checkpoint','9-9','back',0],
                  ['no_elixir','test','',0],['breach','5','ally',0],['reward','double','',0]]:
        try:store.validate(batch(7,now,[event]),now)
        except ValueError:continue
        raise AssertionError(event)
    print('PASS opening versions, warning counts, cross-day deployment, first guard, exit, reward and validation')
    print('PASS dedup x3, DAU=2, new cohort=2, D1/D3/D7=1 of 2, immature D30, vote changes, timeline, backup restore')

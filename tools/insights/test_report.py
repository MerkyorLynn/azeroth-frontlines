#!/usr/bin/env python3
import datetime as dt
import unittest
from unittest.mock import patch
import gzip,json,os,sqlite3,tempfile,time
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    os.environ["AF_STATE"]=tmp
    import store,backup
    store.init()
    now=int(dt.datetime.now(store.ZONE).replace(hour=16,minute=0,second=0,microsecond=0).timestamp()*1000)
    def batch(index,t,rows,session=1):
        match=''
        data=[]
        for i,r in enumerate(rows):
            if r[0]=='start':match=f'{session:032x}'
            data.append([i+1,t+i,*r[:3],'field',match,r[3],'horde'])
        return {'u':str(index)*32,'s':str(session)*32,'rows':data}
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
    midnight=int(dt.datetime.combine(dt.datetime.fromtimestamp(now/1000,store.ZONE).date(),dt.time(),store.ZONE).timestamp()*1000)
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
    events=[['start','campaign','map',1],['pace_offer','rapid','',2],['finish','win','3-0',41],
            ['button','try-rapid','2',0],['button','try-rapid','2',0],
            ['start','rapid','durotar_elwynn',2],['pace_join','rapid','',2],['finish','win','3-0',44]]
    for index,count in [(4,8),(5,5),(6,3)]:
        offer=batch(index,midnight-3,events[:count],2)
        for row in offer['rows'][5:]:row[6]='b'*32
        for _ in range(2):store.ingest(offer,midnight+4000)
    assert store.report(2,clock=midnight+90000)['invites']==dict(offers=3,clicks=2,starts=1,finishes=1)
    assert store.report(1,clock=midnight+90000)['invites']['offers']==0
    print('PASS invitation views, duplicate clicks, next match and midnight')
    print('PASS isolated standard v2 and rapid v3 including card samples')
    for event in [['pace_offer','rapid','',5],['pace_join','rapid','',0],['bad_zone','136','coords',0],['opening','xx','',0],['checkpoint','9-9','back',0],
                  ['no_elixir','test','',0],['breach','5','ally',0],['reward','double','',0]]:
        try:store.validate(batch(7,now,[['start','campaign','map',1],event]),now)
        except ValueError:continue
        raise AssertionError(event)
    print('PASS opening versions, warning counts, cross-day deployment, first guard, exit, reward and validation')
    print('PASS dedup x3, DAU=2, new cohort=2, D1/D3/D7=1 of 2, immature D30, vote changes, timeline, backup restore')

    # These tests use a fresh DB. The report must never mutate or delete a row.
    store.DB=Path(tmp)/'orphan-tests.sqlite3'
    store.init()
    mid=store.INVITE_CUTOVER-15*3600000-10*60000
    def send(u,s,t,items):
        rows=[[i,t+i,k,v,x,'field',m*32,n,'alliance'] for i,k,v,x,m,n in items]
        data=dict(u=u*32,s=s*32,rows=rows)
        store.ingest(data,t+1000)
        store.ingest(data,t+1000)
    def today(uid=''):
        return store.report(1,store.alias(uid*32) if uid else '',clock=mid+19*3600000)
    def snapshot():
        with store.open_db() as conn:
            return list(conn.iterdump())
    assert all(v==0 for v in today()['quality']['net'].values())
    tail=[(51,'time','browse','','',6400),(52,'exit','','','',0),(53,'hide','','','',0)]
    orphan=[(12,'button','card','204','b',0),(13,'bad_zone','204','','b',600),
            (14,'deploy','204','ally','b',850),(15,'time','battle','','b',1900),
            (16,'checkpoint','0-0','pagehide','b',1900),(17,'exit','','','b',0)]
    send('1','1',mid,orphan)
    send('2','2',mid,tail)
    send('3','3',mid-1000,[(1,'enter','hall','','',0)])
    send('3','3',mid,tail)  # Legal browse continues after midnight.
    send('4','4',mid-1000,[(1,'start','campaign','map','b',1)])
    send('4','4',mid,orphan+[(18,'finish','win','2-1','b',74)])
    send('5','5',mid,[(1,'enter','hall','','',0),(2,'button','choose-faction','','',0)]+orphan)
    send('6','6',mid,[(1,'enter','hall','','',0)]+tail)
    send('7','7',mid,[(1,'start','campaign','map','c',2),(2,'button','card','103','c',0)]+orphan)
    send('8','8',mid-1000,orphan)
    send('8','9',mid,[(1,'enter','hall','','',0)])
    before=snapshot()
    clean=today()
    raw,matched,net=[clean['quality'][key] for key in ('raw','matched','net')]
    def stats(r):return r['users'],r['interactive'],r['interactive_players'],r['bad_zone']
    assert stats(raw)==(8,4,1,4) and stats(matched)==(7,3,1,1) and stats(net)==(6,3,1,1)
    assert clean['daily'][0]['users']==clean['totals']['users']==len(clean['players'])==6
    assert clean['daily'][0]['interactive']==clean['totals']['interactive']==3
    assert clean['totals']['active']==2*6400+1900
    assert clean['cohorts'][0]['fresh']==4
    assert clean['risks']==[dict(k='bad_zone',v='204',users=1,games=1,total=1)]
    assert sum(r['total'] for r in clean['units'])==1 and sum(r['total'] for r in clean['actions'])==3
    assert not today('1')['events'] and not today('2')['sessions']
    assert {r['k'] for r in today('5')['events']}=={'enter','button'}
    assert len(today('4')['events'])==6 and clean['totals']['games']==1
    two=store.report(2,clock=mid+19*3600000)
    assert two['cohorts'][-1]['fresh']==two['cohorts'][-1]['r1']==2
    assert two['openings'][0]['finished']==1 and two['openings'][0]['bad_zone']==1
    assert snapshot()==before
    send('1','1',mid-500,[(1,'start','campaign','map','b',1)])
    assert stats(today()['quality']['net'])==(7,4,1,2)
    assert today('1')['events']
    print('PASS missing starts, mixed sessions, timing-only tails, same match across visitors, late and cross-day events, retention, unchanged raw tables')

    store.DB=Path(tmp)/'invite-tests.sqlite3'
    store.init()
    def journey(u,stamp,stage,won,target,option='complete'):
        result='win' if won else 'loss'
        rows=[(1,'start','campaign','map','d',stage),(2,'pace_offer','rapid','','d',target),
              (3,'finish',result,'1-0','d',55),(4,'button','try-rapid',str(target),'d',0),
              (5,'button','try-rapid',str(target),'d',0),(6,'start','rapid','map','e',target),
              (7,'pace_join','rapid','','e',target),(8,'finish','surrender' if option=='surrender' else 'win','1-0','e',30)]
        if option=='manual':rows.pop(6)
        if option=='interrupted':rows.insert(5,(10,'start','campaign','map','f',2))
        if option=='interrupted':rows=[(i+1,*r[1:]) for i,r in enumerate(rows)]
        if option=='missing':rows.pop(0)
        if option=='no-click':rows=rows[:3]
        send(u,u,stamp,rows)
    cut=store.INVITE_CUTOVER
    journey('1',cut+50,1,True,2)       # Old first-win CTA after rollout.
    journey('2',cut-2,2,True,3)       # Old game, offer exactly at cutoff.
    journey('3',cut+100,2,True,3)
    journey('4',cut+200,2,False,2,'surrender')
    journey('5',cut+300,2,True,3,'manual')
    journey('6',cut+400,2,True,3,'interrupted')
    journey('7',cut+500,2,True,3,'missing')
    journey('8',cut+600,2,True,3,'no-click')
    journey('9',cut+700,2,True,2)     # Inconsistent target.
    journey('a',mid+store.DAY-4,3,True,4)
    assert today()['invites']==dict(offers=8,clicks=7,starts=5,finishes=4)
    assert today()['invites_since']==dict(offers=6,clicks=5,starts=3,finishes=2)
    assert store.report(1,clock=mid+store.DAY+2000)['invites_since']['offers']==0
    print('PASS post-cutover stage 2+, first-win exclusion, stage-2 retry, duplicate taps, manual switch, intervening game, missing start, surrender, midnight')

    # Match time, not the arrival time of a warning, determines its cohort.
    store.DB=Path(tmp)/'snap-tests.sqlite3'
    store.init()
    cut=int(dt.datetime.fromisoformat('2026-12-13T08:10:00+00:00').timestamp()*1000)
    assert store.SNAP_CUTOVER==cut
    empty=dict(starts=0,triggered=0,events=0,per_game=None)
    assert today()['bad_zone_compare']==dict(cutover=cut,before=empty,after=empty)
    send('1','1',cut-2,[(1,'start','arena','map','a',1),  # 16:09:59.999
                         (2,'bad_zone','204','','a',0),(3,'bad_zone','204','','a',1)])
    send('2','2',cut-1,[(1,'start','rapid','map','a',1)])  # 16:10, same match ID, different browser
    send('3','3',cut-8,[(1,'start','campaign','map','b',1),(2,'finish','loss','0-1','b',40)])
    send('4','4',cut,[(1,'bad_zone','204','','a',1)])  # missing start
    assert today()['bad_zone_compare']==dict(cutover=cut,
        before=dict(starts=2,triggered=1,events=2,per_game=1.0),
        after=dict(starts=1,triggered=0,events=0,per_game=0.0))
    send('4','5',cut-1,[(1,'start','sigils','map','a',1)])
    send('4','6',cut+1,[(1,'start','sigils','map','a',1)])  # repeated start
    send('1','7',mid-2,[(1,'start','boss','map','c',5),(2,'bad_zone','136','','c',1)])
    midnight=mid+store.DAY
    send('5','8',midnight-2,[(1,'start','practice','map','d',1),(2,'bad_zone','204','','d',1)])
    raw=snapshot()
    snap=store.report(1,clock=midnight-1)['bad_zone_compare']
    assert snap['before']==dict(starts=2,triggered=1,events=2,per_game=1.0)
    assert snap['after']==dict(starts=3,triggered=2,events=2,per_game=2/3)
    assert store.report(1,clock=midnight)['bad_zone_compare']==dict(cutover=cut,before=empty,after=empty)
    assert store.report(2,clock=midnight)['bad_zone_compare']==snap
    assert store.report(3,clock=midnight)['bad_zone_compare']['before']['starts']==3
    assert snapshot()==raw
    print('PASS bad_zone cutoff, zero games vs zero hits, retries, late starts, distinct visitors, cross-day games, no table writes')

    store.DB=Path(tmp)/'midnight-tests.sqlite3'
    store.init()
    assert store.day(midnight-1)=='2026-12-13' and store.day(midnight)=='2026-12-14'
    for uid in ('1','2'):
        send(uid,uid,midnight-2,[(1,'enter','hall','','',0)])
    assert store.report(2,clock=midnight-1)['cohorts'][0]['r1'] is None
    assert store.report(2,clock=midnight)['cohorts'][0]['r1']==0
    send('1','3',midnight-1,[(1,'enter','hall','','',0)])
    send('1','4',midnight,[(1,'button','launch','','',0)])
    send('2','5',midnight,[(1,'bad_zone','204','','a',1)])  # orphan cannot create a return
    send('3','6',midnight,[(1,'enter','hall','','',0)])
    report=store.report(2,clock=midnight+10)
    new,prior=report['cohorts']
    assert (prior['d'],prior['fresh'],prior['r1'],prior['r3'])==('2026-12-13',2,1,None)
    assert (new['d'],new['fresh'],new['r1'])==('2026-12-14',1,None)
    assert report['daily'][0]['users']==2
    print('PASS Beijing 23:59:59.999 -> 00:00:00.000, D1 not due -> 0/2 -> 1/2, dedup and orphan exclusion')

    # The existing production event vocabulary must accept the entire batch.
    def journey(index,side,route):
        uid=f'{index:032x}'
        first,second,orphan=('e'*32,'f'*32,'b'*32)
        s=1
        rows=[]
        def send_step(k,v,m='',x='',n=0):
            i=len(rows)+1
            rows.append([i,now+100*s+i,k,v,x,'talents' if not m else 'field',m,n,side])
        send_step('start','campaign',first,n=1)
        send_step('enter','talent-win',first)
        send_step('finish','loss' if route=='loss' else 'win',first)
        if route!='skip':
            send_step('enter','talent-learned')
            send_step('enter','talent-shown')
            send_step('enter','talent-shown')
        if route=='study':send_step('button','talent-study')
        if route=='reload':
            store.ingest(dict(u=uid,s=f'{s:032x}',rows=rows.copy()),now)
            s+=1
            rows.clear()
        if route not in ('study','skip','lobby'):send_step('button','talent-stage2')
        if route=='switch':side='alliance'
        if route!='orphan':send_step('start','rapid',second,n=2)
        send_step('enter','talent-joined',orphan if route=='orphan' else second,'other' if route=='lobby' else 'direct')
        for _ in range(2):store.ingest(dict(u=uid,s=f'{s:032x}',rows=rows),now)

    for i,route in enumerate(('direct','reload','lobby','skip','switch','study','orphan','loss'),100):
        journey(i,'alliance' if route=='reload' else 'horde',route)
    scores=store.report(1,clock=now+1000)['talent_return']
    assert scores['total']==dict(won=7,learned=6,shown=6,clicked=4,direct=2,study=1,returned=4,second=5),scores
    assert scores['alliance']['direct']==scores['horde']['direct']==1
    with store.open_db(readonly=True) as c:
        try:c.execute('DELETE FROM main.events WHERE 0')
        except sqlite3.OperationalError as error:assert 'readonly' in str(error)
        else:raise AssertionError('report connection writable')
    print('PASS first victory, same faction, direct vs lobby, skip, study, session change, orphan, dedup, read-only DB')

with tempfile.TemporaryDirectory() as tmp:
    store.ROOT=Path(tmp)
    store.DB=store.ROOT/'receipts.sqlite3'
    store.init()
    # One pre-midnight click. Retries, repeated phase rows and other sessions
    # must never create another payout, visit or click for the original attempt.
    clicks=batch(5,midnight-2,[
        ['enter','hall','',0],['button','ad-arrow','',1],
        ['enter','iaa-start','2',0],['enter','iaa-start','2',0],
        ['enter','iaa-complete','2',0],['enter','iaa-paid','2',0],
        ['enter','iaa-cancel','2',0],['enter','iaa-paid','2',0],
        ['button','training','101',2],['enter','iaa-start','9',0],
        ['enter','iaa-complete','9',0],['enter','iaa-grant-error','9',0],
        ['button','training','101',2],['enter','iaa-blocked','13',0],
        ['button','double','',0],['button','training','101',2],
        ['enter','iaa-start','16',0],['enter','iaa-paid','16',0]],2)
    for _ in range(2):store.ingest(clicks,midnight+100)
    other=batch(5,midnight+200,[['enter','hall','',0],['enter','iaa-complete','16',0],['enter','iaa-paid','16',0]],3)
    for row in other['rows']:row[0]+=18
    store.ingest(other,midnight+500)
    r=store.report(2,clock=midnight+600)
    a=r['incentives']
    assert r['totals']['visits']==2 and r['totals']['users']==1
    assert a['ad-arrow']['demo']==a['ad-arrow']['paid']==a['ad-arrow']['started']==a['ad-arrow']['clicks']==1
    assert a['ad-arrow']['cancel']==0
    assert a['training']['grant_error']==a['training']['blocked']==a['training']['pending']==1
    assert a['training']['paid']==0 and a['training']['users']==1 and a['training']['clicks']==3
    assert a['double']['legacy']==1 and not a['double']['clicks']
    assert not store.report(1,clock=midnight+600)['incentives']['ad-arrow']['clicks']
    print('PASS reward attempts, click-day midnight, dedup, legacy, incomplete, blocked, grant-error and visit count')

# Never connect to the deployment DB, including during schema initialization.
with tempfile.TemporaryDirectory() as tmp:
    store.ROOT=Path(tmp)
    store.DB=store.ROOT/'progression.sqlite3'
    store.init()
    start=midnight-5
    game=batch(6,start,[['start','campaign','elwynn',1],['item','arrow','enemy',2000],
        ['enter','arrow-reminder','short',13000],['item','arrow','ally',13500],
        ['button','arrow','',0],['finish','win','3-0',52],
        ['enter','forge-offer','',3],['enter','forge-offer','',3],
        ['button','forge-result','',13],['enter','forge-paid','result:3',83],
        ['enter','forge-paid','result:3',83]],4)
    for run in range(2):store.ingest(game,midnight+100)
    store.ingest(batch(7,midnight+100,[['start','rapid','elwynn',1],
        ['item','arrow','enemy',5000],['finish','surrender','0-0',8],
        ['button','upgrade','144',0],['button','upgrade','144',13],
        ['enter','forge-paid','upgrade:1',32],['enter','forge-paid','max:5',90],
        ['enter','forge-paid','deck:9',70],['enter','forge-paid','deck:2',121]],5),midnight+400)
    stats=store.report(2,clock=midnight+900)['progression']
    arrow={a['used']:a for a in stats['arrows']}
    assert arrow[1]['starts']==arrow[1]['won']==arrow[1]['reminded']==1
    assert not arrow[0]['finished'] and arrow[0]['surrendered']==1
    assert stats['offers']==stats['offer_users']==1
    f=stats['forge']
    assert f['all']['paid']==f['all']['users']==f['all']['clicks']==2
    assert f['all']['cards']==4 and f['all']['legacy']==1 and f['all']['mean']==7.188
    assert f['result']['mean']==10.375 and f['result']['paid']==1 and f['upgrade']['mean']==4
    assert len(store.report(1,clock=midnight+900)['progression']['arrows'])==1
    print('PASS first-stage arrows, cross-midnight, receipt validation, exact deck mean, deduplication')


class BountyReportTest(unittest.TestCase):
    def test_bounty_once_with_unanchored_finish(self):
        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
                store, ROOT=Path(tmp), DB=Path(tmp)/'activity.sqlite3'):
            store.init()
            clock = int(dt.datetime(2026, 12, 16, 12, tzinfo=store.ZONE).timestamp()*1000)
            # A late receipt without its start must remain raw, even for the same user.
            orphan = batch(6, clock-60000, [['finish','win','3-0',58]], 2)
            orphan['rows'][0][6] = 'e'*32
            store.ingest(orphan, clock)
            before = store.report(1, clock=clock)['quality']['net']
            self.assertEqual((before['starts'], before['games'], before['events']), (0, 0, 0))
            game = batch(6, clock-58000, [
                ['start','bounty','durotar_elwynn',1],
                ['deploy','136','ally',1200],
                ['finish','win','3-0',58]], 3)
            for _ in range(2):
                store.ingest(game, clock)
            report = store.report(1, clock=clock)
            after = report['quality']['net']
            self.assertEqual([after[k]-before[k] for k in ('starts','games','events')], [1, 1, 3])
            self.assertEqual(report['quality']['raw']['games'], 2)
            mode, = report['modes']
            self.assertEqual((mode['v'], mode['starts'], mode['games'], mode['wins'], mode['duration']),
                             ('bounty', 1, 1, 1, 58))

    def test_pvp_seats(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(store,'ROOT',Path(tmp)), patch.object(store,'DB',Path(tmp)/'pvp.sqlite3'):
            store.init()
            clock=store.now()
            rows=[['enter','hub','',0],['start','pvp','durotar_elwynn',1],
                  ['button','pvp-rtt','',52],['finish','win','3-0',75]]
            sample={'u':'a'*32,'s':'b'*32,'rows':[
                [i+1,clock,*r[:3],'field','c'*32 if i else '',r[3],'horde'] for i,r in enumerate(rows)]}
            store.ingest(sample,clock)
            store.ingest(sample,clock)
            self.assertEqual(store.report(1,clock=clock)['pvp'],
                dict(players=1,seats=1,finished=1,wins=1,losses=0,draws=0,rtt=52,
                     lobby_users=0,lobby_opens=0,room_clicks=0,match_clicks=0,
                     bg_clicks=0,queue_next_clicks=0,warmup_clicks=0,replay_opens=0))

    def test_instructors_separate(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(store,'ROOT',Path(tmp)), patch.object(store,'DB',Path(tmp)/'spar.sqlite3'):
            store.init()
            clock=store.now()
            baseline=store.report(1,clock=clock)
            for n,events in enumerate([['start','win','rematch','start','preempt'],['start','draw','rematch','start','loss']]):
                sample={'u':str(n+1)*32,'s':str(n+4)*32,'rows':[
                    [i+1,clock,'button','pvp-bot-'+a,'','battle','',0,'alliance'] for i,a in enumerate(events)]}
                store.ingest(sample,clock)
                store.ingest(sample,clock)
            actual=store.report(1,clock=clock)
            self.assertEqual(actual['instructors'],dict(players=2,seats=4,finished=3,wins=1,losses=1,draws=1,preempted=1,rematches=2))
            self.assertEqual(actual['pvp'],baseline['pvp'])
            self.assertEqual(actual['modes'],baseline['modes'])
            self.assertEqual(actual['totals']['starts'],0)

    def test_intent_before_any_pvp_match(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(store,'ROOT',Path(tmp)), patch.object(store,'DB',Path(tmp)/'queue.sqlite3'):
            store.init()
            clock=store.now()
            for n,actions in enumerate([['room','match'],['open','match','bg','open','warmup','replay','queue-next','queue-next'],['open']]):
                sample={'u':str(n+1)*32,'s':str(n+4)*32,'rows':[
                    [i+1,clock,'button','pvp-'+a,'','battle','',0,'alliance'] for i,a in enumerate(actions)]}
                store.ingest(sample,clock)
                store.ingest(sample,clock)
            self.assertEqual(store.report(1,clock=clock)['pvp'],
                dict(players=0,seats=0,finished=0,wins=0,losses=0,draws=0,rtt=None,
                     lobby_users=2,lobby_opens=3,room_clicks=1,match_clicks=2,
                     bg_clicks=1,queue_next_clicks=2,warmup_clicks=1,replay_opens=1))

    def test_attribution(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(store,'ROOT',Path(tmp)), patch.object(store,'DB',Path(tmp)/'sources.sqlite3'):
            store.init()
            t=store.now()
            for idx,(u,host,code,play) in enumerate([
                (1,'WWW.Ref.Example',1111,True),(1,'ref.example',1111,False),
                (2,'ref.example',1573,True),(3,'',0,False),(4,'bad:port',1212,False)
            ],1):
                match=str(idx)*32
                rows=[[1,t,'enter','hall',host,'hall','',code,'']]
                if play:
                    rows.extend([[2,t,'start','campaign','','battle',match,1,'alliance'],
                                 [3,t,'enter','unit:251:deploy','ally','battle',match,1,'alliance']])
                batch=dict(u=str(u)*32,s=str(idx)*32,rows=rows)
                if idx==5:self.assertEqual(store.validate(batch,t)[0][7],'')
                store.ingest(batch,t)
                store.ingest(batch,t)
            report=store.report(1,clock=t)
            self.assertEqual(report['sources'],[dict(source='ref.example',users=2,visits=3,players=2),
                dict(source=store.HISTORY,users=2,visits=2,players=0)])
            mobile=next(row for row in report['devices'] if row['os']=='ios')
            self.assertEqual(mobile,dict(os='ios',container='wechat',viewport='touch-sm',users=1,visits=2,players=1))
            self.assertEqual(sum(row['visits'] for row in report['devices']),5)
            self.assertEqual(report['totals']['starts'],2)
            self.assertEqual(report['sources'],store.report(1,clock=t)['sources'])
            self.assertEqual(sum(x['total'] for x in report['units']),2)
            with store.open_db(True) as c:
                store.report_views(c)
                self.assertEqual(c.execute("SELECT count(*) FROM net_events WHERE k='deploy' AND v='251' AND x='ally'").fetchone()[0],2)
                self.assertEqual(c.execute("SELECT count(*) FROM temp.sqlite_master WHERE type='index' AND name IN ('ne_time','ne_match')").fetchone()[0],2)
            midnight=t-(t+8*3600000)%store.DAY+store.DAY
            mixed=dict(u='a'*32,s='f'*32,rows=[
                [1,midnight-1,'enter','hall','direct','hall','',1673,''],
                [2,midnight,'enter','hall','second.example','hall','',1111,''],
                [3,midnight+1,'start','arena','','battle','a'*32,1,'horde']])
            for _ in range(2):store.ingest(mixed,midnight+10)
            today=store.report(1,clock=midnight+10)
            self.assertEqual(today['sources'],[dict(source='direct',users=1,visits=1,players=1)])
            self.assertEqual(today['devices'],[dict(os='linux',container='browser',viewport='desk',users=1,visits=1,players=1)])
            for x in ['bad..example','bad.example:80','127.0.0.1','x.y/path','-x.example','x.example?arg','a'*40+'.test']:
                self.assertEqual(store.source(x),store.HISTORY)
            for code in [0,1101,1782,2000,1114]:
                self.assertIsNone(store.device(code))

if __name__ == '__main__':
    unittest.main()

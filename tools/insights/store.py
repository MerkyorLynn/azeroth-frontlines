"""First-party aggregate and per-browser reporting, no account or request-header logs."""
import datetime as dt
import hashlib, json, os, re, sqlite3, time
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(os.environ['AF_STATE']) if os.getenv('AF_STATE') else None
RUNTIME = Path(os.environ['AF_RUN']) if os.getenv('AF_RUN') else (ROOT / 'run' if ROOT else None)
DB = ROOT / 'activity.sqlite3' if ROOT else None
ZONE = dt.timezone(dt.timedelta(hours=8))
DAY = 86400000
hexid = re.compile('[0-9a-f]{32}')
field = re.compile('[a-zA-Z0-9._:-]{0,40}')
COMBAT = set('skill deploy summon revive detonate charge dash'.split())
CARD_ID = re.compile(r'[12](?:0[1-9]|[1-4][0-9]|5[0-4])')
ATTEMPTS = {'no_elixir','bad_zone','hand_only'}
EXTRA = ATTEMPTS | {'pace_offer','pace_join','breach','opening','checkpoint','reward'}
KINDS = EXTRA | COMBAT | set('enter exit hide resume button start finish demo item vote leave time'.split())
VOTES = set('close fun stuck easy hard lag'.split())
MODES = set('campaign rapid practice sigils banners arena boss bounty chess pvp'.split())
def day(ms):
    return dt.datetime.fromtimestamp(ms/1000, ZONE).date().isoformat()
def now():
    return int(time.time()*1000)
def alias(s):
    return hashlib.sha256(s.encode('ascii')).hexdigest()[:20]

@contextmanager
def open_db(readonly=False):
    if DB is None: raise RuntimeError("Missing AF_STATE")
    c=sqlite3.connect(DB.absolute().as_uri()+'?mode=ro' if readonly else DB,uri=readonly,timeout=5)
    if readonly:c.execute('PRAGMA temp_store=MEMORY')
    c.row_factory=sqlite3.Row
    try:
        with c: yield c
    finally: c.close()

def init():
    if ROOT is None: raise RuntimeError("Missing AF_STATE")
    ROOT.mkdir(exist_ok=True,parents=True)
    with open_db() as c:
        c.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS events (
            u TEXT, s TEXT, i INTEGER, t INTEGER, d TEXT, k TEXT, v TEXT, x TEXT, p TEXT,
            m TEXT, n INTEGER, f TEXT, PRIMARY KEY(u,s,i)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS ev_time ON events(d,k,u);
        CREATE INDEX IF NOT EXISTS ev_user ON events(u,t);
        CREATE INDEX IF NOT EXISTS ev_match ON events(m,k,t) WHERE m<>'';
        CREATE TABLE IF NOT EXISTS visitors(u TEXT PRIMARY KEY,first TEXT,last TEXT);
        CREATE INDEX IF NOT EXISTS by_first ON visitors(first);
        """)
def validate(batch,clock):
    if not isinstance(batch,dict) or set(batch)!=set(('u','s','rows')):raise ValueError
    uid,sid,rows=batch['u'],batch['s'],batch['rows']
    if not all(isinstance(i,str) and hexid.fullmatch(i) for i in (uid,sid)): raise ValueError
    if not isinstance(rows,list) or not 1<=len(rows)<=48: raise ValueError
    uid,sid=alias(uid),alias(sid)
    decoded=[]
    for row in rows:
        if not isinstance(row,list) or len(row)!=9: raise ValueError
        i,t,k,v,x,p,m,n,f=row
        if not all(type(a) is int for a in (i,t,n)) or not 0<i<100000000 or not 0<=n<=86400000:raise ValueError
        if not all(isinstance(a,str) and field.fullmatch(a) for a in (k,v,x,p,m,f)):raise ValueError
        if k not in KINDS or f not in ('','horde','alliance') or (m and not hexid.fullmatch(m)):raise ValueError
        if (k in COMBAT or k in ('start','finish','item','leave','vote')) and not m: raise ValueError
        if (k in COMBAT or k=='demo') and not CARD_ID.fullmatch(v):raise ValueError
        if (k in COMBAT or k=='item') and x not in ('ally','enemy'):raise ValueError
        if k=='item' and v not in ('left','right','frost','rider','spring','arrow'):raise ValueError
        if k in EXTRA and not m:raise ValueError
        if k in ATTEMPTS and (not CARD_ID.fullmatch(v) or x):raise ValueError
        if k in ('pace_offer','pace_join') and (v!='rapid' or x or not n or n%5==0):raise ValueError
        if k=='opening' and (v not in ('v2','v3') or x or n):raise ValueError
        if k=='breach' and (v not in ('1','2') or x not in ('ally','enemy')):raise ValueError
        if k=='checkpoint' and (not re.fullmatch('[0-3]-[0-3]',v) or x not in ('back','pagehide')):raise ValueError
        if k=='reward' and (v!='double' or x not in ('demo','host') or n):raise ValueError
        if k=='vote' and v not in VOTES:raise ValueError
        if k=='start' and v not in MODES:raise ValueError
        if k=='finish' and v not in ('surrender','win','loss','draw'):raise ValueError
        if k=='time' and (v not in ('battle','browse') or n>20000):raise ValueError
        if i==1 and k=='enter' and v==p and not m:
            domain=source(x) if device(n) else HISTORY
            x='' if domain==HISTORY else domain
        if t<clock-2*DAY:continue
        if t>clock+60000:t=clock
        decoded.append((uid,sid,i,t,day(t),k,v,x,p,alias(m) if m else '',n,f))
    return decoded
def ingest(batch,clock=None):
    rows=validate(batch,clock or now())
    if not rows:return
    with open_db() as c:
        c.executemany('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',rows)
        days=[r[4] for r in rows]
        c.execute('''INSERT INTO visitors VALUES(?,?,?) ON CONFLICT(u) DO UPDATE SET
            first=min(first,excluded.first),last=max(last,excluded.last)''',(rows[0][0],min(days),max(days)))
# Local time of the verified main-site 51974c7 cutover. Older clients can stay open.
INVITE_CUTOVER = int(dt.datetime(2026,12,13,15,10,tzinfo=ZONE).timestamp()*1000)

# The game sends no build ID. Compare by first start time in Beijing,
# including all modes and unfinished games. A late event stays with its match.
SNAP_CUTOVER = int(dt.datetime(2026,12,13,16,10,tzinfo=ZONE).timestamp()*1000)

def bad_zone_comparison(c,limits):
    rows=c.execute("""WITH per_match AS (
        SELECT u,m,min(CASE WHEN k='start' THEN t END) started,
               sum(k='bad_zone') hits
        FROM net_events WHERE k IN ('start','bad_zone') AND m<>''
        GROUP BY u,m
        HAVING min(CASE WHEN k='start' THEN d END) BETWEEN ? AND ?
    ) SELECT started>=? AS after_cutover,count(*) starts,sum(hits>0) triggered,
             sum(hits) events,avg(hits) per_game
      FROM per_match GROUP BY after_cutover""",(*limits,SNAP_CUTOVER))
    groups={key:dict(starts=0,triggered=0,events=0,per_game=None) for key in ('before','after')}
    for row in rows:
        values=dict(row)
        groups['after' if values.pop('after_cutover') else 'before']=values
    return dict(cutover=SNAP_CUTOVER,**groups)

def unit_event(k, v, x, m):
    """Decode only valid new-roster receipts in this local report connection."""
    if k != 'enter' or not v.startswith('unit:'):
        return k
    match = re.fullmatch(r'unit:[12]5[1-4]:([a-z_]+)', v)
    if not match:
        return k
    name = match.group(1)
    if name in COMBAT and m and x in ('ally','enemy'):
        return name
    if not x and (name == 'demo' or (name in ATTEMPTS and m)):
        return name
    return k

def report_views(c):
    """Read only main; TEMP objects are private to this single report snapshot."""
    c.execute("""CREATE TEMP TABLE missing(u TEXT,m TEXT,PRIMARY KEY(u,m)) WITHOUT ROWID""")
    c.execute("""INSERT INTO missing SELECT u,m FROM main.events WHERE m<>''
                 EXCEPT SELECT u,m FROM main.events WHERE k='start' AND m<>''""")
    c.create_function("unit_event", 4, unit_event, deterministic=True)
    c.execute("""CREATE TEMP TABLE matched_events(
                 u TEXT, s TEXT, i INTEGER, t INTEGER, d TEXT, k TEXT, v TEXT, x TEXT, p TEXT,
                 m TEXT, n INTEGER, f TEXT, PRIMARY KEY(u,s,i)) WITHOUT ROWID""")
    c.execute("""INSERT INTO matched_events SELECT u,s,i,t,d,
                 CASE WHEN k='enter' AND v GLOB 'unit:*' THEN unit_event(k,v,x,m) ELSE k END AS k,
                 CASE WHEN k='enter' AND v GLOB 'unit:*' AND unit_event(k,v,x,m)!='enter' THEN substr(v,6,3) ELSE v END AS v,
                 x,p,m,n,f FROM main.events e
                 WHERE e.m='' OR NOT EXISTS
                 (SELECT 1 FROM missing x WHERE x.u=e.u AND x.m=e.m)""")
    c.execute("""CREATE TEMP TABLE tails(u TEXT,s TEXT,PRIMARY KEY(u,s)) WITHOUT ROWID""")
    c.execute("""INSERT INTO tails SELECT u,s FROM matched_events GROUP BY u,s
                 HAVING min(i)>1 AND max(m<>'')=0 AND max(k IN ('exit','hide'))=1
                 AND max(k NOT IN ('time','exit','hide'))=0""")
    c.execute("""CREATE TEMP TABLE net_events(
                 u TEXT, s TEXT, i INTEGER, t INTEGER, d TEXT, k TEXT, v TEXT, x TEXT, p TEXT,
                 m TEXT, n INTEGER, f TEXT, PRIMARY KEY(u,s,i)) WITHOUT ROWID""")
    c.execute("""INSERT INTO net_events SELECT e.* FROM matched_events e
                 WHERE NOT EXISTS (SELECT 1 FROM tails x WHERE x.u=e.u AND x.s=e.s)""")
    c.execute("""CREATE INDEX temp.ne_time ON net_events(d,k,u)""")
    c.execute("""CREATE INDEX temp.ne_match ON net_events(u,m,k,v)""")

# Session headers alone carry attribution. Unit envelopes retain their own decoding.
SYSTEMS = ('ios','android','harmony','mac','win','linux','other')
CONTAINERS = ('wechat','zhihu','douyin','qq','bilibili','weibo','browser')
INPUTS = ('touch-sm','touch-lg','desk')
HISTORY = '未记录/历史'
HOSTNAME = re.compile(r'(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]')

def device(n):
    if not 1000 <= n < 2000: return None
    a,b,c = n//100%10,n//10%10,n%10
    if not 1 <= a <= len(SYSTEMS) or not 1 <= b <= len(CONTAINERS) or not 1 <= c <= len(INPUTS): return None
    return SYSTEMS[a-1],CONTAINERS[b-1],INPUTS[c-1]

def source(x):
    x=x.lower().removeprefix('www.').removesuffix('.')
    return x if x in ('same','direct') or (len(x)<=40 and HOSTNAME.fullmatch(x)) else HISTORY

def attribution(c,limits):
    # Filter by activity, follow the original header even across midnight.
    visits=c.execute("""WITH session AS (
      SELECT u,s,max(k='start') AS played FROM net_events WHERE d BETWEEN ? AND ? GROUP BY u,s
    ) SELECT a.u,a.s,a.played,h.x,h.n FROM session a LEFT JOIN net_events h
    ON h.u=a.u AND h.s=a.s AND h.i=1 AND h.k='enter' AND h.v=h.p AND h.m=''""",limits)
    sources,devices={},{}
    for u,s,played,x,n in visits:
        group=device(n or 0)
        for groups,key in ((sources,(source(x) if group else HISTORY,)),(devices,group or (HISTORY,'',''))):
            users,sessions,players=groups.setdefault(key,(set(),set(),set()))
            users.add(u)
            sessions.add(s)
            if played: players.add(u)
    def rows(groups,fields):
        return [dict(zip(fields,key),users=len(users),visits=len(sessions),players=len(players))
                for key,(users,sessions,players) in sorted(groups.items(),key=lambda r:(-len(r[1][0]),r[0]))]
    return rows(sources,['source']), rows(devices,['os','container','viewport'])

def quality_counts(c,limits):
    """Same transaction and distinct-user denominators at all three steps."""
    result={}
    for key,source in [('raw','main.events'),('matched','matched_events'),('net','net_events')]:
        row=c.execute(f"""WITH per_user AS (
              SELECT u,max(k='button') tap,max(k='start') started,count(*) qty,
                  sum(k='bad_zone') bad,sum(k='start') starts,sum(k='finish') finishes
              FROM {source} WHERE d BETWEEN ? AND ? GROUP BY u)
            SELECT count(*) users,coalesce(sum(tap),0) interactive,
              coalesce(sum(tap*started),0) interactive_players,coalesce(sum(started),0) players,
              coalesce(sum(qty),0) events,coalesce(sum(bad),0) bad_zone,
              coalesce(sum(starts),0) starts,coalesce(sum(finishes),0) games FROM per_user""",limits)
        result[key]=dict(row.fetchone())
    return result

def incentive_funnel(c,limits):
    """One trusted click per (browser, session, sequence). Attribute delayed replies to click day."""
    slots=('double','ad-arrow','training')
    result={v:dict(clicks=0,started=0,completed=0,paid=0,demo=0,host=0,cancel=0,
                   blocked=0,error=0,grant_error=0,pending=0,legacy=0) for v in slots}
    users={v:set() for v in slots}
    paid_users={v:set() for v in slots}
    # n=0 predates the client protocol. Do not infer payouts from dwell time or
    # count the historical reward/double event a second time.
    rows=c.execute("""SELECT a.u,a.s,a.i,a.v,a.n,r.v AS step FROM net_events a
       LEFT JOIN net_events r ON r.u=a.u AND r.s=a.s AND r.i>a.i
         AND r.k='enter' AND r.v LIKE 'iaa-%' AND r.x=CAST(a.i AS TEXT) AND r.m=a.m
       WHERE a.k='button' AND a.v IN ('double','ad-arrow','training') AND a.d BETWEEN ? AND ?
       ORDER BY a.u,a.s,a.i,r.i""",limits)
    last=None
    for u,s,i,v,n,step in rows:
        row=result[v]
        if last!=(u,s,i):
            last=(u,s,i)
            state='click'
            if n not in (1,2):
                row['legacy']+=1
                continue
            row['clicks']+=1
            users[v].add(u)
            row['pending']+=1
        if n not in (1,2) or not step or state=='end':continue
        if state=='click' and step=='iaa-start':
            row['started']+=1
            state='start'
        elif state=='start' and step=='iaa-complete':
            row['completed']+=1
            state='complete'
        elif ((state=='click' and step=='iaa-blocked') or
              (state=='start' and step in ('iaa-cancel','iaa-error')) or
              (state=='complete' and step in ('iaa-paid','iaa-grant-error'))):
            row[step[4:].replace('-','_')]+=1
            if step=='iaa-paid':
                row['demo' if n==1 else 'host']+=1
                paid_users[v].add(u)
            row['pending']-=1
            state='end'
    for v in slots:
        result[v].update(users=len(users[v]),paid_users=len(paid_users[v]))
    return result

def talent_return(c,limits):
    """One eligible first victory per browser, across sessions but never across factions."""
    rows=c.execute("""SELECT e.u,e.f,e.s,e.i,e.m,e.k,e.v,e.x,e.n FROM net_events e
      WHERE e.d BETWEEN ? AND ? AND e.f IN ('horde','alliance') AND (
        (e.k='enter' AND e.v='talent-win' AND e.m<>''
         AND EXISTS (SELECT 1 FROM net_events a WHERE (a.u,a.s,a.f,a.m)=(e.u,e.s,e.f,e.m)
           AND a.k='start' AND a.v IN ('campaign','rapid') AND a.n=1 AND a.i<e.i)
         AND EXISTS (SELECT 1 FROM net_events b WHERE (b.u,b.s,b.f,b.m)=(e.u,e.s,e.f,e.m)
           AND b.k='finish' AND b.v='win' AND b.i>e.i))
        OR (e.k='enter' AND e.v IN ('talent-learned','talent-shown','talent-joined'))
        OR (e.k='button' AND e.v IN ('talent-stage2','talent-study') AND e.p='talents')
        OR (e.k='start' AND e.m<>'' AND e.n=2 AND e.v IN ('campaign','rapid')))
      ORDER BY e.t,e.s,e.i""",limits)
    people={}
    for u,f,s,i,m,k,v,x,n in rows:
        if v=='talent-win':
            people.setdefault(u,dict(side=f))
            continue
        person=people.get(u)
        if not person or person['side']!=f:continue
        if k=='start':
            if 'second' not in person:
                person['second']=(s,m)
                if 'learned' in person:person['returned']=True
            continue
        if v=='talent-joined':
            if (person.get('second')==(s,m) and person.get('clicked')==s and
                    x=='direct' and 'returned' in person and 'study' not in person):
                person['direct']=True
            continue
        if 'second' in person or 'study' in person or m:continue
        if v=='talent-learned':person['learned']=True
        if v=='talent-shown' and 'learned' in person:person['shown']=True
        if 'shown' in person:
            if v=='talent-stage2':person['clicked']=s
            if v=='talent-study':person['study']=True
    def counts(side):
        group=[p for p in people.values() if not side or p['side']==side]
        return dict(won=len(group),**{key:sum(key in p for p in group) for key in
            ('learned','shown','clicked','direct','study','returned','second')})
    return {key:counts(side) for key,side in [('total',''),('horde','horde'),('alliance','alliance')]}

def progression(c, limits):
    """Credit first-stage matches to the start day, forge actions to their event day."""
    rows=c.execute("""WITH cohort AS (
        SELECT u,m,min(t) AS opened FROM net_events
        WHERE d BETWEEN ? AND ? AND k='start' AND v IN ('campaign','rapid') AND n=1
        GROUP BY u,m
    ), games AS (
        SELECT a.u,a.m,
          max(e.k='item' AND e.v='arrow' AND e.x='ally') AS used,
          max(e.k='enter' AND e.v='arrow-reminder') AS reminded,
          max(e.k='finish' AND e.v<>'surrender') AS finished,
          max(e.k='finish' AND e.v='win') AS won,
          max(e.k='finish' AND e.v='surrender') AS surrendered
        FROM cohort a JOIN net_events e ON e.u=a.u AND e.m=a.m
        GROUP BY a.u,a.m
    ) SELECT used,count(*) AS starts,count(distinct u) AS users,sum(reminded) AS reminded,
        sum(finished) AS finished,sum(won) AS won,sum(surrendered) AS surrendered
        FROM games GROUP BY used""",limits)
    arrows=[dict(r) for r in rows]
    buttons={'forge-result':'result','forge-deck':'deck','forge-max':'max','upgrade':'upgrade'}
    def empty():
        return dict(clicks=0,legacy=0,attempts=set(),paid=0,players=set(),cards=0,levels=0)
    forge={k:empty() for k in [*buttons.values(),'all']}
    offers=set()
    paid=set()
    rows=c.execute("""SELECT u,s,i,m,k,v,x,n FROM net_events WHERE d BETWEEN ? AND ? AND
        ((k='button' AND v IN ('forge-result','forge-deck','forge-max','upgrade')) OR
         (k='enter' AND v IN ('forge-paid','forge-offer'))) ORDER BY t,i""",limits)
    for u,s,i,m,k,v,x,n in rows:
        if v=='forge-offer':
            if m and 2<=n<=8:offers.add((u,m))
            continue
        if k=='button':
            for key in (buttons[v],'all'):
                if n==13:
                    forge[key]['clicks']+=1
                    forge[key]['attempts'].add(u)
                else:forge[key]['legacy']+=1
            continue
        hit=re.fullmatch(r'(result|deck|max|upgrade):([1-8])',x)
        if not hit or not 8<=n<=120:continue
        source,qty=hit[1],int(hit[2])
        if source in ('upgrade','max') and qty!=1:continue
        # The DB key (u,s,i) rejects transport retries. Settlement has one grant per match.
        if source=='result':
            if not m or (u,m) in paid or qty<2:continue
            paid.add((u,m))
        for key in (source,'all'):
            a=forge[key]
            a['paid']+=1
            a['players'].add(u)
            a['cards']+=qty
            a['levels']+=n
    for a in forge.values():
        a['users']=len(a.pop('players'))
        a['click_users']=len(a.pop('attempts'))
        total=a.pop('levels')
        a['mean']=round(total/(8*a['paid']),3) if a['paid'] else None
    return dict(arrows=arrows,forge=forge,offers=len(offers),offer_users=len({u for u,m in offers}))

def report(span=7, uid='', offset=0, clock=None):
    ms=clock or now()
    today=day(ms)
    since=day(ms-(span-1)*DAY)
    with open_db(readonly=True) as c:
        c.execute('BEGIN')
        report_views(c)
        def get(sql,args=()):
            return [dict(r) for r in c.execute(sql,args)]
        limits=(since,today)
        where=' FROM net_events WHERE d BETWEEN ? AND ? '
        if uid:
            if not re.fullmatch('[0-9a-f]{20}',uid):raise ValueError
            return {'day':today,'since':since,'ts':ms,'events':get('SELECT t,s,m,p,k,v,x,n,f'+where+' AND u=? AND k<>"time" ORDER BY t DESC,i DESC LIMIT 251 OFFSET ?',(*limits,uid,offset)),
                'sessions':get("""SELECT s,min(t) a,max(t) b,sum(CASE WHEN k='time' THEN n ELSE 0 END) active,
                  sum(k='start') starts,sum(k='finish') finished"""+where+' AND u=? GROUP BY s ORDER BY a DESC LIMIT 120',(*limits,uid))}
        metric="""count(distinct u) users,count(distinct s) visits,count(distinct case when k='start' then u end) players,
           coalesce(sum(k='start'),0) starts,coalesce(sum(k='finish'),0) games,
           coalesce(sum(k='finish' and v='win'),0) wins,coalesce(sum(k='finish' and v='surrender'),0) surrenders,
           coalesce(sum(case when k='time' then n else 0 end),0) active,
           coalesce(sum(case when k='time' and v='battle' then n else 0 end),0) fighting,
           coalesce(sum(case when k='finish' then n else 0 end),0) duration"""
        daily=get('SELECT d,'+metric+where+'GROUP BY d ORDER BY d DESC',limits)
        # A visitor may interact and start on different visits or dates. Count the
        # intersection at each grain before dividing, including on paginated reports.
        def engagement(group):
            return get("""WITH by_visitor AS (
                SELECT """ + group + """ AS day,u,max(k='button') tapped,max(k='start') started
                FROM net_events WHERE d BETWEEN ? AND ? AND k IN ('button','start') GROUP BY day,u
            ) SELECT day, sum(tapped) interactive, sum(tapped*started) interactive_players
                FROM by_visitor GROUP BY day""",limits)
        totals=get('SELECT '+metric+where,limits)[0]
        for rows, dimension in [([totals],'NULL'),(daily,'d')]:
            counts={v['day']:v for v in engagement(dimension)}
            for row in rows:
                item=counts.get(row.get('d'),{})
                row.update(interactive=item.get('interactive',0),interactive_players=item.get('interactive_players',0))
        # Unmatched events must not invent a first visit. Keep original first dates
        # older than the retained history for returning visitors.
        cohorts=get("""WITH active AS (SELECT DISTINCT d,u FROM net_events WHERE d BETWEEN ? AND ?),
             arrivals AS (SELECT e.u,CASE WHEN v.first<(SELECT min(d) FROM main.events)
                      THEN v.first ELSE min(e.d) END first
                 FROM net_events e JOIN visitors v ON v.u=e.u GROUP BY e.u)
             SELECT first d,count(distinct arrivals.u) fresh,"""+
             ','.join(f"count(distinct case when active.d=date(first,'+{n} days') then arrivals.u end) r{n}" for n in [1,3,7,14,30])+
             """ FROM arrivals LEFT JOIN active ON active.u=arrivals.u WHERE first BETWEEN ? AND ? GROUP BY first ORDER BY first DESC""",limits*2)
        for cohort in cohorts:
            age=(dt.date.fromisoformat(today)-dt.date.fromisoformat(cohort['d'])).days
            for n in (1,3,7,14,30):
                if age<n:cohort['r'+str(n)]=None
        # Use the last submitted option for each match, including a changed rating.
        votes=get("""WITH rated AS (SELECT u,m,v,row_number() over(partition by u,m order by t desc,i desc) rn
          FROM net_events WHERE k='vote' AND d BETWEEN ? AND ?)
          SELECT r.v,count(*) total,count(distinct r.u) users FROM rated r
          WHERE rn=1 AND EXISTS(SELECT 1 FROM net_events e WHERE e.m=r.m AND e.u=r.u AND e.k='finish') GROUP BY r.v ORDER BY total DESC""",limits)
        modes=get("""SELECT a.v,a.x,a.f,a.n,count(*) starts,count(b.u) games,sum(CASE WHEN b.v='win' THEN 1 ELSE 0 END) wins,
              sum(CASE WHEN b.v='surrender' THEN 1 ELSE 0 END) surrenders,round(avg(b.n),1) duration
              FROM net_events a LEFT JOIN net_events b ON a.m=b.m AND a.u=b.u AND b.k='finish'
              WHERE a.k='start' AND a.d BETWEEN ? AND ? GROUP BY a.v,a.x,a.f,a.n ORDER BY starts DESC""",limits)
        # Match on both browser and match. The opening marker travels with start,
        # so old clients are never treated as zero-friction v2 sessions.
        openings=get("""WITH sessions AS (
          SELECT a.u,a.m,a.f,
            max(CASE WHEN a.v='rapid' THEN 2 WHEN e.k='opening' AND e.v='v2' THEN 1 ELSE 0 END) version,
            min(CASE WHEN e.k='deploy' AND e.x='ally' THEN e.n END) first_ms,
            min(CASE WHEN e.k='breach' AND e.x='ally' THEN e.n END) tower_ms,
            max(e.k='finish') ended,
            max(e.k='finish' AND e.v='surrender') gave_up,
            max(e.k='finish' AND e.v='win') won,
            max(CASE WHEN e.k='finish' AND e.v='win' THEN e.n END) win_sec,
            max(e.k='leave') left_page,
            max(e.k='button' AND e.v='double') clicked,
            max(e.k='reward' AND e.v='double') paid_out,
            max(e.k='vote') voted,
            min(CASE WHEN e.k='no_elixir' THEN e.n END) short_ms,
            min(CASE WHEN e.k='hand_only' THEN e.n END) hand_ms,
            min(CASE WHEN e.k='bad_zone' THEN e.n END) bad_ms
          FROM net_events a JOIN net_events e ON e.m=a.m AND e.u=a.u AND e.m<>''
          WHERE a.k='start' AND a.v IN ('campaign','rapid') AND a.n=1 AND a.d BETWEEN ? AND ?
          GROUP BY a.u,a.m,a.f)
          SELECT version,f,count(*) starts,count(distinct u) players,
            count(first_ms) deployed, count(CASE WHEN first_ms<=10000 THEN 1 END) within10,
            round(avg(first_ms)/1000,1) first_sec,
            sum(ended-gave_up) finished,sum(gave_up) surrender,sum(won) wins,
            round(avg(win_sec),1) win_sec,
            sum((1-ended)*left_page) departed,sum((1-ended)*(1-left_page)) unknown,
            sum(clicked) clicked,sum(paid_out) rewarded,sum(voted) voted,
            count(tower_ms) towers,round(avg(tower_ms)/1000,1) tower_sec,
            count(CASE WHEN short_ms<=coalesce(first_ms,86400000) THEN 1 END) no_elixir,
            count(CASE WHEN bad_ms<=coalesce(first_ms,86400000) THEN 1 END) bad_zone,
            count(CASE WHEN hand_ms<=coalesce(first_ms,86400000) THEN 1 END) hand_only
          FROM sessions GROUP BY version,f ORDER BY version DESC,f""",limits)
        risks=get("""SELECT k,v,count(*) total,count(distinct u) users,count(distinct m) games """+where+
          """ AND k IN ('no_elixir','bad_zone','hand_only','reward') GROUP BY k,v ORDER BY total DESC""",limits)
        samples=get("""WITH deployed AS (
            SELECT DISTINCT a.u,a.m,a.v mode,e.v card,b.v outcome
            FROM net_events a JOIN net_events e ON e.u=a.u AND e.m=a.m AND e.m<>''
            JOIN net_events b ON b.u=a.u AND b.m=a.m AND b.k='finish'
            WHERE a.k='start' AND a.d BETWEEN ? AND ? AND b.v<>'surrender'
              AND e.k='deploy' AND e.x='ally')
          SELECT mode,card,count(*) games,count(distinct u) players,sum(outcome='win') wins
          FROM deployed GROUP BY mode,card ORDER BY games DESC,mode,card""",limits)
        # Cohort by offer day. Attribute the origin from the source campaign,
        # never from the target alone (a stage-one win also targets stage two).
        groups=get("""WITH offers AS (
          SELECT o.u,o.s,o.m,o.n,min(o.i) seq,
            max(a.t>=?1 AND o.t>=?1 AND a.n>=2 AND o.n>=2) current
          FROM net_events o JOIN net_events a ON a.u=o.u AND a.s=o.s AND a.m=o.m
            AND a.k='start' AND a.v='campaign' AND a.i<o.i
          JOIN net_events f ON f.u=o.u AND f.s=o.s AND f.m=o.m
            AND f.k='finish' AND f.v!='surrender' AND f.i>a.i
          WHERE o.k='pace_offer' AND o.d BETWEEN ? AND ? AND a.n>0 AND a.n%5<>0
            AND o.n=a.n+(f.v='win') GROUP BY o.u,o.s,o.m,o.n
        ), clicks AS (
          SELECT o.*,(SELECT min(b.i) FROM net_events b
            WHERE b.u=o.u AND b.s=o.s AND b.m=o.m AND b.i>o.seq
              AND b.k='button' AND b.v='try-rapid') click_seq FROM offers o
        ), responses AS (
          SELECT o.*,(SELECT j.m FROM net_events j JOIN net_events a
              ON a.u=j.u AND a.s=j.s AND a.m=j.m AND a.k='start' AND a.v='rapid'
              AND a.n=o.n AND a.i>o.click_seq AND a.i<j.i
            WHERE j.u=o.u AND j.s=o.s AND j.m<>o.m AND j.k='pace_join' AND j.n=o.n
              AND NOT EXISTS (SELECT 1 FROM net_events other WHERE other.u=o.u
                AND other.s=o.s AND other.k='start' AND other.i>o.seq AND other.i<a.i)
            ORDER BY j.i LIMIT 1) joined FROM clicks o
        ) SELECT current,count(*) offers,count(click_seq) clicks,count(joined) starts,
           count(CASE WHEN EXISTS(SELECT 1 FROM net_events f WHERE f.u=r.u AND f.s=r.s
             AND f.m=r.joined AND f.k='finish' AND f.v!='surrender') THEN 1 END) finishes
          FROM responses r GROUP BY current""",(INVITE_CUTOVER,*limits))
        keys=('offers','clicks','starts','finishes')
        invites={k:sum(g[k] for g in groups) for k in keys}
        current={k:sum(g[k] for g in groups if g['current']) for k in keys}
        pvp=get("""WITH seats AS (
            SELECT u,m,max(CASE WHEN k='start' AND v='pvp' THEN 1 ELSE 0 END) joined,
              max(CASE WHEN k='button' AND v='pvp-rtt' AND n>0 THEN n END) rtt,
              max(CASE WHEN k='finish' THEN v END) result
            FROM net_events WHERE d BETWEEN ? AND ? AND m<>'' GROUP BY u,m
          ) SELECT count(DISTINCT u) players,count(*) seats,count(result) finished,
            count(CASE WHEN result='win' THEN 1 END) wins,
            count(CASE WHEN result IN ('loss','surrender') THEN 1 END) losses,
            count(CASE WHEN result='draw' THEN 1 END) draws,round(avg(rtt),1) rtt
            FROM seats WHERE joined=1""",limits)[0]
        # Intent exists before a match id. Use the same deduplicated, probe-free
        # view and date limits, without joining clicks to seats or inferring visits.
        pvp.update(get("""SELECT
            count(DISTINCT CASE WHEN v='pvp-open' THEN u END) lobby_users,
            count(CASE WHEN v='pvp-open' THEN 1 END) lobby_opens,
            count(CASE WHEN v='pvp-room' THEN 1 END) room_clicks,
            count(CASE WHEN v='pvp-match' THEN 1 END) match_clicks,
            count(CASE WHEN v='pvp-queue-next' THEN 1 END) queue_next_clicks,
            count(CASE WHEN v='pvp-bg' THEN 1 END) bg_clicks,
            count(CASE WHEN v='pvp-warmup' THEN 1 END) warmup_clicks,
            count(CASE WHEN v='pvp-replay' THEN 1 END) replay_opens
            FROM net_events WHERE d BETWEEN ? AND ? AND k='button' AND v LIKE 'pvp-%'""",limits)[0])
        # Practice uses button events only. Never create a synthetic match or
        # count a real opponent arriving in the middle of practice as a loss.
        instructors=get("""SELECT
            count(DISTINCT CASE WHEN v='pvp-bot-start' THEN u END) players,
            count(CASE WHEN v='pvp-bot-start' THEN 1 END) seats,
            count(CASE WHEN v IN ('pvp-bot-win','pvp-bot-loss','pvp-bot-draw') THEN 1 END) finished,
            count(CASE WHEN v='pvp-bot-win' THEN 1 END) wins,
            count(CASE WHEN v='pvp-bot-loss' THEN 1 END) losses,
            count(CASE WHEN v='pvp-bot-draw' THEN 1 END) draws,
            count(CASE WHEN v='pvp-bot-preempt' THEN 1 END) preempted,
            count(CASE WHEN v='pvp-bot-rematch' THEN 1 END) rematches
            FROM net_events WHERE d BETWEEN ? AND ? AND k='button' AND v LIKE 'pvp-bot-%'""",limits)[0]
        sources,devices=attribution(c,limits)
        return dict(sources=sources,devices=devices,pvp=pvp,instructors=instructors,bad_zone_compare=bad_zone_comparison(c,limits),talent_return=talent_return(c,limits),
          incentives=incentive_funnel(c,limits),progression=progression(c,limits),
          invites=invites,invites_since=current,invite_cutover=INVITE_CUTOVER,samples=samples,openings=openings,risks=risks,day=today,since=since,ts=ms,daily=daily,cohorts=cohorts,votes=votes,modes=modes,
          totals=totals,quality=quality_counts(c,limits),
          players=get("""SELECT u,min(t) a,max(t) b,count(distinct s) visits,sum(k='start') starts,sum(k='finish') games,
           sum(k='finish' and v='win') wins,sum(k='button') taps,sum(k='skill' AND x='ally') skills,
           sum(CASE WHEN k='time' THEN n ELSE 0 END) active"""+where+'GROUP BY u ORDER BY b DESC LIMIT 101 OFFSET ?',(*limits,offset)),
          actions=get("""SELECT v,x,p,count(*) total,count(distinct u) users"""+where+""" AND k='button' GROUP BY v,x,p ORDER BY total DESC""",limits),
          units=get("""SELECT k,v,x,count(*) total,count(distinct u) users,count(distinct nullif(m,'')) games"""+where+
            """ AND k IN ('deploy','skill','demo','item','summon','revive','detonate','charge','dash') GROUP BY k,v,x ORDER BY total DESC""",limits))

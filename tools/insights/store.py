"""First-party aggregate and per-browser reporting, no account or request-header logs."""
import datetime as dt
import hashlib, json, os, re, sqlite3, time
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(os.environ.get('AF_STATE','/var/lib/azeroth-frontlines-stats'))
RUNTIME = Path(os.environ.get('AF_RUN','/run/azeroth-frontlines-stats'))
DB = ROOT / 'activity.sqlite3'
ZONE = dt.timezone(dt.timedelta(hours=8))
DAY = 86400000
hexid = re.compile('[0-9a-f]{32}')
field = re.compile('[a-zA-Z0-9._:-]{0,40}')
COMBAT = set('skill deploy summon revive detonate charge dash'.split())
KINDS = COMBAT | set('enter exit hide resume button start finish demo item vote leave time'.split())
VOTES = set('close fun stuck easy hard lag'.split())
MODES = set('campaign practice sigils banners arena boss chess'.split())
def day(ms):
    return dt.datetime.fromtimestamp(ms/1000, ZONE).date().isoformat()
def now():
    return int(time.time()*1000)
def alias(s):
    return hashlib.sha256(s.encode('ascii')).hexdigest()[:20]

@contextmanager
def open_db():
    c=sqlite3.connect(DB,timeout=5)
    c.row_factory=sqlite3.Row
    try:
        with c: yield c
    finally: c.close()

def init():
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
        if (k in COMBAT or k=='demo') and not re.fullmatch(r'[12](?:0[1-9]|[1-4][0-9]|50)',v):raise ValueError
        if (k in COMBAT or k=='item') and x not in ('ally','enemy'):raise ValueError
        if k=='item' and v not in ('left','right','frost','rider','spring','arrow'):raise ValueError
        if k=='vote' and v not in VOTES:raise ValueError
        if k=='start' and v not in MODES:raise ValueError
        if k=='finish' and v not in ('surrender','win','loss','draw'):raise ValueError
        if k=='time' and (v not in ('battle','browse') or n>20000):raise ValueError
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
def report(span=7, uid='', offset=0, clock=None):
    ms=clock or now()
    today=day(ms)
    since=day(ms-(span-1)*DAY)
    with open_db() as c:
        c.execute('BEGIN')
        def get(sql,args=()):
            return [dict(r) for r in c.execute(sql,args)]
        limits=(since,today)
        where=' FROM events WHERE d BETWEEN ? AND ? '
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
        cohorts=get("""WITH active AS (SELECT DISTINCT d,u FROM events WHERE d BETWEEN ? AND ?)
             SELECT first d,count(distinct visitors.u) fresh,"""+
             ','.join(f"count(distinct case when active.d=date(first,'+{n} days') then visitors.u end) r{n}" for n in [1,3,7,14,30])+
             """ FROM visitors LEFT JOIN active ON active.u=visitors.u WHERE first BETWEEN ? AND ? GROUP BY first ORDER BY first DESC""",limits*2)
        for cohort in cohorts:
            age=(dt.date.fromisoformat(today)-dt.date.fromisoformat(cohort['d'])).days
            for n in (1,3,7,14,30):
                if age<n:cohort['r'+str(n)]=None
        # Use the last submitted option for each match, including a changed rating.
        votes=get("""WITH rated AS (SELECT u,m,v,row_number() over(partition by u,m order by t desc,i desc) rn
          FROM events WHERE k='vote' AND d BETWEEN ? AND ?)
          SELECT r.v,count(*) total,count(distinct r.u) users FROM rated r
          WHERE rn=1 AND EXISTS(SELECT 1 FROM events e WHERE e.m=r.m AND e.u=r.u AND e.k='finish') GROUP BY r.v ORDER BY total DESC""",limits)
        modes=get("""SELECT a.v,a.x,a.f,a.n,count(*) starts,count(b.u) games,sum(CASE WHEN b.v='win' THEN 1 ELSE 0 END) wins,
              sum(CASE WHEN b.v='surrender' THEN 1 ELSE 0 END) surrenders,round(avg(b.n),1) duration
              FROM events a LEFT JOIN events b ON a.m=b.m AND a.u=b.u AND b.k='finish'
              WHERE a.k='start' AND a.d BETWEEN ? AND ? GROUP BY a.v,a.x,a.f,a.n ORDER BY starts DESC""",limits)
        return dict(day=today,since=since,ts=ms,daily=daily,cohorts=cohorts,votes=votes,modes=modes,
          totals=get('SELECT '+metric+where,limits)[0],
          players=get("""SELECT u,min(t) a,max(t) b,count(distinct s) visits,sum(k='start') starts,sum(k='finish') games,
           sum(k='finish' and v='win') wins,sum(k='button') taps,sum(k='skill' AND x='ally') skills,
           sum(CASE WHEN k='time' THEN n ELSE 0 END) active"""+where+'GROUP BY u ORDER BY b DESC LIMIT 101 OFFSET ?',(*limits,offset)),
          actions=get("""SELECT v,x,p,count(*) total,count(distinct u) users"""+where+""" AND k='button' GROUP BY v,x,p ORDER BY total DESC""",limits),
          units=get("""SELECT k,v,x,count(*) total,count(distinct u) users,count(distinct nullif(m,'')) games"""+where+
            """ AND k IN ('deploy','skill','demo','item','summon','revive','detonate','charge','dash') GROUP BY k,v,x ORDER BY total DESC""",limits))

'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {once} = require('node:events');
const {createHash} = require('node:crypto');
const {chromium} = require('playwright');
const {probePage} = require('./probe.cjs');

const out = path.resolve(process.env.AF_QA_OUT || 'artifacts/qa', 'v53');
const shots = path.join(out, 'shots');
fs.mkdirSync(shots, {recursive:true});
const key = 'azeroth.frontlines.v4';
const start = Date.parse('2026-12-22T23:54:00+08:00');
const halfHour = 1_800_000;
const supply = '.supplies > .update-pill', dispatch = '.dispatch > .update-pill';
const views = [];
function veteran() {
  return {faction:'alliance', factionChosen:true, firstStep:'done', levelScale:15, loginDays:8,
    introMatches:2, muted:true, arenaPoints:12345, talentPoints:236, dispatchSeenDate:'2026-12-22',
    alliance:{stage:100, wins:103, matches:110, starterBondGranted:true, deck:[245,240,226,244,246,201,203,206]},
    horde:{stage:23, wins:22, matches:30, starterBondGranted:true, deck:[135,134,101,104,136,114,143,122]}};
}

// Swap only the served HTML. Both immutable entry scripts remain available.
// The second script records its own URL after running the production entry.
const dist = path.resolve(process.env.AF_V53_DIST || 'dist');
const html = fs.readFileSync(path.join(dist,'index.html'),'utf8');
const boot = html.match(/assets\/index-[\w-]+\.js/)[0];
const script = fs.readFileSync(path.join(dist,boot),'utf8') + '\n;window.executedEntry=import.meta.url;';
const live = 'assets/index-' + createHash('sha256').update(script).digest('hex').slice(0,12) + '.js';
assert.notEqual(boot, live);
const mime = {'.js':'application/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png',
  '.svg':'image/svg+xml','.mp3':'audio/mpeg','.woff2':'font/woff2'};
async function withSite(run) {
  const site = {updated:false, requests:[]};
  const web = http.createServer((req,res)=>{
    const leaf = new URL(req.url,'http://localhost').pathname.slice(1);
    if (!leaf) {
      const entry = site.updated ? live : boot;
      const type = req.headers['sec-fetch-dest']==='document' ? 'document' : 'probe';
      site.requests.push({type, entry, cookie:!!req.headers.cookie});
      return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'})
        .end(html.replace(boot,entry));
    }
    if (leaf==='pvp') return res.writeHead(200,{'Content-Type':'application/json'})
      .end(JSON.stringify({online:0,waiting:0,playing:0}));
    if (leaf===live) return res.writeHead(200,{'Content-Type':mime['.js']}).end(script);
    const file = path.resolve(dist,leaf);
    if (!file.startsWith(dist+path.sep+'assets'+path.sep) || !fs.statSync(file,{throwIfNoEntry:false})?.isFile())
      return res.writeHead(404).end();
    res.setHeader('Content-Type',mime[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  web.listen(0,'127.0.0.1');
  await once(web,'listening');
  site.url = 'http://127.0.0.1:'+web.address().port+'/';
  try { await run(site); }
  finally { web.close(); web.closeAllConnections(); }
}

async function seed(page, data=veteran()) {
  await page.addInitScript(([key,data])=>{
    if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(data));
    const record = event=>sessionStorage.setItem('sequence', (sessionStorage.getItem('sequence') || '')+event);
    window.addEventListener('click',e=>{
      if (e.isTrusted && e.target.closest('.update-pill')) record('click ');
    },true);
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k,v) {
      set.call(this,k,v);
      if (this===localStorage && k===key && sessionStorage.getItem('sequence')==='click ') record('save ');
    };
    window.addEventListener('pagehide',()=>record('leave'));
  },[key,data]);
}
const booted = p=>p.locator('#boot-splash').waitFor({state:'hidden'});
const wake = (p, event='visibilitychange')=>p.evaluate(event=>{
  if (event==='pageshow') window.dispatchEvent(new PageTransitionEvent(event,{persisted:true}));
  else document.dispatchEvent(new Event(event));
},event);
const readSave = p=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);

async function geometry(page) {
  const result = await page.evaluate(async()=>{
    await document.fonts.ready;
    await document.querySelector('.feature .paint img').decode();
    await new Promise(requestAnimationFrame);
    const rect = el=>{
      const {y,height,bottom} = el.getBoundingClientRect();
      return {y,height,bottom};
    };
    return {
      layers:[...document.querySelectorAll('.arena-column > *')].map(e=>e.classList[0]),
      net:rect(document.querySelector('.net-entry')),
      column:[...document.querySelectorAll('.arena-column, .arena-column *')].map(rect),
      scroll:document.querySelector('.page').scrollTop,
    };
  });
  assert.deepEqual(result.layers,['feature','bond-guide','net-entry','modes']);
  assert.equal(result.scroll,0);
  return result;
}

async function inspect(page, selector) {
  const result = await page.locator(selector).evaluate(el=>{
    const {x,y,width:w,height:h} = el.getBoundingClientRect();
    const hits = [[.5,.5],[.1,.5],[.9,.5],[.5,.15],[.5,.85]].map(([a,b])=>
      el.contains(document.elementFromPoint(x+w*a,y+h*b)));
    const overflow = [...document.querySelectorAll('html,.page,.supplies,.dispatch,.dispatch button,.update-pill,.update-pill *')]
      .filter(e=>e.scrollWidth>e.clientWidth || (e.matches('button,.dispatch') && e.scrollHeight>e.clientHeight))
      .map(e=>[e.className,e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight]);
    const overlaps = [...el.parentNode.children].filter(e=>{
      const r=e.getBoundingClientRect();
      return e!==el && Math.min(x+w,r.right)>Math.max(x,r.left) && Math.min(y+h,r.bottom)>Math.max(y,r.top);
    }).map(e=>e.className);
    return {x,y,w,h,hits,overflow,overlaps,visible:x>=0 && y>=0 && x+w<=innerWidth && y+h<=innerHeight,
      text:el.innerText,previous:el.previousElementSibling.tagName, next:el.nextElementSibling.className};
  });
  assert(result.visible && result.hits.every(Boolean),JSON.stringify(result));
  assert.deepEqual(result.overflow,[]);
  assert.deepEqual(result.overlaps,[]);
  if (selector===supply) {
    assert.match(result.next,/dispatch-entry/);
    assert.match(result.text,/发现线上新版本/);
  } else {
    assert.equal(result.previous,'HEADER');
    assert.match(result.text,/新版本已上线/);
  }
  return result;
}

function options(width,height) {
  const touch=width<900;
  return {viewport:{width,height},hasTouch:touch,isMobile:touch,timezoneId:'Asia/Shanghai',reducedMotion:'reduce'};
}
async function reference(browser,width,height) {
  if (!process.env.AF_V53_BASELINE) return;
  const {mountCandidate,fixtureURL} = require('./probe.cjs');
  const page = await probePage(browser,options(width,height));
  try {
    const verify = await mountCandidate(page,process.env.AF_V53_BASELINE);
    await seed(page);
    await page.clock.setFixedTime(new Date(start-4*halfHour));
    await page.goto(fixtureURL);
    await booted(page);
    const result = await geometry(page);
    await page.screenshot({path:path.join(shots,width+'x'+height+'-v52.png')});
    await verify();
    return result;
  } finally { await page.context().close(); }
}

async function check(browser,site,width,height,crossDay,baseline) {
  const tag = width+'x'+height+'-'+(crossDay?'dispatch':'supply');
  const p = await probePage(browser,options(width,height));
  p.setDefaultTimeout(30000);
  const errors = [], files = [];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('response',r=>{ if (r.status()>=400) errors.push(r.url()); });
  await p.route('**/*',r=>{
    if (r.request().url().startsWith(site.url)) return r.continue();
    errors.push('non-local request'); return r.abort();
  });
  const shot = async name=>{
    const file = tag+'-'+name+'.png';
    await p.screenshot({path:path.join(shots,file),animations:'disabled'});
    files.push(file);
  };
  const time = crossDay ? start : start-4*halfHour;
  const clock = offset=>p.clock.setFixedTime(new Date(time+offset));
  const selector = crossDay ? dispatch : supply;
  const button = p.locator(selector);
  const requests = site.requests = [];
  site.updated = false;
  try {
    await seed(p);
    await clock(0);
    await p.goto(site.url);
    await booted(p);
    const prior = await readSave(p);
    assert.equal(prior.alliance.deck.length,8);
    assert.equal(prior.horde.deck.length,8);
    const before = await geometry(p);
    if (baseline) assert.deepEqual(before,baseline);
    await shot('before');
    assert.equal(await p.locator('.update-pill').count(),0);
    await p.evaluate(()=>{ document.cookie='qa=local; SameSite=Strict'; });
    site.updated = true;
    await clock(crossDay ? 5*60*1000 : halfHour-1);
    await wake(p);
    await wake(p,'pageshow');
    assert.equal(requests.length,1);
    if (crossDay) {
      await clock(6*60*1000);
      await p.locator('.modal.dispatch').waitFor();
    } else {
      await p.locator('.feature [data-action=launch]').focus();
      await clock(halfHour);
      await wake(p);
    }
    await button.waitFor();
    const ready = await geometry(p);
    await shot('ready');
    assert.deepEqual(ready,before,tag+' arena changed');
    assert.equal(await p.locator(supply).count(),1);
    assert.equal(await p.locator(dispatch).count(),Number(crossDay));
    const focused = await p.evaluate(()=>document.activeElement.dataset.action);
    assert.equal(focused,crossDay?'close':'launch');
    if (!crossDay) await button.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await shot('target');
    const target = await inspect(p,selector);
    const now = crossDay ? 6*60*1000 : halfHour;
    await clock(now+halfHour);
    await wake(p,'pageshow');
    const saved = await readSave(p);
    for (const faction of ['horde','alliance']) {
      assert.equal(saved[faction].stage,prior[faction].stage);
      assert.deepEqual(saved[faction].deck,prior[faction].deck);
    }
    assert.equal(saved.arenaPoints,prior.arenaPoints);
    assert.deepEqual(requests.map(r=>r.type),['document','probe']);
    assert.equal(requests[1].cookie,false);
    assert.equal(requests[1].entry,live);
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Page.enable');
    const navigation = [];
    cdp.on('Page.frameRequestedNavigation',e=>navigation.push(e.reason));
    if (width<900) await button.tap();
    else await button.click();
    await p.waitForFunction(url=>window.executedEntry===url,site.url+live);
    await p.locator('.hub').waitFor();
    await booted(p);
    const reload = await p.evaluate(()=>({
      entry:window.executedEntry, sequence:sessionStorage.getItem('sequence'),
      optOut:localStorage.getItem('af.stats.choice'),
    }));
    assert.equal(reload.entry,site.url+live);
    assert.equal(reload.sequence,'click save leave');
    reload.navigation = navigation;
    assert.deepEqual(navigation,['reload']);
    assert.equal(reload.optOut,'off');
    assert.equal(requests[2].cookie,true);
    assert.deepEqual(await readSave(p),saved,'entire v4 save after reload');
    await shot('reloaded');
    await clock(now+2*halfHour);
    await Promise.all([p.waitForResponse(r=>r.url()===site.url && r.request().resourceType()==='fetch'),
      wake(p,'pageshow')]);
    await p.evaluate(()=>new Promise(requestAnimationFrame));
    assert.equal(await p.locator('.update-pill').count(),0);
    assert.deepEqual(requests.map(r=>r.type),['document','probe','document','probe']);
    assert.deepEqual(errors,[]);
    views.push({tag,before,ready,baseline,target,focused,requests,reload,files,
      save:{arenaPoints:saved.arenaPoints,alliance:saved.alliance.deck,horde:saved.horde.deck,
        stages:[saved.alliance.stage,saved.horde.stage],fullEquality:true}});
    console.log('PASS',tag,'net bottom',ready.net.bottom,'delta',ready.net.bottom-before.net.bottom,
      'reload',live,'full v4 save');
  } catch (e) {
    await shot('failure').catch(()=>{});
    console.error(tag,requests,errors);
    throw e;
  } finally { await p.context().close(); }
}

// Hold the lazy lobby import to expose the netOpening window, then use a real
// loopback queue, including its minimized state. Only count page probes.
async function busyChecks(browser) {
  assert(!process.env.AF_PVP_URL && !process.env.AF_PVP_DIST, 'local PvP only');
  const {withServer,client,report} = require('./v39-pvp-ui.cjs');
  const checks = [];
  await withServer(async home=>{
    const c = await client(browser,home,{size:[1440,900],clients:{}},'idle',veteran());
    const p = c.page;
    const fixed = offset=>p.clock.setFixedTime(new Date(start-4*halfHour+offset));
    let probes = 0;
    p.on('request',r=>{ if (r.resourceType()==='fetch' && r.url()===home.href) probes++; });
    async function blocked(state) {
      await wake(p);
      await wake(p,'pageshow');
      await p.evaluate(()=>new Promise(requestAnimationFrame));
      assert.equal(probes,0,state);
      assert.equal(await p.locator('.update-pill').count(),0,state);
      checks.push({state,probes});
    }
    try {
      await fixed(0);
      await c.enter();
      await fixed(halfHour);
      await p.locator('.intel-matrix').click();
      await blocked('other dialog');
      await p.keyboard.press('Escape');
      const held = Promise.withResolvers();
      const requested = p.waitForRequest(/\/PvpLobby-[\w-]+\.js$/);
      await p.route(/\/PvpLobby-[\w-]+\.js$/,async r=>{ await held.promise; await r.fallback(); });
      await p.locator('[data-pvp=open]').click();
      await requested;
      try { await blocked('netOpening'); } finally { held.resolve(); }
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.pvp()?.connected);
      await blocked('net');
      await c.press('match');
      await c.press('continue');
      await blocked('queue');
      await c.press('minimize');
      await p.locator('.net-bg-queue').waitFor();
      await blocked('background queue');
      await c.press('cancel');
      await p.waitForFunction(()=>!window.__AZEROTH_DEBUG__.pvp());
      await p.locator('.feature [data-action=launch]').click();
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
      await blocked('battle');
      await fixed(5*halfHour);
      await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).date==='2026-12-23',key);
      await blocked('battle across midnight');
      assert.equal(await p.locator('.modal').count(),0);
      assert((await p.evaluate(()=>window.__AZEROTH_DEBUG__.getState())).battle);
    } finally { await c.finish(); }
    assert.deepEqual(report.errors,[]);
  });
  fs.writeFileSync(path.join(out,'blocked.json'),JSON.stringify(checks,null,2));
  console.log('PASS zero probes and zero pills:',checks.map(c=>c.state).join(', '));
}

async function onboarding(browser,site) {
  for (const [firstStep,selector] of [['choose','.hall'],['red','.muster']]) {
    const p = await probePage(browser,options(390,844));
    try {
      site.updated=false;
      site.requests=[];
      await seed(p,{firstStep,factionChosen:firstStep!=='choose',faction:'alliance',muted:true});
      await p.clock.setFixedTime(new Date(start));
      await p.goto(site.url);
      await booted(p);
      await p.locator(selector).waitFor();
      site.updated=true;
      await p.clock.setFixedTime(new Date(start+halfHour));
      await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).date==='2026-12-23',key);
      await wake(p);
      await wake(p,'pageshow');
      assert.equal(await p.locator('.modal,.update-pill').count(),0);
      assert.deepEqual(site.requests.map(r=>r.type),['document']);
      console.log('PASS',firstStep,'no probe across midnight');
    } finally { await p.context().close(); }
  }
}

(async()=>{
  const b = await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--use-gl=angle']});
  try {
    await withSite(async site=>{
      await onboarding(b,site);
      for (const [width,height] of [[1440,900],[390,844],[360,740],[844,390]]) {
        const baseline = await reference(b,width,height);
        for (const crossDay of [false,true]) await check(b,site,width,height,crossDay,baseline);
      }
    });
    await busyChecks(b);
  } finally {
    fs.writeFileSync(path.join(out,'views.json'),JSON.stringify({browser:b.version(),boot,live,views},null,2));
    await b.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});

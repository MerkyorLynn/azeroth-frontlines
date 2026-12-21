'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {probePage, mountCandidate, fixtureURL, fixtureOrigin, fixtureBundle} = require('./probe.cjs');
const root = path.resolve(process.env.AF_QA_OUT || 'artifacts/qa','v50');
const shots = path.resolve(process.env.AF_V50_SHOTS || path.join(root,'shots'));
fs.mkdirSync(shots,{recursive:true});
fs.mkdirSync(root,{recursive:true});
const key = 'azeroth.frontlines.v4';
const date = '2026-12-22'; // Tuesday, alliance duty
const veteran = (stage, other=2, stars=0) => ({
  loginDays:6, factionChosen:true, faction:'horde', firstStep:'done', levelScale:15,
  introMatches:2, muted:true, deployTaught:true, arrowTaught:true, bounties:{[date]:stars},
  horde:{stage,wins:stage-1,starterBondGranted:true,deck:[135,134,101,104,136,114,143,122]},
  alliance:{stage:other,wins:1}
});
const geometry = [];
async function viewport(browser, game, width, height) {
  const tag = width+'x'+height, touch = width < 900;
  const page = await probePage(browser, {offline:true,viewport:{width,height},hasTouch:touch,isMobile:touch,
    timezoneId:'Asia/Shanghai', reducedMotion:'reduce'});
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  page.setDefaultTimeout(7000);
  const verify = await mountCandidate(page);
  const fixed = day => page.clock.setFixedTime(new Date(day+'T08:30:00Z'));
  const state = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
  const save = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)),key);
  const wait = () => page.locator('#boot-splash').waitFor({state:'hidden'});
  const action = (name, parent='') => page.locator(parent+' [data-action="'+name+'"]').first();
  const press = el => touch ? el.tap() : el.click();
  const click = (name, parent) => press(action(name,parent));
  async function load(data, query='') {
    await page.evaluate(([k,d]) => localStorage.setItem(k,JSON.stringify(d)),[key,data]);
    await page.goto(fixtureURL+query);
    await wait();
  }
  async function settle(win=true) {
    await page.evaluate(w => window.__AZEROTH_DEBUG__.forceSettleBattle(w),win);
    await page.locator('.outcome').waitFor();
    assert(await page.locator('.dispatch-strip').count() <= 1);
  }
  async function stage(n, win=true) {
    await page.evaluate(stage => window.__AZEROTH_DEBUG__.startBattle({mode:'campaign',stage,seed:50,ai:false}),n);
    await settle(win);
  }
  async function shot(scene, selector, scroll) {
    if (scroll) await page.locator(scroll).evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    });
    const rects = await page.locator(selector).evaluateAll(nodes => nodes.map(el => {
      const {left:x,top:y,width:w,height:h} = el.getBoundingClientRect();
      const ok = w>0 && h>0 && x>=-1 && y>=-1 && x+w<=innerWidth+1 && y+h<=innerHeight+1 &&
        [[.5,.5],[.12,.5],[.88,.5],[.5,.18],[.5,.82]].every(([a,b]) =>
          el.contains(document.elementFromPoint(x+w*a,y+h*b)));
      return {id:el.dataset.action || el.className,x,y,w,h,ok};
    }));
    const overflow = await page.evaluate(() => [document.documentElement,...document.querySelectorAll(
      '.muster,.page,.modal,.outcome-scroll,.dispatch-strip,.dispatch-entry,.dispatch section,.dispatch button'
    )].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.scrollWidth,el.clientWidth]));
    await page.screenshot({path:path.join(shots,tag+'-'+scene+'.png'),animations:'disabled'});
    geometry.push({tag,scene,rects,overflow});
    assert(rects.length && rects.every(r=>r.ok),tag+' '+scene+' '+JSON.stringify(rects));
    assert.deepEqual(overflow,[],tag+' '+scene+' overflow '+JSON.stringify(overflow));
  }
  const strip = name => shot(name,'.dispatch-strip button,.outcome .actions button','.dispatch-strip');
  try {
    await fixed(date);
    await page.goto(fixtureURL+'?hall=1');
    await wait();
    await press(page.locator('[data-action=choose-faction][data-value=horde]'));
    assert.match(await page.locator('.dispatch-intro').innerText(),/双阵营 108.*吉安娜.*免费借阵/);
    assert.equal((await state()).modal,'');
    await press(page.locator('.starter-option').nth(1));
    assert(await page.locator('.sortie-nudge[data-action=guide-sortie]').count());
    assert.equal(await action('guide-sortie').evaluate(el=>getComputedStyle(el).animationName),'none');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await click('pace');
    assert.equal(await action('guide-sortie').evaluate(el=>getComputedStyle(el).animationName),'sortie-glow');
    await page.emulateMedia({reducedMotion:'reduce'});
    await shot('intro','.dispatch-intro,.starter-option,[data-action=guide-sortie],[data-action=pace]');
    await click('guide-sortie');
    assert.equal((await state()).battle.stage,1);
    await settle();
    await strip('first');
    await click('dispatch','.dispatch-strip');
    await shot('welcome','.dispatch button');
    await click('dispatch-close');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.action),'dispatch');
    await click('again','.outcome');
    assert.equal((await state()).battle.stage,2);
    await settle();
    await strip('second');
    await click('dispatch-duty');
    assert.equal((await state()).battle.mode,'bounty');
    assert.deepEqual((await state()).battle.opening[0],game.dutyDeck(244,'alliance'));
    await settle();
    await click('home');
    assert.equal((await state()).modal,'');
    assert.equal((await save()).loginDays,1);
    await stage(1,false);
    await click('dispatch-switch','.dispatch-strip');
    assert.equal((await state()).faction,'horde');
    assert.equal((await state()).modal,'');
    console.log('PASS',tag,'first day, motion, focus, stages 1-2 and duty');

    await load(veteran(13,2,1));
    assert.equal((await state()).modal,'dispatch');
    assert.equal((await save()).dispatchSeenDate,date);
    await shot('return','.dispatch button');
    await page.keyboard.press('Escape');
    assert.equal((await state()).modal,'');
    await page.reload();
    await wait();
    assert.equal((await state()).modal,'');
    assert.equal(await page.locator('.dispatch-entry.unread').count(),0);
    assert.match(await action('dispatch').innerText(),/可直通第 9 关/);
    await shot('hub','.dispatch-entry','.dispatch-entry');
    await click('dispatch');
    await click('dispatch-duty');
    assert.equal((await state()).faction,'alliance');
    assert.equal((await state()).battle.mode,'bounty');
    await settle();
    assert.equal((await save()).bounties[date],2);
    for (const [stage,target] of [[6,5],[13,9]]) {
      await load(veteran(stage));
      await click('dispatch-switch-leap');
      const s = await state(), d = await save();
      assert.equal(s.modal,'');
      assert.equal(s.faction,'alliance');
      assert.equal(s.stage,target);
      assert.equal(d.horde.stage,stage);
      assert(d.alliance.starterBondGranted);
      await shot('leap-'+target,'.feature [data-action=launch]');
    }
    await load(veteran(15));
    await click('dispatch-close');
    await stage(15);
    await strip('stage-15');
    await click('dispatch-switch-leap');
    assert.equal((await state()).stage,9);
    assert.equal((await state()).faction,'alliance');
    assert.equal((await save()).horde.stage,16);

    const index = game.championIndex(date), ghost = game.CHAMPION_GHOSTS[index];
    const duel = async () => {
      await click('dispatch-champion');
      await page.locator('.duel .map-label').filter({hasText:ghost.name}).waitFor();
      assert.deepEqual((await state()).battle.opening[1],ghost.deck);
      assert((await page.locator('.map-label').innerText()).includes(ghost.name));
    };
    await load(veteran(14,6,1));
    await duel();
    await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle.phase==='combat');
    await shot('champion','.duel [data-action=exit]');
    await settle();
    assert.equal((await save()).championsCleared,1<<index);
    await stage(14);
    assert.equal(await page.locator('.dispatch-strip').count(),0);
    await load(veteran(14,6,1));
    await click('dispatch-close');
    await stage(14);
    await strip('champion-offer');
    await duel();

    await fixed('2026-12-20');
    await load(veteran(6));
    assert.match(await page.locator('.dispatch').innerText(),/周日六神集结盛典[\s\S]*\+30.*\+6/);
    await shot('sunday','.dispatch button');
    await click('dispatch-duty','.dispatch');
    assert.equal(await page.locator('.duty-picks button').count(),6);
    await click('close');
    if (width === 390) {
      await fixed(date);
      await load(veteran(7),'?autostart=1&stage=7');
      assert.equal((await state()).modal,'');
      assert.equal((await save()).dispatchSeenDate,'');
      await settle();
      await strip('weekday-offer');
      await click('dispatch-duty');
      assert.equal((await state()).battle.mode,'bounty');
      await load(veteran(7));
      await click('dispatch-close');
      for (const n of [5,6,7,8,9,10,11,12,13,14,15]) {
        await stage(n);
        const a = [6,8,10,12,15].includes(n) ? 'dispatch-switch-leap' : 'dispatch-duty';
        assert.equal(await page.locator('.dispatch-strip button').getAttribute('data-action'),a);
      }
      await stage(15,false);
      assert.equal(await page.locator('.dispatch-strip').count(),0);
      await load(veteran(7));
      await page.mouse.click(2,2);
      assert.equal((await state()).modal,'');
      await click('dispatch');
      await page.keyboard.press('Escape');
      await fixed('2026-12-23');
      await page.locator('.dispatch').waitFor();
      assert.equal((await save()).dispatchSeenDate,'2026-12-23');
    }
    await verify();
    assert.deepEqual(errors,[]);
    console.log('PASS',tag,'daily auto, reload, duty tiers, leaps, stage 15, champion, Sunday');
  } catch (error) {
    await page.screenshot({path:path.join(root,tag+'-failure.png')});
    throw error;
  } finally {
    await page.context().close();
  }
}

// The in-memory fixture is the only origin on which this test enables metrics.
async function exposure(browser) {
  const page = await probePage(browser,{offline:true,reducedMotion:'reduce'});
  const base = fixtureOrigin+'/azeroth-frontlines/';
  const dist = path.resolve('dist');
  await page.addInitScript(([k,d])=>localStorage.setItem(k,JSON.stringify(d)),[key,veteran(8)]);
  await page.route('**/*',route=>{
    const url = route.request().url();
    if (!url.startsWith(base)) return route.abort();
    const leaf = new URL(url).pathname.slice('/azeroth-frontlines/'.length) || 'index.html';
    if (leaf === 'events') return route.fulfill({status:204});
    if (leaf !== 'index.html' && !leaf.startsWith('assets/')) return route.abort();
    const file = path.resolve(dist,leaf);
    if (!file.startsWith(dist+path.sep)) return route.abort();
    if (/^assets\/index-.*\.js$/.test(leaf))
      return route.fulfill({contentType:'application/javascript',body:fixtureBundle(url,fs.readFileSync(file,'utf8'))});
    return route.fulfill({path:file});
  });
  try {
    await page.goto(base);
    await page.locator('[data-action=dispatch-close]').click();
    const rows = await page.evaluate(()=>{
      window.dispatchEvent(new PageTransitionEvent('pagehide'));
      return JSON.parse(sessionStorage.getItem('af.stats.pending')).flatMap(b=>b.rows.map(r=>[r[2],r[3],r[5]]));
    });
    assert.deepEqual(rows[0],['enter','dispatch','dispatch']);
    assert(rows.some(([k,v,p])=>k==='button' && v==='dispatch-close' && p==='dispatch'));
    console.log('PASS isolated dispatch session header and click attribution');
  } finally { await page.context().close(); }
}

// A real, disposable loopback socket. Never opt into a public queue.
async function online(browser) {
  assert(!process.env.AF_PVP_URL && !process.env.AF_PVP_DIST);
  const {client,withServer,report} = require('./v39-pvp-ui.cjs');
  const cwd = process.cwd();
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'v50-loopback-'));
  try {
    if (!fs.existsSync('dist-pvp/server.mjs')) {
      require('esbuild').buildSync({entryPoints:['tools/pvp/server.mjs'],bundle:true,platform:'node',target:'node20',
        format:'esm',outfile:path.join(tmp,'dist-pvp/server.mjs'),
        banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);"}});
      process.chdir(tmp);
    }
    await withServer(async home=>{
      const c = await client(browser,home,{size:[390,844],clients:{}},'dispatch',veteran(15));
      try {
        await c.enter();
        await c.page.locator('.dispatch [data-action=dispatch-champion]').tap();
        await c.page.waitForFunction(()=>{
          const api = window.__AZEROTH_DEBUG__, p = api.pvp();
          return p?.connected && p.background && p.phase==='queue' && api.getState().battle?.phase==='combat';
        });
        await c.page.screenshot({path:path.join(shots,'390x844-online.png')});
        await c.press('cancel');
        await c.page.waitForFunction(()=>!window.__AZEROTH_DEBUG__.pvp());
        assert(await c.page.locator('.duel').count());
        assert.equal(c.stats.opened,1);
      } finally { await c.finish(); }
    });
    assert.deepEqual(report.errors,[]);
    console.log('PASS loopback dispatch duel, live flag and withdrawal');
  } finally {
    process.chdir(cwd);
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}

(async()=>{
  const {game} = await import('./v49-fixture.mjs');
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,
    args:['--use-gl=angle','--disable-background-networking']});
  console.log('Chromium',browser.version());
  try {
    await exposure(browser);
    await online(browser);
    for (const [w,h] of [[320,568],[390,844],[844,390],[1360,860]]) await viewport(browser,game,w,h);
    console.log('PASS V50',geometry.length,'screens,',geometry.flatMap(v=>v.rects).length,'targets');
  } finally {
    fs.writeFileSync(path.join(root,'geometry.json'),JSON.stringify(geometry,null,2));
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});

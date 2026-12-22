'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {probePage,mountCandidate,fixtureURL,fixtureOrigin} = require('./probe.cjs');

const out = path.resolve(process.env.AF_QA_OUT || 'artifacts/qa','v52');
const shots = path.join(out,'shots');
fs.mkdirSync(shots,{recursive:true});
const date = '2026-12-22', key = 'azeroth.frontlines.v4';
const views = [];
const replays = JSON.parse(fs.readFileSync(path.join(out,'replays.json'),'utf8'));
function veteran(stage,stars=1) {
  const deck = replays[stage]?.deck ?? [245,240,226,244,246,201,203,206];
  const cards = Object.fromEntries(deck.map(id=>[id,{owned:true,level:15,mask:4095}]));
  return {levelScale:15,matchVariant:replays[stage]?.seed ?? 0,faction:'alliance',firstStep:'done',factionChosen:true,loginDays:7,
    dispatchSeenDate:date,bounties:{[date]:stars},arenaPoints:12345,talentPoints:236,
    introMatches:2,muted:true,skyArrowCount:3,arrowTaught:true,deployTaught:true,championsCleared:0,
    alliance:{stage,matches:110,wins:103,rating:25,starterBondGranted:true,deck,cards,command:262143},
    horde:{stage:1,wins:0}};
}

async function check(browser,width,height) {
  const tag = width+'x'+height, touch = width<900;
  const p = await probePage(browser,{offline:true,viewport:{width,height},isMobile:touch,
    hasTouch:touch,timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  p.setDefaultTimeout(10000);
  const errors = [], scenes = [];
  let collection = false;
  p.on('pageerror',e=>errors.push(e.message));
  const verify = await mountCandidate(p);
  // Same isolated controller access as V51. The build on disk remains untouched.
  await p.route(/\/assets\/index-[^/]+\.js$/,route=>{
    const url = new URL(route.request().url());
    assert.equal(url.origin,fixtureOrigin);
    const file = path.join('dist','assets',path.basename(url.pathname));
    let body = fs.readFileSync(file,'utf8').replace(/fireSkyArrow:\(\)=>([\w$]+)\?\.sim\.fireSkyArrow\(\)/,
      'inspect:fn=>fn($1),$&');
    assert(body.includes('inspect:fn=>fn('));
    if (collection) {
      // Construct the same PlayerStore with unlockAll=false for this response only.
      const start = /(querySelector\("#app"\),[\w$]+=new [\w$]+)(?=,)/;
      assert(start.test(body));
      body = body.replace(start,'$1(undefined,undefined,false)');
    }
    return route.fulfill({contentType:'application/javascript',body});
  });
  const el = selector=>p.locator(selector);
  const click = selector=>touch ? el(selector).tap() : el(selector).click();
  const state = ()=>p.evaluate(()=>window.__AZEROTH_DEBUG__.getState());
  const saved = ()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  async function load(data) {
    await p.evaluate(([k,v])=>localStorage.setItem(k,JSON.stringify(v)),[key,data]);
    await p.goto(fixtureURL);
    await el('#boot-splash').waitFor({state:'hidden'});
    await el('.feature').waitFor();
  }
  async function shot(name,selectors) {
    if (name.startsWith('supply')) {
      await el('html.has-frames').waitFor();
      await p.evaluate(()=>Promise.all([...document.querySelectorAll('.grid-cards img')].slice(0,5).map(e=>e.decode())));
    }
    await p.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll('.feature .paint img')].map(e=>e.decode()));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    const file = tag+'-'+name+'.png';
    const result = await p.evaluate(selectors=>{
      const rects = selectors.map(selector=>{
        const node = document.querySelector(selector);
        if (!node) throw Error('missing '+selector);
        const {left:x,top:y,width:w,height:h} = node.getBoundingClientRect();
        const ok = w>0 && h>0 && x>=-1 && y>=-1 && x+w<=innerWidth+1 && y+h<=innerHeight+1 &&
          [[.5,.5],[.12,.5],[.88,.5],[.5,.15],[.5,.85]].every(([a,b])=>
            node.contains(document.elementFromPoint(x+w*a,y+h*b)));
        return {selector,x,y,w,h,ok,text:node.innerText};
      });
      const overflow = [document.documentElement,...document.querySelectorAll(
        '.page,.modal,.outcome-scroll,.milestone,.arena-column,.feature,.rival-intel,.law-tag,.dispatch-strip,.cross-supply-banner,.veteran-honor'
      )].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.scrollWidth,e.clientWidth]);
      const overlap = rects.flatMap((r,i)=>rects.slice(i+1).filter(b=>
        Math.min(r.x+r.w,b.x+b.w)-Math.max(r.x,b.x)>1 &&
        Math.min(r.y+r.h,b.y+b.h)-Math.max(r.y,b.y)>1).map(b=>[r.selector,b.selector]));
      return {rects,overflow,overlap};
    },selectors);
    await p.screenshot({path:path.join(shots,file),animations:'disabled'});
    scenes.push({file,...result});
    assert(result.rects.every(r=>r.ok),file+' '+JSON.stringify(result.rects.filter(r=>!r.ok)));
    assert.deepEqual(result.overflow,[],file);
    assert.deepEqual(result.overlap,[],file);
  }

  try {
    await p.clock.setFixedTime(new Date(date+'T08:30:00Z'));
    await p.goto(fixtureURL);
    for (const [stage,map,asset,law,tip] of [
      [93,'边境前线','twin-bridges','风暴航线','20%'],
      [100,'冰冠王座','icecrown','双桥夺印争霸','22、64、100'],
    ]) {
      await load(veteran(stage));
      assert.deepEqual(await el('.arena-column > *').evaluateAll(es=>es.map(e=>e.classList[0])),
        ['feature','bond-guide','net-entry','modes']);
      assert.equal(await el('.feature h1').innerText(),'第 '+stage+' 关 · '+map);
      assert((await el('.feature .paint img').getAttribute('src')).endsWith('/'+asset+'.webp'));
      const badge = el('.feature .rival-intel .law-tag');
      assert.equal(await badge.innerText(),'⚡ '+law);
      assert((await badge.getAttribute('title')).includes(tip));
      if (stage===100) assert.match(await el('.rival-intel small').innerText(),/百关诸神大考/);
      await shot('hub-'+stage,['.feature h1','.law-tag','.rival-intel small','.intel-matrix',
        '.feature [data-action=launch]','.net-entry','.expedition-title > span']);
    }
    await click('.records-btn');
    assert.match(await el('.veteran-honor').innerText(),/远征霸主[\s\S]*再积 108 荣耀晋升【六神共主】/);
    let cleared100;
    const shop = 'nav [data-value=honorShop]';
    await click(shop);
    const banner = '.cross-supply-banner';
    assert.match(await el(banner).innerText(),/共享军需库.*12345 竞技点与 236 天赋点跨阵营通用[\s\S]*切换部落直通第 9 关/);
    await shot('supply',[banner+' strong',banner+' button']);
    await click(banner+' [data-action=dispatch-switch-leap]');
    const switched = await state();
    assert.deepEqual([switched.faction,switched.stage,switched.tab,switched.arenaPoints,switched.talentPoints],
      ['horde',9,'honorShop',12345,236]);
    assert.equal((await saved()).horde.stage,9);
    assert.equal(await el(banner).count(),0);
    assert(await el('.honorShop .grid-cards').isVisible());
    await load({...veteran(100),arenaPoints:219});
    await click(shop);
    assert.equal(await el(banner).count(),0);

    for (const [stage,action,text] of [
      [99,'dispatch-switch-leap',/部落55 张新牌.*共享当前.*竞技点与天赋.*第 9 关/],
      [100,'dispatch-champion',/巅峰守擂台已破 0\/6.*今日守擂冠军/],
      [101,'launch',/天梯竞技当前 25 杯.*1500 杯冰冠王座/],
      [105,'dispatch-duty',/今日值班/],
    ]) {
      await load(veteran(stage,stage===105?0:1));
      // Pause automatic frames after the real button handler, before the first tick.
      await p.evaluate(()=>window.addEventListener('click',()=>
        window.__AZEROTH_DEBUG__.inspect(c=>cancelAnimationFrame(c.frame)),{once:true}));
      await click('.feature [data-action=launch]');
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
      const battle = (await state()).battle;
      assert.equal(battle.stage,stage);
      if (stage===100) {
        assert.equal(battle.arenaId,'icecrown');
        assert.equal(battle.sigils.next,22);
      }
      const replay = replays[stage];
      assert.deepEqual(battle.opening,[replay.deck,replay.enemy]);
      assert.equal(battle.elapsed,0);
      const r = await p.evaluate(({frames,orders})=>window.__AZEROTH_DEBUG__.inspect(c=>{
        const sim = c.sim;
        let next = 0;
        for (let frame=0;frame<frames;frame++) {
          if (sim.result) throw Error('early settlement '+frame);
          while (orders[next]?.[0]===frame) {
            const [,slot,x,z] = orders[next++];
            if (!(slot===undefined ? sim.fireSkyArrow() : sim.deploy(slot,x,z))) throw Error('order '+frame);
          }
          sim.tick(1/30);
        }
        if (!sim.result || next!==orders.length) throw Error('incomplete replay');
        c.settle(sim.result.victory);
        return sim.result;
      }),replay);
      assert(r.victory);
      assert.deepEqual(r.crowns,replay.crowns);
      assert.deepEqual(r.sigils,replay.sigils);
      assert.equal(r.reason,replay.reason);
      await el('.outcome').waitFor();
      assert.equal(await el('.dispatch-strip').count(),1);
      assert.match(await el('.dispatch-strip strong').innerText(),text);
      const target = '.dispatch-strip button';
      assert.equal(await el(target).getAttribute('data-action'),action);
      if (stage===100 || stage===105) {
        const badge = el('.outcome .milestone');
        const title = stage===100 ? /百关诸神大考首通礼袋.*碎片 \+45.*天赋 \+18.*竞技点 \+400/ :
          /第 105 关巅峰统领首通.*碎片 \+15.*天赋 \+8.*竞技点 \+150/;
        assert.match(await badge.textContent(),title);
        const receipt = await saved();
        assert.deepEqual(receipt.history[0].milestone,r.milestone);
        if (stage===100) cleared100 = receipt;
        assert.equal(await badge.evaluate(e=>getComputedStyle(e).color),'rgb(255, 236, 179)');
        await shot('reward-'+stage,['.outcome .milestone','.outcome .income']);
      } else assert.equal(await el('.milestone').count(),0);
      await el('.dispatch-strip').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
      await shot('dispatch-'+stage,['.dispatch-strip strong',target]);
      if (stage===105) continue;
      if (stage===101) assert.equal(await el(target).getAttribute('data-value'),'arena');
      await click(target);
      if (stage===99) {
        const after = await state();
        assert.deepEqual([after.faction,after.stage,after.tab],['horde',9,'battle']);
      } else {
        const mode = stage===100 ? 'practice' : 'arena';
        await p.waitForFunction(m=>window.__AZEROTH_DEBUG__.getState().battle?.mode===m,mode);
      }
    }
    await load(cleared100);
    await click('.records-btn');
    assert.match(await el('.veteran-honor').innerText(),/远征霸主[\s\S]*再积 106 荣耀晋升【六神共主】/);
    assert.match(await el('.records-layout .milestone').textContent(),/百关诸神大考首通礼袋/);
    await shot('rank',['.veteran-honor strong','.veteran-honor > small','.veteran-honor button']);
    collection = true;
    const roster = veteran(105);
    roster.alliance.cards = cleared100.alliance.cards;
    roster.horde.stage = 5;
    roster.arenaPoints = 220;
    await load(roster);
    await click(shop);
    assert.match(await el(banner).innerText(),/220 竞技点可直接解锁.*另一阵营卡牌/);
    await shot('supply-collection',[banner+' strong',banner+' button']);
    const ordinary = el(banner+' [data-action=dispatch-switch]');
    if (touch) await ordinary.tap();
    else await ordinary.press('Enter');
    const other = await state();
    assert.deepEqual([other.tab,other.faction,other.stage,other.arenaPoints,other.talentPoints],
      ['honorShop','horde',5,220,236]);
    assert(other.owned.length<55 && await el(banner).count()===0);
    await verify();
    assert.deepEqual(errors,[]);
    console.log('PASS',tag,scenes.length,'screens, physical targets and routes');
    views.push({tag,scenes});
  } catch (e) {
    await p.screenshot({path:path.join(out,tag+'-failure.png')});
    throw e;
  } finally {
    await p.context().close();
  }
}

(async()=>{
  const b = await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--use-gl=angle']});
  try {
    for (const [w,h] of [[1440,900],[390,844],[360,740],[844,390]]) await check(b,w,h);
    fs.writeFileSync(path.join(out,'views.json'),JSON.stringify({browser:b.version(),views},null,2));
  } finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

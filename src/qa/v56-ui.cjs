'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {probePage,fixtureOrigin,fixtureURL,mountCandidate} = require('./probe.cjs');

const out = path.resolve(process.env.AF_QA_OUT || 'artifacts/qa','v56');
const shots = path.join(out,'shots');
fs.mkdirSync(shots,{recursive:true});
const report = {passed:false,views:[],errors:[]};
const sizes = [[360,640],[390,844],[1024,576],[1120,630],[1440,900]];

// Observe calls at the entry of metrics.attempt, before the opt-out check.
// The actual opt-out, network guards and built files stay intact.
async function watchAttempts(page) {
  await page.addInitScript(()=>{window.attempts=[]});
  await page.route(/\/assets\/index-[^/]+\.js$/, route=>{
    const url = new URL(route.request().url());
    assert.equal(url.origin,fixtureOrigin);
    const source = fs.readFileSync(path.join('dist','assets',path.basename(url.pathname)),'utf8');
    const method = /\battempt\([\w$]+,[\w$]+,[\w$]+,[\w$]+=""\)\{/g;
    assert.equal(source.match(method)?.length,1);
    return route.fulfill({contentType:'application/javascript',
      body:source.replace(method,'$&window.attempts.push([...arguments]);')});
  });
}

function layout() {
  const q = s=>document.querySelector(s);
  const rect = node=>node.getBoundingClientRect();
  const scroll = q('.outcome-scroll'), footer = q('.outcome > .actions');
  const card = q('.next-up'), cta = q('.next-up button'), home = footer.querySelector('[data-action=home]');
  const frame = rect(scroll), bar = rect(footer), errors = [];
  const hit = (el,r)=>el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  const box = el=>{const {x,y,width,height} = rect(el); return {x,y,width,height}};
  if (scroll.scrollTop || frame.bottom>bar.top+0.5 || bar.bottom>innerHeight || bar.left<0 || bar.right>innerWidth)
    errors.push('scroll/footer bounds');
  for (const el of [document.documentElement,scroll,footer,...document.querySelectorAll('.outcome-overview,.next-up,.dispatch-strip')])
    if (el.scrollWidth>el.clientWidth) errors.push(el.className+' horizontal overflow');
  for (const el of footer.querySelectorAll('button')) {
    const r = rect(el);
    if (r.width<44 || r.height<44 || !hit(el,r)) errors.push('footer '+el.dataset.action);
  }
  if (cta) {
    const r = rect(cta), css = getComputedStyle(card);
    const full = card.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    if (r.top<frame.top || r.bottom>frame.bottom || r.bottom>bar.top || r.top<0 || r.bottom>innerHeight ||
        r.height<48 || Math.abs(full-r.width)>1 || !hit(cta,r)) errors.push('next action above fold');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches && cta.getAnimations().length) errors.push('motion');
  }
  const controls = [...document.querySelectorAll('.outcome button,.outcome summary')].filter(el=>el.checkVisibility() && rect(el).width);
  for (const [i,el] of controls.entries()) {
    const r = rect(el);
    if (r.left<0 || r.right>innerWidth || el.scrollWidth>el.clientWidth+1) errors.push(el.outerHTML.slice(0,75)+' width');
    if (card && scroll.contains(el) && r.top<frame.bottom && r.bottom>frame.bottom+0.5)
      errors.push('partially clipped '+el.textContent);
    if (card && innerWidth===1024 && scroll.contains(el) && r.bottom>frame.bottom+0.5)
      errors.push('below fold at 1024 '+el.textContent);
    for (const other of controls.slice(i+1)) {
      if (scroll.contains(el)!==scroll.contains(other)) continue;
      const b = rect(other);
      if (Math.min(r.right,b.right)-Math.max(r.left,b.left)>0.5 && Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>0.5)
        errors.push('overlap '+el.textContent+' / '+other.textContent);
    }
  }
  const dispatch = q('.dispatch-strip');
  if (card && dispatch && rect(dispatch).bottom>frame.bottom)
    errors.push('dispatch below fold');
  return {errors,scroll:box(scroll),scrollHeight:scroll.scrollHeight,footer:box(footer),
    home:box(home),cta:cta && box(cta),dispatch:dispatch && box(dispatch)};
}

function reachControls() {
  const scroll = document.querySelector('.outcome-scroll'), frame = scroll.getBoundingClientRect();
  const errors = [];
  const closed = [...scroll.querySelectorAll('details:not([open])')];
  for (const d of closed) d.open = true;
  for (const el of scroll.querySelectorAll('button,summary')) {
    if (!el.checkVisibility() || !el.getClientRects().length) continue;
    el.scrollIntoView({block:'center',behavior:'instant'});
    const r = el.getBoundingClientRect();
    if (r.top<frame.top-1 || r.bottom>frame.bottom+1 ||
        !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))) errors.push(el.textContent);
  }
  for (const d of closed) d.open = false;
  scroll.scrollTop = 0;
  return errors;
}

async function viewport(browser,width,height) {
  const tag = width+'x'+height, mobile = width<820, reduced = width!==1024;
  const faction = [390,1120].includes(width)?'alliance':'horde';
  const view = {tag,faction,reduced,shots:[],results:{},drops:[]};
  report.views.push(view);
  const page = await probePage(browser,{offline:true,viewport:{width,height},deviceScaleFactor:2,
    isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai',reducedMotion:reduced?'reduce':'no-preference'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>report.errors.push([tag,e.message]));
  page.on('console',m=>{if (m.type()==='error') report.errors.push([tag,m.text()])});
  const verify = await mountCandidate(page);
  await watchAttempts(page);
  const state = ()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.getState());
  const press = el=>mobile ? el.tap() : el.click();
  const action = name=>page.locator('[data-action="'+name+'"]');
  const battle = stage=>page.waitForFunction(n=>{
    const b = window.__AZEROTH_DEBUG__.getState().battle;
    return b?.stage===n && b.phase==='combat';
  },stage);
  async function shot(scene) {
    const file = tag+'-'+scene+'.png';
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    const png = await page.screenshot({path:path.join(shots,file)});
    assert.equal(png.readUInt32BE(16),width*2);
    assert.equal(png.readUInt32BE(20),height*2);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),file+' overflow');
    view.shots.push(file);
  }
  async function win(scene,next) {
    await page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
    await page.locator('.outcome .actions').waitFor();
    await page.locator('.modal.result').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    await shot(scene);
    const info = view.results[scene] = await page.evaluate(layout);
    assert.deepEqual(info.errors,[],tag+' '+scene+' '+JSON.stringify(info));
    const card = page.locator('.outcome-summary + .next-up');
    const footer = page.locator('.outcome > .actions');
    assert.equal(await page.locator('.next-up').count(),Number(!!next));
    assert.equal(await footer.locator('[data-action=home]').innerText(),next?'稍后再玩':'返回大厅');
    if (next) {
      assert.equal(await footer.locator('.primary[data-action=again]').innerText(),'下一关');
      assert.equal(await card.locator('h3').innerText(),'第 '+next+' 关 · 边境前线');
      assert.equal(await card.locator('span').innerText(),'约 1 分钟');
      assert.match(await card.locator('p').innerText(),next===2?/第 5 关迎战首领/:/迎战.+率领的.+/);
      assert.equal(await card.locator('.primary[data-action=again]').innerText(),'⚔ 继续第 '+next+' 关 ›');
      assert.equal(await page.locator('.dispatch-strip').count(),1);
      if (next===2) {
        await page.locator('.dispatch-strip').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await shot('dispatch');
      }
    }
    info.unreachable = await page.evaluate(reachControls);
    assert.deepEqual(info.unreachable,[],scene);
  }
  async function enemyDrop(stage) {
    const before = (await state()).battle;
    assert.equal(before.stage,stage);
    assert(!before.rapid && before.towers.filter(t=>t.side===1).every(t=>t.hp>0));
    const slot = await page.evaluate(()=>{
      const api = window.__AZEROTH_DEBUG__, roster = api.getRoster(), b = api.getState().battle;
      return b.hand.findIndex(id=>roster.find(u=>u.id===id).elixirCost<=b.energy);
    });
    assert(slot>=0);
    const id = before.hand[slot], lane = faction==='horde'?-1:1;
    await press(page.locator('.hand [data-action=card][data-value="'+slot+'"]'));
    // Read the post-input state in the same event, before units move.
    await page.evaluate(()=>{
      window.attempts.length = 0;
      window.addEventListener('pointerup',()=>{
        const b = window.__AZEROTH_DEBUG__.getState().battle;
        window.drop = {units:b.units.filter(u=>u.faction===b.playerFaction),hand:b.hand,attempts:[...window.attempts],
          pulse:!!document.querySelector('.bridge-pulse'),toast:document.querySelector('#message.show')?.textContent};
      },{once:true});
    });
    const field = page.locator('#field'), box = await field.boundingBox();
    const x = box.x+box.width*(0.5+lane*0.22), y = box.y+box.height*0.32;
    if (mobile) await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
    const drop = await page.evaluate(()=>window.drop);
    view.drops.push({stage,id,lane,...drop});
    await shot(stage===1?'snap-1':'denied-4');
    assert.deepEqual(drop.attempts.map(([kind,unit,,x=''])=>[kind,unit,x]),
      [['bad_zone',id,stage===1?'snap':'']]);
    if (stage===1) {
      const deployed = drop.units.filter(u=>u.id===id);
      assert(deployed.length && deployed.every(u=>Math.sign(u.x)===lane && u.z>1.6 && u.z<1.81),JSON.stringify(drop));
      const center = deployed.reduce((sum,u)=>sum+u.x,0)/deployed.length;
      assert(Math.abs(center-lane*4.2)<0.02,JSON.stringify(drop));
      assert.equal(drop.pulse,!reduced);
      assert.equal(drop.toast,'已就近部署到我方桥头');
      assert.notDeepEqual(drop.hand,before.hand);
    } else {
      assert.deepEqual(drop.hand,before.hand);
      assert.equal(drop.pulse,false);
      assert.deepEqual(drop.units,[]);
    }
  }
  try {
    await page.goto(fixtureURL+'?hall=1');
    await page.locator('#boot-splash').waitFor({state:'hidden'});
    await action('choose-faction').first().waitFor();
    await shot('choose');
    await press(page.locator('[data-action=choose-faction][data-value='+faction+']'));
    await press(page.locator('.starter-option').nth(1));
    await shot('starter');
    await press(action('guide-sortie'));
    await battle(1);
    await shot('sortie');
    await enemyDrop(1);
    await page.locator('#message.show').waitFor({state:'hidden'});
    await win('win-1',2);
    for (const stage of [2,3]) {
      await press(page.locator('.next-up [data-action=again]'));
      await battle(stage);
      assert.equal((await state()).battle.stage,stage);
      await shot('battle-'+stage);
      await win('win-'+stage,stage===2?3:0);
    }
    await press(page.locator('.actions [data-action=again]'));
    await battle(4);
    await enemyDrop(4);
    await page.evaluate(()=>{
      const key = 'azeroth.frontlines.v4', data = JSON.parse(localStorage.getItem(key));
      Object.assign(data[data.faction],{stage:9,wins:8});
      Object.assign(data,{firstStep:'done',introMatches:8,deployTaught:true,arrowTaught:true});
      localStorage.setItem(key,JSON.stringify(data));
    });
    await page.goto(fixtureURL+'?hall=1');
    await page.locator('#boot-splash').waitFor({state:'hidden'});
    assert.equal((await state()).stage,9);
    await page.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({mode:'campaign',stage:1,ai:false,seed:56}));
    await battle(1);
    await shot('replay-1');
    await win('replay-win',0);
    assert.equal((await state()).stage,9);
    await press(page.locator('.actions [data-action=home]'));
    await verify();
    assert.deepEqual(report.errors,[]);
    console.log('PASS',tag,faction,view.shots.length,'DPR2 scenes, both drops, all results');
  } finally {
    await page.close();
  }
}

(async()=>{
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle','--mute-audio']});
  report.browser = browser.version();
  try {
    for (const [width,height] of sizes) await viewport(browser,width,height);
    assert.deepEqual(report.errors,[]);
    report.passed = true;
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out,'ui.json'),JSON.stringify(report,null,2));
  }
})().catch(e=>{console.error(e);process.exitCode=1});

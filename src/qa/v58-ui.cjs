'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { probePage, mountCandidate, fixtureURL } = require('./probe.cjs');
const { capture, sheet, measure } = require('./blink-probe.cjs');

const out = path.resolve(process.env.AF_V61_OUT || process.env.AF_V58_OUT || path.join(process.env.AF_QA_OUT || 'artifacts/qa', 'v58'));
fs.mkdirSync(out, { recursive: true });
const file = name => path.join(out, name);
const report = { passed: false, views: [], dispatch: [], plates: [], errors: [] };
const ids = [136,244,251,144,145,151];
const names = ['永歌冬幕','达拉然暖冬','龙眠冬幕','洛丹伦冬夜','冬幕夜穹','星穹冬宴'];
const saveKey = 'azeroth.frontlines.v4', key = 'azeroth.frontlines.winter.v1';
const action = (name, value) => '[data-action="' + name + '"]' + (value ? '[data-value="' + value + '"]' : '');
const click = (p,name,value) => p.locator(action(name,value)).click();
const shot = (p,name) => p.screenshot({path:file(name+'.png'),animations:'disabled'});

async function fixture(browser, width, height, dpr = 1, touch = false) {
  const p = await probePage(browser, { offline:true, viewport:{width,height}, deviceScaleFactor:dpr,
    hasTouch:touch, isMobile:touch, reducedMotion:'no-preference' });
  p.setDefaultTimeout(10000);
  p.on('pageerror', e => report.errors.push(e.message));
  p.on('console', m => {
    if (m.type() === 'error' || (m.type() === 'warning' && /shader|compile|linkProgram/i.test(m.text())))
      report.errors.push(m.text());
  });
  const isolated = await mountCandidate(p,process.env.AF_V58_DIST);
  await p.addInitScript(() => { window.__AZEROTH_ART_BLINK__ = 0; });
  return {p, isolated};
}

async function ready(p,id,form = 'winter',live = true) {
  await p.waitForFunction(({id,form,live}) => {
    const fig = document.querySelector('.masterwork');
    const img = fig?.querySelector('.art-window > img'), canvas = fig?.querySelector('.epoch-canvas');
    return fig?.dataset.portrait === String(id) && fig.dataset.form === form && img?.naturalWidth &&
      !fig.hasAttribute('aria-busy') && !fig.querySelector('.art-afterimage,[data-error]') &&
      (live ? fig.classList.contains('painted-ready') && canvas?.dataset.source === img.dataset.source : !canvas);
  },{id,form,live});
  if (form === 'winter') {
    assert.equal(await p.locator('.art-caption span').textContent(), names[ids.indexOf(id)]);
    assert.equal(await p.locator('.art-window > img').getAttribute('data-source'), './assets/winter/'+id+'.webp?v=59');
  }
}

async function pixels(browser) {
  const {p,isolated} = await fixture(browser,1344,1024,1.5);
  const { pupils } = await import('./v58-contract.mjs');
  await p.goto(fixtureURL+'?hall=1');
  await p.locator('.hall .art-link').click();
  const rows = [];
  for (const id of ids) {
    const key = id+3000;
    await p.locator('.masterwork .winter-pill').click();
    await p.locator('.winter-card[data-value="' + id + '"]').click();
    await ready(p,id);
    if (id === 145) {
      await shot(p,'3145_winter_gallery');
      continue;
    }
    const frames = [];
    for (const lid of [0,.55,1]) {
      const frame = await capture(p,lid,pupils[key]);
      assert.deepEqual(frame.size,[1024,1536]);
      if (frames.length) assert.deepEqual(frame.map,frames[0].map);
      frames.push(frame);
    }
    report.renderer = frames[0].renderer;
    const row = {title:key+' '+names[ids.indexOf(id)],images:frames.map(f=>f.png)};
    rows.push(row);
    await sheet(p,[row],4,file(key+'_winter_400.png'));
    const controls = { [key]: pupils[key].flatMap(([x,y])=>[[x,y-22],[x,y+24],[x-34,y-12],[x+34,y+12]]) };
    // Keep the far temple, brows, loose hair and cheek scales stationary.
    if (key===3251) controls[key].push([551,315],[578,277],[680,271],[675,326]);
    if (key===3151) controls[key].push([397,315],[499,325],[526,344]);
    const data = {key,canvas:frames[0].canvas,...measure(key,pupils[key],frames,controls)};
    report.plates.push(data);
    console.log(key,JSON.stringify(data.eyes),data.changed);
  }
  await sheet(p,rows,4,file('winter_5_blinks_400.png'));
  await p.locator('.masterwork .close').click();
  await isolated();
  await p.close();
}

const sizes = [[360,640],[390,844],[1024,576],[1120,630],[1440,900]];
async function settled(p) {
  await p.locator('#boot-splash').waitFor({state:'hidden'});
  await p.evaluate(()=>document.fonts.ready);
}

async function badge(p) {
  // Feed the actual update watcher a changed entry on the isolated origin.
  await p.route(new URL('/',fixtureURL).href, route=>route.fulfill({
    contentType:'text/html', body:'<script src="assets/index-wintertest.js"></script>',
  }));
  await p.evaluate(() => {
    Object.defineProperty(navigator,'onLine',{value:true,configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const pill = p.locator('.supplies .update-pill');
  await pill.waitFor();
  const box = await pill.boundingBox();
  await p.evaluate(() => {
    const gift = document.querySelector('.home > header .winter-pill');
    if (gift) gift.hidden = true;
  });
  assert.deepEqual(await pill.boundingBox(),box,'update badge moved');
  await p.evaluate(() => {
    const gift = document.querySelector('.home > header .winter-pill');
    if (gift) gift.hidden = false;
  });
  return box;
}

async function layout(p,selector) {
  const result = await p.locator(selector).evaluateAll(elements=>{
    const issues = [];
    const visible = elements.filter(el=>el.getClientRects().length);
    if (document.documentElement.scrollWidth>innerWidth) issues.push('document overflow');
    for (const el of visible) {
      const r = el.getBoundingClientRect();
      const name = el.dataset.action + ':' + el.dataset.value;
      if (r.left<0 || r.right>innerWidth || r.top<0 || r.bottom>innerHeight ||
          el.scrollWidth>el.clientWidth || el.scrollHeight>el.clientHeight)
        issues.push([name,'overflow',r.toJSON(),el.scrollWidth,el.scrollHeight]);
      for (const f of [.1,.5,.9])
        if (!el.contains(document.elementFromPoint(r.x+r.width*f,r.y+r.height/2))) issues.push([name,'covered']);
      for (const other of visible) {
        if (other === el) continue;
        const b = other.getBoundingClientRect();
        if (r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top)
          issues.push([name,'overlap',other.className]);
      }
    }
    return { count:visible.length,issues };
  });
  assert(result.count>0);
  assert.deepEqual(result.issues,[],selector+' '+JSON.stringify(result.issues));
  return result;
}

async function openLetter(p) {
  await p.locator('.winter-pill:visible').first().click();
  const modal = p.locator('.modal.winter-gift');
  await modal.evaluate(async el=>{
    await Promise.all([...el.querySelectorAll('img')].map(i=>i.decode()));
    await Promise.all(el.getAnimations().map(a=>a.finished));
  });
  assert.deepEqual(await modal.locator('.winter-card').evaluateAll(cards=>cards.map(c=>+c.dataset.value)),ids);
  assert.deepEqual(await modal.locator('small').allTextContents(),names);
  assert(await modal.evaluate(el=>[...el.querySelectorAll('img')].every(img=>
    img.naturalWidth===512 && img.naturalHeight===768 && img.src.endsWith('-card.webp?v=59'))));
  // Crown or horn tip through chin in the 512 × 768 card, above the name.
  const clipped = await modal.locator('.winter-card').evaluateAll(cards=>{
    const bounds = [[2,212],[16,215],[14,224],[40,205],[10,226],[40,255]];
    return cards.filter((card,i)=>{
      const img = card.querySelector('img'), box = img.getBoundingClientRect();
      const scale = Math.max(box.width/img.naturalWidth,box.height/img.naturalHeight);
      const y = parseFloat(getComputedStyle(img).objectPosition.split(' ')[1])/100;
      const crop = (img.naturalHeight*scale-box.height)*y;
      const [top,chin] = bounds[i];
      return !(top*scale >= crop && box.top+chin*scale-crop <= card.querySelector('b').getBoundingClientRect().top);
    }).map(card=>card.dataset.value);
  });
  assert.deepEqual(clipped,[],'winter portraits clipped or covered by text');
  const overflow = await modal.evaluate(el=>[el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight]);
  assert.deepEqual(overflow,[0,0],'letter overflow '+overflow);
  return layout(p,'.winter-gift button');
}

async function fresh(p,playIntro) {
  await p.goto(fixtureURL+'?hall=1');
  await settled(p);
  assert.equal(await p.locator('.modal,.winter-pill').count(),0);
  await click(p,'choose-faction','horde');
  await p.locator('.starter-option').first().waitFor();
  assert.equal(await p.locator('.modal,.winter-pill').count(),0);
  if (playIntro) {
    await p.locator('.starter-option').nth(1).click();
    const interruptions = p.locator('.winter-gift,.winter-pill,.dispatch,.winter-dispatch');
    for (const stage of [1,2]) {
      if (stage===1) await click(p,'guide-sortie');
      else await p.locator('.next-up [data-action=again]').click();
      await p.waitForFunction(n=>{
        const b = window.__AZEROTH_DEBUG__.getState().battle;
        return b?.stage===n && b.phase==='combat';
      },stage);
      assert.equal(await interruptions.count(),0);
      await p.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
      await p.locator('.outcome .next-up').waitFor();
      assert.equal(await interruptions.count(),0);
    }
  }
  assert.equal(await p.evaluate(key=>localStorage.getItem(key),key),null);
  const data = await p.evaluate(saveKey=>JSON.parse(localStorage.getItem(saveKey)),saveKey);
  Object.assign(data.horde,{stage:9,wins:8,matches:8,starterBondGranted:true,deck:[135,134,101,104,136,114,143,122]});
  Object.assign(data,{firstStep:'done',introMatches:8,deployTaught:true,arrowTaught:true,loginDays:1,
    muted:true,arenaPoints:12345,talentPoints:236,origins:[244]});
  await p.evaluate(([k,d])=>localStorage.setItem(k,JSON.stringify(d)),[saveKey,data]);
  return data;
}
const state = p => p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
const save = p => p.evaluate(k=>localStorage.getItem(k),saveKey);
const skin = (p,id) => p.evaluate(id=>document.documentElement.style.getPropertyValue('--skin-'+id),id);
async function equip(p,id) {
  const button = p.locator('.art-equip[data-era=winter]');
  assert.equal(await button.textContent(),'设为出战立绘');
  await button.click();
  assert(await button.isDisabled());
  assert((await state(p)).equipped.includes(id));
  assert((await skin(p,id)).includes('/assets/winter/'+id+'-card.webp?v=59'));
}
async function restore(p,id,form='present') {
  await click(p,'art-form',form);
  await ready(p,id,form);
  const expected = form==='present' ? 'ui/retina/' : 'epochs/';
  assert(!(await p.locator('.art-window > img').getAttribute('data-source')).includes('winter/'));
  await p.locator('.art-equip[data-era='+form+']').click();
  assert(!(await state(p)).equipped.includes(id));
  assert((await skin(p,id)).includes('/assets/'+expected+id+'-card.webp'));
}

// Exercise both sides of the actual cut-in renderer against the built CSS.
async function cutins(p) {
  const { outputFiles } = await require('esbuild').build({
    stdin: { resolveDir:process.cwd(), contents:
      "export { Actor } from './src/engine/CombatSim'; export { BattleCues } from './src/ui/BattleCues';" },
    bundle:true, format:'iife', globalName:'winterCues', write:false,
  });
  await p.addScriptTag({content:outputFiles[0].text});
  const samples = await p.evaluate(async ids=>{
    const {Actor,BattleCues} = window.winterCues;
    const stage = document.createElement('section');
    stage.innerHTML = '<div class="map-label"><span class="cast-title"></span></div>';
    document.body.append(stage);
    const sim = {elapsed:0,store:{data:{origins:[244]}},queues:[ids,[]]};
    const cues = new BattleCues(sim,stage,stage);
    const shots = [];
    try {
      cues.afterFirstFrame();
      await new Promise(resolve=>requestAnimationFrame(resolve));
      await Promise.all([...cues.images.values()].map(img=>img.decode()));
      for (const id of ids) for (const side of [0,1]) {
        sim.elapsed += 3;
        sim.onFx({signature:id,from:Object.assign(Object.create(Actor.prototype),{side})});
        const plate = stage.querySelector('.myth-cue.'+(side?'enemy':'ally')+' .portrait');
        const src = getComputedStyle(plate,'::before').backgroundImage.slice(5,-2);
        const img = cues.images.get(id);
        shots.push([id,side,src===img.src,new URL(src).pathname,img.naturalWidth,img.naturalHeight]);
      }
      return shots;
    } finally {
      cues.destroy();
      stage.remove();
    }
  },ids);
  assert.deepEqual(samples,ids.flatMap(id=>[0,1].map(side=>[id,side,true,'/assets/winter/'+id+'.webp',1024,1536])));
  report.cutins = samples;
}

async function dispatch(browser,width,height) {
  const tag = width+'x'+height, touch = width<900;
  const {p,isolated} = await fixture(browser,width,height,1,touch);
  const panel = p.locator('.modal.dispatch'), row = panel.locator('.winter-dispatch');
  const entry = p.locator('.supplies .dispatch-entry');
  const view = {tag};
  report.dispatch.push(view);
  async function checkPanel() {
    await panel.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    await layout(p,'.dispatch button');
    assert.equal(await row.getAttribute('data-action'),'winter-gift');
    assert.match(await row.textContent(),/冬幕赠礼.*六神.*免费领.*赏画.*换装/);
    const oneLine = await row.locator('strong').evaluate(el=>
      el.offsetHeight<=Math.ceil(parseFloat(getComputedStyle(el).lineHeight)));
    assert(oneLine,tag+' wrapped gift title');
    const overflow = await panel.evaluate(el=>[el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight]);
    assert.deepEqual(overflow,[0,0],tag+' dispatch overflow');
    return overflow;
  }
  async function openAndClose(keyboard) {
    const before = await save(p);
    if (keyboard) await row.press('Enter');
    else await (touch ? row.tap() : row.click());
    await p.locator('.modal.winter-gift .close:focus').waitFor();
    assert.equal(await p.locator('.scrim').count(),1);
    assert.equal(await p.locator('.modal').count(),1);
    assert.equal(await p.locator('.dispatch,.winter-pill.unread').count(),0);
    assert.equal((await state(p)).seen,true);
    if (keyboard) await p.keyboard.press('Escape');
    else await p.locator('.winter-gift .close').click();
    assert.equal(await p.locator('.modal,.scrim,#app[inert]').count(),0);
    assert.equal(await save(p),before);
  }
  try {
    const time = Date.parse('2026-12-27T12:00:00+08:00');
    await p.clock.setFixedTime(time);
    await p.addInitScript(k=>localStorage.setItem(k,JSON.stringify({
      loginDays:6,factionChosen:true,faction:'horde',firstStep:'done',introMatches:8,muted:true,
      deployTaught:true,arrowTaught:true,horde:{stage:15,wins:14,starterBondGranted:true},alliance:{stage:2,wins:1}
    })),saveKey);
    await p.goto(fixtureURL);
    await settled(p);
    view.auto = await checkPanel();
    assert.equal(await panel.locator('.winter-dispatch.unread').count(),1);
    assert.equal(await state(p),null);
    await shot(p,'dispatch_'+tag);
    if (width===1440) {
      await row.hover();
      await shot(p,'dispatch_hover_'+tag);
      await p.mouse.move(0,0);
      await p.keyboard.press('Shift+Tab');
      await p.keyboard.press('Shift+Tab');
      assert(await row.evaluate(el=>el.matches(':focus-visible')));
      await shot(p,'dispatch_focus_'+tag);
    }
    await openAndClose(false);
    await p.clock.setFixedTime(time+31*60000);
    await badge(p);
    await entry.press('Enter');
    await panel.locator('.update-pill').waitFor();
    view.withUpdate = await checkPanel();
    await shot(p,'dispatch_update_'+tag);
    assert.equal(await panel.locator('.winter-dispatch.unread').count(),0);
    await openAndClose(true);
    assert(await entry.evaluate(el=>el===document.activeElement));
    await isolated();
    assert.deepEqual(report.errors,[]);
    console.log('PASS',tag,'dispatch auto + update, zero overflow, seen, focus and v4');
  } catch (e) {
    await shot(p,'failed_dispatch_'+tag);
    throw e;
  } finally { await p.close(); }
}

async function views(browser,width,height) {
  const {p,isolated} = await fixture(browser,width,height);
  const tag = width+'x'+height;
  const view = {tag};
  report.views.push(view);
  try {
    const time = Date.parse('2026-12-25T12:00:00+08:00');
    await p.clock.setFixedTime(time);
    const data = await fresh(p,width===390);
    await p.goto(fixtureURL);
    await settled(p);
    assert.equal(await p.locator('.modal').count(),0);
    const pill = p.locator('.home > header .winter-pill');
    assert.equal(await pill.textContent(),'❄ 冬幕赠礼');
    assert(await pill.evaluate(el=>el.classList.contains('unread')));
    assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('/winter/')).length),0);
    await p.clock.setFixedTime(time+31*60000);
    view.badge = await badge(p);
    view.pill = await pill.boundingBox();
    if (process.env.AF_V58_BASELINE) {
      const base = await probePage(browser,{offline:true,viewport:{width,height}});
      const check = await mountCandidate(base,process.env.AF_V58_BASELINE);
      await base.clock.setFixedTime(time);
      await base.addInitScript(([k,d])=>localStorage.setItem(k,JSON.stringify(d)),[saveKey,data]);
      await base.goto(fixtureURL);
      await settled(base);
      await base.clock.setFixedTime(time+31*60000);
      view.baseline = await badge(base);
      assert.deepEqual(view.badge,view.baseline,'baseline update geometry');
      const oldPill = base.locator('.home > header .winter-pill');
      if (await oldPill.count()) {
        view.baselinePill = await oldPill.boundingBox();
        assert.deepEqual(view.pill,view.baselinePill,'baseline gift geometry');
      }
      await check();
      await base.close();
    }
    view.header = await layout(p,'.home > header button');
    await shot(p,'lobby_'+tag);
    if (width===1440) {
      await pill.hover();
      await shot(p,'lobby_hover_'+tag);
      await p.mouse.move(0,0);
      await pill.focus();
      await p.keyboard.press('Tab');
      await p.keyboard.press('Shift+Tab');
      assert(await pill.evaluate(el=>el.matches(':focus-visible')));
      await shot(p,'lobby_focus_'+tag);
    }
    const before = await save(p);
    view.letter = await openLetter(p);
    await shot(p,'gift_'+tag);
    assert((await state(p)).seen);
    await p.locator('.winter-card[data-value="136"]').click();
    await ready(p,136);
    await equip(p,136);
    await p.locator('.masterwork .close').click();
    assert(await pill.evaluate(el=>document.activeElement===el && !el.classList.contains('unread')));
    assert.equal(await save(p),before);
    await click(p,'tab','deck');
    assert((await skin(p,136)).includes('/assets/winter/136-card.webp?v=59'));
    assert(await p.locator('.deck [data-portrait="136"]').first().evaluate(el=>
      getComputedStyle(el,'::before').backgroundImage.includes('/assets/winter/136-card.webp')));
    await p.reload();
    await settled(p);
    await p.locator('.feature .art-link').click();
    await ready(p,136);
    await restore(p,136);
    await click(p,'art-form','winter');
    for (const id of [151,251]) {
      await click(p,'art-hero',id);
      await ready(p,id);
      await equip(p,id);
      await restore(p,id);
      await click(p,'art-form','winter');
    }
    await click(p,'art-hero',244);
    await ready(p,244);
    await equip(p,244);
    await restore(p,244,'origin');
    await p.locator('.masterwork .winter-pill').click();
    await p.keyboard.press('Escape');
    await ready(p,244,'origin');
    assert(await p.locator('.masterwork .winter-pill').evaluate(el=>document.activeElement===el));
    await p.keyboard.press('Escape');
    await p.goto(fixtureURL+'?hall=1');
    await settled(p);
    view.hall = await layout(p,'.hall > button');
    assert.equal(await p.locator('.hall .winter-pill.unread').count(),0);
    const prior = await save(p);
    await openLetter(p);
    await click(p,'winter-equip-all');
    assert.deepEqual((await state(p)).equipped.sort(),[...ids].sort());
    assert.equal(await p.locator('.winter-all').textContent(),'恢复默认立绘');
    for (const id of ids) assert((await skin(p,id)).includes('/winter/'+id+'-card.webp?v=59'));
    if (width===1440) await cutins(p);
    await click(p,'winter-equip-all');
    assert.deepEqual((await state(p)).equipped,[]);
    assert((await skin(p,244)).includes('/epochs/244-card.webp'));
    assert.equal(await save(p),prior);
    await p.locator('.winter-unseal').click();
    await ready(p,136);
    await p.keyboard.press('Escape');
    if (width===390) {
      await p.emulateMedia({reducedMotion:'reduce'});
      await openLetter(p);
      assert.equal(await p.locator('.scrim').evaluate(el=>getComputedStyle(el,'::before').animationName),'none');
      await p.locator('.winter-card[data-value="251"]').click();
      await ready(p,251,'winter',false);
      assert.equal(await p.locator('.art-window').evaluate(el=>getComputedStyle(el,'::before').animationName),'none');
    }
    await isolated();
    assert.deepEqual(report.errors,[]);
    console.log('PASS',tag,'fresh, update shift 0px, gallery, equip, restore, v4 and isolated traffic');
  } catch (e) {
    await shot(p,'failed_'+tag);
    console.error(tag,p.url());
    throw e;
  } finally {
    await p.close();
  }
}
function verifyPixels() {
  assert.equal(report.plates.length,5);
  for (const {key,eyes,outside,changed} of report.plates) {
    assert(changed[0]>0 && changed[1]>changed[0],key+' partial sweep');
    assert(outside.every(p=>p.maxDelta===0),key+' outside eye');
    for (const eye of eyes) {
      assert(eye.above[0]>12 && eye.below[0]<=3 && eye.below[1]>8,key+' top down');
      assert(eye.rgb[0].some((v,i)=>Math.abs(v-eye.rgb[2][i])>18),key+' uncovered iris');
      if (key===3136) {
        const [r,g,b] = eye.rgb[2];
        assert(eye.redMinusBlue[0]>35 && eye.centerRedMinusBlue[0]>35,'red pupil');
        assert(eye.centerRedMinusBlue[2]<0 && b>r && r>g && g>=90,'cool pale lid');
      }
    }
  }
}

async function run() {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--use-gl=angle']});
  try {
    for (const [w,h] of [[320,568],...sizes,[568,320]]) await dispatch(browser,w,h);
    for (const [w,h] of sizes) await views(browser,w,h);
    await pixels(browser);
    verifyPixels();
    assert.deepEqual(report.errors,[]);
    report.passed = true;
    console.log('PASS 5 live winter rigs, 15 frames, 12 cut-ins, 400% triptychs',report.renderer);
  } finally {
    await browser.close();
    fs.writeFileSync(file('winter.json'), JSON.stringify(report,null,2));
  }
}
run().catch(e => { console.error(e, report.errors); process.exitCode = 1; });

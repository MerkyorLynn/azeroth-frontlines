// Run against the built client. The network remains offline even during teardown.
const { probePage, mountCandidate, fixtureURL } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const out = process.env.AF_UI_OUT || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'frontlines-ui-'));
const sizes = [[390,844],[360,640],[320,568],[568,320],[1280,800],[1920,1080],[430,932],[844,390],[1440,900]];
const runs = [];
const save = () => fs.writeFileSync(path.join(out, 'ui-sweep.json'), JSON.stringify(runs, null, 2));

async function run(browser, width, height, index) {
  const mobile = width < 790 || height <= 390, faction = index % 2 ? 'alliance' : 'horde';
  const hero = faction === 'alliance' ? 244 : 136, stage = 5 + index % 4;
  const report = { width, height, faction, stage, frames: [], focus: [], escape: [], errors: [], isolated: false };
  runs.push(report);
  const page = await probePage(browser, {
    offline: true, viewport: { width, height }, hasTouch: mobile, isMobile: mobile,
    deviceScaleFactor: 1.5, reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai',
  });
  const verifyIsolation = await mountCandidate(page);
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) report.errors.push([r.status(), r.url()]); });
  const target = (action, value, root = '') => page.locator(
    root+' [data-action="'+action+'"]'+(value == null ? '' : '[data-value="'+value+'"]'),
  ).first();
  const click = loc => mobile ? loc.tap() : loc.click();
  const tap = (...args) => click(target(...args));
  const state = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
  const wait = sel => page.locator(sel).first().waitFor();
  const boot = () => page.locator('#boot-splash').waitFor({state:'detached'});
  const shot = async (tag, selectors, minGap = 8) => {
    const file = tag+'-'+width+'x'+height+'.png';
    const info = await page.evaluate(async selector => {
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      const nodes = Array.from(document.querySelectorAll(selector)).filter(n =>
        n.getClientRects().length && !n.closest('[hidden],[inert]') && getComputedStyle(n).visibility !== 'hidden');
      const boxes = nodes.map(n => {
        const r = n.getBoundingClientRect();
        const x = r.x+r.width/2, y = r.y+r.height/2;
        const onScreen = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
        return {
          label: n.getAttribute('aria-label') || n.innerText.trim().slice(0,48),
          rect: [r.x, r.y, r.width, r.height], overflow: n.scrollWidth - n.clientWidth,
          hit: onScreen ? n.contains(document.elementFromPoint(x,y)) : null,
        };
      });
      const gaps = boxes.flatMap(({rect:[x,y,w,h]},i) => boxes.slice(i+1).map(({rect:[a,b,c,d]}) =>
        Math.max(a-x-w,x-a-c,b-y-h,y-b-d)));
      return {
        boxes, gap: gaps.length ? Math.min(...gaps) : null,
        documentOverflow: document.documentElement.scrollWidth-innerWidth,
        stormControls: document.querySelectorAll('.storm-toggle,.storm-test,.webgpu-storm').length,
      };
    }, selectors);
    report.frames.push({ file, selectors, ...info });
    const image = await page.screenshot({ path:path.join(out,file), scale:'device', animations:'disabled' });
    assert.equal(image.readUInt32BE(16), width*1.5);
    assert.equal(image.readUInt32BE(20), height*1.5);
    assert(info.boxes.length && info.documentOverflow <= 1, file+' missing UI or page overflow');
    if (mobile) assert.equal(info.stormControls, 0, file);
    for (const b of info.boxes) assert(b.overflow <= 1, file+' text overflow '+b.label);
    if (info.gap !== null) assert(info.gap >= minGap-0.05, file+' gap '+info.gap);
  };
  const focus = async loc => {
    // Enter keyboard modality before moving to a particular focus stop.
    await page.keyboard.press('Tab');
    await loc.scrollIntoViewIfNeeded();
    await loc.focus();
    const ring = await loc.evaluate(n => {
      const s = getComputedStyle(n);
      return { action:n.dataset.action, visible:n.matches(':focus-visible'), width:parseFloat(s.outlineWidth),
        style:s.outlineStyle, color:s.outlineColor, label:n.getAttribute('aria-label') || n.innerText.trim() };
    });
    report.focus.push(ring);
    assert(ring.visible && ring.label && ring.width >= 2 && ring.style !== 'none' &&
      ring.color !== 'rgba(0, 0, 0, 0)', JSON.stringify(ring));
  };
  const escape = async (from, to) => {
    await wait(from);
    await page.keyboard.press('Escape');
    await page.locator(from).first().waitFor({ state:'hidden' });
    if (to) await wait(to);
    else {
      assert.equal(await page.locator('#overlay [role=dialog]').count(), 0);
      assert.equal(await page.locator('#app').evaluate(n => n.inert), false);
    }
    report.escape.push([from,to || 'closed']);
  };
  const tab = async id => {
    await tap('tab',id,id==='records'?'header':'nav');
    await wait('.content.'+id);
    const active=page.locator('.home > :is(header,nav) [aria-current=page]');
    assert.equal(await active.count(),1);
    assert.equal(await active.getAttribute('data-value'),id);
  };
  try {
    await page.goto(fixtureURL+'?hall=1');
    await boot();
    await wait('.hall .choice');
    assert.equal(await page.locator('.hall .choice[aria-label]').count(),2);
    await focus(target('choose-faction',faction));
    await shot('01-hall','.hall .choice');
    await page.keyboard.press('Enter');
    await wait('.muster-go');
    await shot('02-muster','.muster-go [data-action=guide-sortie]');
    await tap('skip-guide');
    await wait('.hub');
    await verifyIsolation();

    // Advance the local fixture only. Later milestones expose the complete rotation.
    await page.evaluate(({faction,stage}) => {
      const deck = faction === 'horde' ? [103,104,114,136,144,122,101,150] : [204,206,203,244,144,247,201,240];
      const cards = Object.fromEntries(deck.map(id => [id,{level:1,mask:0,shards:15,owned:true}]));
      localStorage.setItem('azeroth.frontlines.v4',JSON.stringify({
        levelScale:15,faction,factionChosen:true,firstStep:'done',muted:true,introMatches:2,
        rapidSeen:true,arrowTaught:true,deployTaught:true,skyArrowCount:3,arenaPoints:1000,talentPoints:12,
        [faction]:{stage,wins:stage-1,command:0,deck,cards},
      }));
    },{faction,stage});
    await page.goto(fixtureURL);
    await boot();
    await wait('.hub .bond-guide');
    await wait('html.has-frames');
    assert.equal((await state()).stage,stage);
    await shot('03-hub','.hub .arena-column > *',8);
    await tab('deck');
    await focus(target('autoDeck'));
    report.rotations = [];
    for (let i=0; i<6; i++) {
      if (i === 0) await page.keyboard.press('Enter');
      else await tap('autoDeck');
      const {deck} = await state();
      assert.equal(new Set(deck).size,8);
      const notice = await page.locator('.deck-notice').innerText();
      assert.match(notice,/切换流派/);
      assert.equal(await page.locator('.bond-rack .bond-choice.active[aria-pressed=true]').count(),i===4?0:1);
      report.rotations.push({deck:deck.slice().sort().join(),notice});
    }
    assert.equal(new Set(report.rotations.map(r=>r.deck)).size,5);
    assert.equal(report.rotations[0].deck, report.rotations[5].deck);
    await shot('04-deck','.forge-bar button');
    const rack = page.locator('.bond-rack');
    assert.equal(await rack.locator('.bond-choice').count(),5);
    await rack.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    report.medals = await rack.locator('[data-medal]').evaluateAll(async imgs => {
      await Promise.all(imgs.map(i => i.decode()));
      return imgs.map(i=>[i.dataset.medal,i.naturalWidth,i.naturalHeight]);
    });
    assert.equal(report.medals.length,15);
    assert(report.medals.every(([,w,h])=>w===384&&h===384));
    await shot('05-bonds','.bond-rack button',8);
    await tap('matrix');
    await escape('.modal .matrix');
    await tap('detail',faction === 'horde' ? 134 : 242,'.grid-cards');
    await wait('.bond-detail');
    await focus(target('art-open',null,'.bond-detail'));
    await shot('06-detail','.bond-detail button',8);
    await escape('.modal.details');
    await tap('study');
    await wait('.rehearsal[data-pose]');
    await page.locator('.study-loading').waitFor({state:'hidden'});
    await shot('07-study','.rehearsal [data-study=play]');
    await escape('.modal.study');

    await tab('talents');
    await tap('tree',0);
    assert.equal(await page.locator('[data-action=learn]').count(),18);
    await shot('08-talents','.sanctuary [data-action=tree]');
    await tab('honorShop');
    const pack = page.locator('.talent-bundles button.five');
    await focus(pack);
    await shot('09-shop','.talent-bundles button');
    const points = (await state()).talentPoints;
    await page.keyboard.press('Enter');
    assert.equal((await state()).talentPoints,points+30);
    await tab('battle');
    await tap('art-open',hero,'.feature');
    const painting = async mode => {
      await page.waitForFunction(({id,mode}) => {
        const f = document.querySelector('.masterwork');
        const img = f?.querySelector('.art-window img'), c = f?.querySelector('canvas');
        return f?.dataset.portrait === String(id) && f.dataset.motion === mode &&
          !f.hasAttribute('aria-busy') && !f.querySelector('[data-error]') && img?.naturalWidth > 600 &&
          (mode === 'static' ? !c : f.classList.contains('painted-ready') && c?.dataset.source===img.dataset.source);
      },{id:hero,mode});
      assert.equal(await target('art-motion',mode).getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.art-motion [aria-pressed=true]').count(),1);
    };
    await tap('art-motion','static');
    await painting('static');
    await shot('10-gallery-static','.art-motion button');
    await tap('art-motion','live2d');
    await painting('live2d');
    await shot('11-gallery-live','.art-motion button');
    await click(page.locator('.art-pure'));
    await wait('.masterwork.immersive');
    assert.equal(await page.locator('.art-pure').getAttribute('aria-pressed'),'true');
    await shot('12-gallery-pure','.masterwork .art-window');
    await escape('.masterwork.immersive','.masterwork:not(.immersive)');
    await tap('showcase',hero,'.masterwork');
    await wait('.show-field canvas');
    assert.equal(await page.locator('.epoch-canvas').count(),0);
    await shot('13-showcase','.showcase button.close');
    await escape('.modal.showcase','.masterwork');
    await painting('live2d');
    await escape('.modal.gallery');
    assert.equal(await page.locator('.hub [data-action=preview]').count(),0);

    for (const victory of [true,false]) {
      const mode = victory ? 'practice' : 'campaign';
      if (victory) await tap('sigils',null,'.hub'); else await tap('launch',mode,'.hub');
      await wait('#field canvas');
      await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle?.phase === 'combat');
      if (victory) {
        assert((await state()).battle.sigils);
        await shot('14-bridges','.duel .hand [data-action=card]');
      }
      const result = await page.evaluate(v => window.__AZEROTH_DEBUG__.forceSettleBattle(v), victory);
      assert.equal(result.victory,victory);
      assert.equal(result.mode,mode);
      await wait('.outcome .actions');
      await page.keyboard.press('Escape');
      assert(await page.locator('.modal.result').isVisible(), 'Settlement unexpectedly closed');
      assert.match(await page.locator('.outcome h2').innerText(),victory?/胜利/:/落败/);
      await shot(victory?'15-victory':'16-defeat','.outcome .actions > button');
      const actions = report.frames.at(-1).boxes;
      assert.equal(actions.length,2);
      assert(actions.every(b => b.hit && b.rect[1] >= -1 && b.rect[1]+b.rect[3] <= height+1),
        JSON.stringify(actions));
      await tap('home',null,'.outcome');
      await wait('.hub');
    }
    await tab('records');
    assert.equal(await page.locator('.record').count(),2);
    await shot('17-records','.record');
    await tap('track',2);
    await wait('.tracks [data-value="2"][aria-pressed=true]');
    assert.equal(await page.locator('.tracks [aria-pressed=true]').count(),1);
    await target('track',2).scrollIntoViewIfNeeded();
    await shot('18-audio','.tracks button');
    await verifyIsolation();
    report.isolated = true;
    assert.deepEqual(report.errors,[]);
    console.log('PASS',width,height,faction,report.frames.length,'frames');
  } catch (error) {
    report.failure = String(error.stack || error);
    await page.screenshot({ path:path.join(out,'failure-'+width+'x'+height+'.png') }).catch(()=>{});
    throw error;
  } finally {
    save();
    await page.context().close();
  }
}

(async () => {
  fs.mkdirSync(out,{recursive:true});
  console.log('UI sweep output',out);
  const browser = await chromium.launch({
    headless:true, executablePath:process.env.CHROME_PATH || undefined,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--use-gl=angle'],
  });
  try {
    for (const [i,[w,h]] of sizes.entries()) await run(browser,w,h,i);
    console.log('PASS',runs.length,'isolated views',runs.reduce((n,r)=>n+r.frames.length,0),'frames',out);
  } finally {
    await browser.close();
  }
})().catch(e => {console.error(e);process.exitCode = 1;});

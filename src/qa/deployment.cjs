// Offline mobile input tests. The only game state injected is a save on frontlines.invalid.
// Deployment always goes through the real pointer handlers, never through debug.deploy().
const { probePage, fixtureOrigin } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(process.env.AF_DEPLOY_DIST || 'dist');
const out = process.env.AF_DEPLOY_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'frontlines-deploy-'));
const base = fixtureOrigin + '/azeroth-frontlines/';
const sizes = [[390,844],[320,568],[568,320],[844,390],[1360,860]];
const evidence = { frames: [], checks: [], errors: [] };
const step = n => '#field[data-deploy-step="' + n + '"]';
const hand = slot => '.hand button[data-action="card"][data-value="' + slot + '"]';
const target = '.deploy-target';
const ready = target + ':visible';
const pulse = '.deploy-target.nudged';
const saveKey = 'azeroth.frontlines.v4';
const report = name => { evidence.checks.push(name); console.log('PASS', name); };
fs.mkdirSync(out, {recursive:true});
console.log('Deployment QA', out);

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--use-gl=angle', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  const page = await probePage(browser, {
    viewport: {width:390,height:844}, deviceScaleFactor:1.5, hasTouch:true, offline:true,
    timezoneId:'Asia/Shanghai', reducedMotion:'no-preference',
  });
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => evidence.errors.push(e.message));
  await page.addInitScript(({origin, key}) => {
    if (location.origin !== origin) return;
    localStorage.setItem('af.stats.choice','off');
    sessionStorage.removeItem('af.stats.pending');
    const kind = new URLSearchParams(location.search).get('case');
    if (kind !== 'resume') {
      // A skipped introduction, including the legacy winner case with no deploy fields.
      const winner = kind === 'winner';
      localStorage.setItem(key, JSON.stringify({
        levelScale:15, factionChosen:true, faction:'alliance', firstStep:winner?'done':'paused',
        muted:true, skyArrowCount:3, alliance:{stage:winner?2:1, wins:+winner,
          deck:[204,206,203,244,144,247,201,240]},
      }));
    }
  }, {origin:fixtureOrigin, key:saveKey});
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(base)) {
      evidence.errors.push('Foreign request refused: ' + url.origin);
      return route.abort();
    }
    const sub = url.pathname.slice('/azeroth-frontlines/'.length) || 'index.html';
    if (sub === 'events' || sub === 'events/') {
      evidence.errors.push('Telemetry requested with stats off');
      return route.fulfill({status:204});
    }
    const file = path.resolve(root, sub);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      evidence.errors.push('Missing local file: ' + sub);
      return route.abort();
    }
    return route.fulfill({path:file});
  });

  const battle = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState().battle);
  async function progress(n) {
    const result = await page.evaluate(key => {
      const save = JSON.parse(localStorage.getItem(key));
      return [save.deployCount, save.deployTaught, localStorage.getItem('af.stats.choice'), location.origin];
    }, saveKey);
    assert.deepEqual(result, [n, n === 2, 'off', fixtureOrigin], 'saved hand deployments');
  }
  async function load(kind='new') {
    await page.goto(base + '?case=' + kind);
    await page.locator('.hub').waitFor();
    await page.locator('#boot-splash').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(() => localStorage.getItem('af.stats.choice')), 'off');
  }
  async function start(mode='campaign', extras={}) {
    await page.evaluate(opts => window.__AZEROTH_DEBUG__.startBattle(opts), {mode,stage:1,ai:false,...extras});
    await page.locator('#field canvas').waitFor();
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle?.phase === 'combat');
    const sim = await battle();
    assert.equal(sim.mode, mode);
    assert.deepEqual(sim.hand.slice(0,3), [204,206,203]);
    if (extras.sigils) assert(sim.sigils);
  }
  const center = async selector => {
    const rect = await page.locator(selector).boundingBox();
    assert(rect && rect.width && rect.height, 'Missing ' + selector);
    return [rect.x + rect.width/2, rect.y + rect.height/2];
  };
  const tapCard = async slot => page.touchscreen.tap(...await center(hand(slot)));
  async function pick(slot) {
    await tapCard(slot);
    // No delayed unlock or failed-placement trigger is allowed for an affordable card.
    assert(await page.locator(ready).isVisible(), 'instant deployment target for slot ' + slot);
    assert(await page.locator('.drop-path').isVisible());
    assert(await page.locator(hand(slot) + '.selected').isVisible());
  }
  async function place(slot, n) {
    const previous = (await battle()).hand;
    const [x,y] = await center(ready);
    await page.touchscreen.tap(x,y);
    await page.waitForFunction(([i,id]) => window.__AZEROTH_DEBUG__.getState().battle.hand[i] !== id,
      [slot,previous[slot]]);
    await progress(n);
    if (n === 1) {
      await page.locator(step(2)).waitFor();
      assert(await page.locator('.drop-path').isVisible());
      assert.equal(await page.locator('.arrow-lesson').count(),0);
    } else {
      assert.equal(await page.locator('#field[data-deploy-step], .drop-path, .deploy-target:visible').count(),0);
    }
  }

  // Read the actual transformed SVG, not the prescribed coordinates in the controller.
  async function inspect(n, slot) {
    const g = await page.evaluate(({slot}) => {
      const $ = s => document.querySelector(s);
      const rect = node => {
        const b = node.getBoundingClientRect(), css = getComputedStyle(node);
        return { x:b.left+b.width/2, y:b.top+b.height/2, w:b.width, h:b.height, events:css.pointerEvents,
          onScreen:b.width>0 && b.height>0 && b.left>=-1 && b.top>=-1 && b.right<=innerWidth+1 &&
            b.bottom<=innerHeight+1 && css.visibility!=='hidden' && css.display!=='none',
          text:node.textContent.replace(/[\s（）()·]/g,'') };
      };
      const field = $('#field'), line = $('.drop-path .stroke');
      const at = t => {
        const p = line.getPointAtLength(t * line.getTotalLength()).matrixTransform(line.getScreenCTM());
        return [p.x,p.y];
      };
      const result = {
        step:field.dataset.deployStep, field:rect(field), note:rect($('.drop-note')),
        from:at(0), to:at(1), dashed:getComputedStyle(line).strokeDasharray, dpr:devicePixelRatio,
        finger:rect($('.drop-path .finger')), path:rect($('.drop-path')),
      };
      if (slot !== null) {
        result.card=rect($('.hand [data-action=card][data-value="'+slot+'"]'));
        result.home=rect($('.territory-home'));
        result.away=rect($('.territory-away'));
        result.target=rect($('.deploy-target'));
        result.tappable=field.contains(document.elementFromPoint(result.target.x,result.target.y));
      }
      return result;
    }, {slot});
    assert.equal(g.step, String(n));
    assert.equal(g.dpr,1.5);
    assert(g.path.onScreen && g.note.onScreen && g.finger.w > 0 && g.finger.h > 0, JSON.stringify(g));
    assert.equal(g.note.events,'none');
    assert.equal(g.path.events,'none');
    assert.notEqual(g.dashed, 'none');
    assert(Math.abs(g.note.y - g.field.y) > .045*g.field.h, 'prompt centered over river');
    if (slot !== null) {
      assert(await page.evaluate(()=>['.territory-home','.territory-away','.deploy-target span','.drop-note'].every(sel=>{
        const el=document.querySelector(sel), r=el.getBoundingClientRect();
        for(let node=el.parentElement;node;node=node.parentElement){
          const a=node.getBoundingClientRect();
          if (getComputedStyle(node).overflowX!=='visible' && (r.left<a.left-1 || r.right>a.right+1)) return false;
        }
        return r.left>=0 && r.right<=innerWidth+.5;
      })), 'clipped by board or window');
      assert(g.home.onScreen && g.away.onScreen && g.target.onScreen && g.tappable, JSON.stringify(g));
      assert(g.home.y > g.field.y && g.away.y < g.field.y && g.target.y > g.field.y);
      assert.match(g.home.text, /我方出兵区.*点按或拖入草地/);
      assert.match(g.away.text, /敌方领地.*破塔前不可落子/);
      assert.match(g.target.text, /点此(出兵|落子)↓/);
      assert.equal(g.target.events, 'none');
      assert(Math.abs(g.card.x-g.from[0]) < g.card.w*.48, 'path anchored to wrong card');
      assert(Math.abs(g.card.y-g.from[1]) < g.card.h*.68, 'path detached from hand');
      assert(Math.abs(g.target.x-g.to[0]) <= Math.max(16,g.target.w*.5) &&
        Math.abs(g.target.y-g.to[1]) <= Math.max(28,g.target.h*.65), 'path detached from target');
    }
    return g;
  }
  async function shot(name, n, slot=null) {
    const {width,height} = page.viewportSize();
    const tag = name+'-'+width+'x'+height;
    await page.locator(step(n)).waitFor();
    await page.locator('.drop-path .finger').waitFor();
    // Catch the finger in flight without changing styles, pausing CSS, or the simulation.
    await page.waitForFunction(() => {
      const el = document.querySelector('.drop-path .finger');
      return el && Number(getComputedStyle(el).opacity) > .8;
    });
    const rects = await inspect(n,slot);
    const png = await page.screenshot({path:path.join(out,tag+'.png'), scale:'device'});
    assert.equal(png.readUInt32BE(16),width*1.5);
    assert.equal(png.readUInt32BE(20),height*1.5);
    evidence.frames.push({tag, ...rects});
    return rects;
  }

  async function checkNudge() {
    await page.locator(pulse).waitFor();
    assert.match((await page.locator('.drop-note').textContent()).replace(/[\s·]/g,''),
      /已选好卡牌请点上方绿色草地出兵↑/);
    assert(await page.locator('.drop-path .finger').isVisible());
    await progress(0);
  }
  try {
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      await load();
      await start();
      await progress(0);
      await shot('01-before',1);
      await pick(0);
      const front = await shot('02-selected',1,0);
      await place(0,1);
      const placedAt = (await battle()).elapsed;
      const follow = await shot('03-follow',2);
      assert.match(follow.note.text,/后排|掩护|跟进/);
      if (width === 390) {
        // Wait beyond the previous one-card trigger, even if the render loop is CPU-limited.
        await page.waitForFunction(t => window.__AZEROTH_DEBUG__.getState().battle.elapsed >= t, placedAt+3.2);
        assert.equal(await page.locator('.arrow-lesson').count(),0,'arrow lesson before second deployment');
        await progress(1);
      }
      await pick(1);
      const back = await shot('04-selected-support',2,1);
      const gap = (back.target.y-front.target.y)*32/front.field.h;
      assert(gap > 0 && Math.abs(gap - 1.5) < .65, 'expected support ~1.5 tiles behind, got ' + gap);
      assert(Math.abs(back.target.x-front.target.x) < front.field.w*.12, 'support switched lane');
      const at = (await battle()).elapsed;
      await place(1,2);
      if (width === 390) {
        await page.locator('.arrow-lesson:not(.counter-call)').waitFor();
        assert.match(await page.locator('.arrow-lesson').textContent(), /穿云箭/);
        const lag = (await battle()).elapsed-at;
        assert(lag >= 2 && lag < 3.6, 'second card to arrow lesson ' + lag + 's');
        evidence.arrowDelaySec = lag;
      }
      report(width+'x'+height+' two charges, support offset '+gap.toFixed(2)+' tiles');
    }

    await page.setViewportSize({width:390,height:844});
    await load();
    for (const [mode,opts] of [
      ['practice',{banners:false}], ['practice',{sigils:true}], ['arena',{}], ['bounty',{tier:0}],
    ]) {
      await start(mode,opts);
      await page.locator(step(1)).waitFor();
      assert(await page.locator('.drop-path .finger').isVisible());
      await pick(2);
      await inspect(1,2);
      if (mode === 'arena') {
        await tapCard(2);
        assert(await page.locator(pulse).isVisible(), 'repeat selection should pulse immediately');
        await checkNudge();
      }
      if (mode === 'bounty') {
        const t = (await battle()).elapsed;
        assert.equal(await page.locator(pulse).count(),0);
        await checkNudge();
        const delay = (await battle()).elapsed-t;
        assert(delay >= 1.8 && delay < 3.1, 'selected idle nudge at ' + delay);
        evidence.idleNudgeSec = delay;
      }
      if (opts.sigils) {
        const f = await page.locator('#field').boundingBox();
        await page.touchscreen.tap(f.x+f.width*.25, f.y+f.height*.25);
        assert.deepEqual((await battle()).hand.slice(0,3),[204,206,203]);
        await progress(0);
        await page.touchscreen.tap(...await center('#arrow'));
        assert((await battle()).usedSkyArrowThisMatch);
        await progress(0);
        assert(await page.locator(step(1)).isVisible());
      }
      await progress(0);
      report(mode+(opts.sigils?' sigils, bad zone and item excluded':'')+' / alternate card');
    }

    // One successful drop survives a new document and a mode switch.
    await start('arena');
    await pick(0);
    await place(0,1);
    await load('resume');
    await start('practice',{sigils:true});
    await progress(1);
    await page.locator(step(2)).waitFor();
    await pick(1);
    await place(1,2);
    await load('resume');
    await start('arena');
    assert.equal(await page.locator('#field[data-deploy-step], .drop-path').count(),0);
    await progress(2);
    report('cross-mode and reload persistence');

    await load();
    await start('practice');
    for (const slot of [0,1]) {
      const [x,y] = await center(hand(slot));
      const f = await page.locator('#field').boundingBox();
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(f.x+f.width*.72, f.y+f.height*(slot ? .72 : .64), {steps:6});
      await page.mouse.up();
      await progress(slot+1);
    }
    assert.equal(await page.locator('#field[data-deploy-step], .drop-path').count(),0);
    report('two manual drag-and-drop deployments');

    await load('winner');
    for (const [mode,stage] of [['campaign',2],['arena',1]]) {
      await start(mode,{stage});
      await tapCard(0);
      assert.equal(await page.locator('#field[data-deploy-step], .drop-path, .deploy-target:visible').count(),0);
    }
    assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).deployTaught,saveKey),true);
    report('legacy winner exempt');
    await page.locator('[data-action=teach-deploy]').tap();
    await page.locator(step(1)).waitFor();
    await inspect(1,0);
    await progress(2);
    report('optional replay preserves graduation');
    const prev=(await battle()).hand[0];
    await page.touchscreen.tap(...await center('.deploy-target span'));
    await page.locator(step(2)).waitFor({timeout:3000});
    assert.notEqual((await battle()).hand[0],prev);
    await progress(2);
    report('clicking the label lands a card');
    assert.equal(evidence.frames.length, 4*sizes.length);
    assert.deepEqual(evidence.errors, []);
    console.log('PASS deployment', evidence.frames.length, 'frames at 150%, offline. Output', out);
  } finally {
    fs.writeFileSync(path.join(out,'deployment.json'),JSON.stringify(evidence,null,2));
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode=1; });

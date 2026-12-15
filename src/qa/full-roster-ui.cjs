// Exercise regular launch links, not a preview build. All routes resolve from local files.
const { probePage, fixtureOrigin, fixtureURL, mountCandidate } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const out = process.env.AF_ROSTER_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'af-roster-'));
const report = { layouts: [], trials: [], errors: [] };
fs.mkdirSync(out, { recursive:true });
const shot = (page, tag) => page.screenshot({ path:path.join(out, tag + '.png') });
const widths = [[320,568], [390,844], [568,320], [844,390], [1280,800], [1360,860]];
const summaries = { horde: [151,152,153,154], alliance: [251,252,253,254] };
const state = page => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());

async function isolated(browser, touch, exercise) {
  const page = await probePage(browser, {
    hasTouch: touch, offline: true, deviceScaleFactor: 1.5, viewport: {width:1280, height:800},
  });
  page.setDefaultTimeout(12000);
  const check = await mountCandidate(page, process.env.AF_ROSTER_DIST || 'dist');
  const chunks = [];
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('request', req => {
    const route = new URL(req.url());
    if (/StormControls|WebGpuMythicStorm/.test(route.pathname)) chunks.push(route.pathname);
    if (/\/epochs\/(151|251)(-card)?\.webp$/.test(route.pathname)) report.errors.push(route.pathname);
  });
  page.on('response', res => {
    if (res.status() >= 400) report.errors.push(res.status() + ' ' + res.url());
  });
  if (touch) await page.addInitScript(() => {
    window.gpuReads = 0;
    Object.defineProperty(navigator, 'gpu', {get() { window.gpuReads++; return undefined; }});
  });
  try {
    await exercise(page, check);
    await check();
    if (touch) {
      assert.deepEqual(chunks, []);
      assert.equal(await page.evaluate(() => window.gpuReads), 0);
    }
    assert.deepEqual(report.errors, []);
  } catch (e) {
    await shot(page, 'failed');
    throw e;
  } finally {
    await page.context().close();
  }
}

async function showcases(browser, touch) {
  await isolated(browser, touch, async (page, check) => {
    for (const [width, height] of widths.filter(([w]) => (w < 900) === touch)) {
      await page.setViewportSize({ width, height });
      for (const id of [151, 251]) {
        const tag = 'stage-' + id + '-' + width + 'x' + height;
        await page.goto(fixtureURL + '?showcase=' + id);
        await page.locator('#boot-splash').waitFor({state:'detached'});
        const stage = page.locator('.showcase-body[data-hero="' + id + '"]');
        await stage.locator('.show-field canvas').first().waitFor();
        const source = await stage.locator('.show-plate img').evaluate(async img => {
          await img.decode();
          return [img.getAttribute('src'), img.naturalWidth, img.naturalHeight];
        });
        assert.deepEqual(source, ['./assets/ui/portraits/' + id + '.webp?v=' + ([151,253].includes(+id) ? 34 : 33), 1024, 1536]);
        assert.deepEqual(await stage.locator('.show-nav button').evaluateAll(nodes =>
          nodes.map(node => +node.dataset.value)), [244,136,144,145,151,251]);
        if (!touch && await page.evaluate(() => !!navigator.gpu)) {
          await stage.locator('.storm-test').waitFor();
        }
        if (touch) {
          assert.equal(await page.evaluate(() => window.gpuReads), 0);
          assert.equal(await page.locator('.webgpu-storm,.storm-toggle,.storm-test').count(), 0);
        }
        const layout = await stage.evaluate(async el => {
          const crop = el.querySelector('.show-crop');
          const controls = [...el.querySelectorAll('.storm-tools button')];
          const bad = [];
          for (const button of controls) {
            button.focus();
            await new Promise(requestAnimationFrame);
          }
          const box = crop.getBoundingClientRect();
          const canvas = crop.querySelector('canvas:not(.webgpu-storm)').getBoundingClientRect();
          const margins = [box.left-canvas.left, box.top-canvas.top, canvas.right-box.right, canvas.bottom-box.bottom];
          for (const b of [...controls, ...el.querySelectorAll('.show-nav button')]) {
            const r = b.getBoundingClientRect();
            const target = document.elementFromPoint(r.x+r.width/2, r.y+r.height/2);
            const owner = b.parentElement.getBoundingClientRect();
            if (r.left < owner.left-.5 || r.right > owner.right+.5 || b.scrollWidth > b.clientWidth+1 ||
              !b.contains(target)) bad.push([b.innerText, r.x,r.y,r.width,r.height]);
          }
          return { margins, bad, offset:[crop.scrollLeft,crop.scrollTop],
            overflow:getComputedStyle(crop).overflow, tools:controls.length };
        });
        report.layouts.push({tag, ...layout});
        assert.equal(layout.overflow, 'clip', tag);
        assert.deepEqual(layout.offset,[0,0],tag);
        assert(layout.margins.every(x => x >= -.5), JSON.stringify(layout));
        assert.deepEqual(layout.bad,[],tag);
        if (!touch) {
          await page.waitForSelector('.showcase-body[data-phase=cast]');
          if (id === 151 && width === 1280) {
            await page.waitForSelector('[data-reaction=egg]');
            await shot(page, 'phoenix-egg');
            await page.waitForSelector('[data-reaction=hatch]');
            await shot(page, 'phoenix-hatch');
          }
        }
        await shot(page,tag);
        await check();
        console.log('PASS',tag);
      }
    }
  });
}

async function trials(browser) {
  await isolated(browser, true, async (page, check) => {
    await page.addInitScript(origin => {
      if (location.origin !== origin) return;
      const faction = new URL(location.href).searchParams.get('side');
      if (!faction) return;
      const deck = faction==='horde' ? [103,104,114,136,144,122,101,150] : [204,206,203,244,144,247,201,240];
      localStorage.setItem('azeroth.frontlines.v4', JSON.stringify({
        levelScale:15, faction, factionChosen:true, firstStep:'done', muted:true, introMatches:2,
        rapidSeen:true, arrowTaught:true, deployTaught:true, skyArrowCount:3,
        [faction]: {stage:10, wins:9, deck},
      }));
    }, fixtureOrigin);
    for (const side of Object.keys(summaries)) {
      const own = summaries[side];
      const opposing = summaries[side === 'horde' ? 'alliance' : 'horde'];
      await page.setViewportSize(side === 'horde' ? {width:390,height:844} : {width:844,height:390});
      await page.goto(fixtureURL + '?side=' + side);
      await page.locator('.hub .bond-guide[data-stage="10"]').waitFor();
      await page.locator('#boot-splash').waitFor({state:'detached'});
      const launch = () => page.locator('.hub [data-action="launch"][data-value="campaign"]').tap();
      const battle = async () => {
        await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle?.phase === 'combat');
        return (await state(page)).battle;
      };
      const guide = page.locator('.bond-guide');
      const options = guide.locator('[data-action=bond]');
      const win = async () => {
        await page.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(true));
        await page.locator('.outcome').waitFor();
      };
      assert.deepEqual(await options.evaluateAll(bs => bs.map(b => +b.dataset.value)), [0,1,2,3]);
      await launch();
      const stage10 = await battle();
      assert.equal(stage10.stage,10);
      assert(!stage10.opening[1].some(id => opposing.includes(id)));
      await win();
      for (const stage of [11,12]) {
        assert.equal(await guide.getAttribute('data-stage'),String(stage));
        assert.deepEqual(await options.evaluateAll(bs => bs.map(b => +b.dataset.value)),
          stage === 11 ? [4] : [0,1,2,3,4]);
        const card = guide.locator('[data-action=bond][data-value="4"]');
        const old = (await state(page)).deck;
        await card.scrollIntoViewIfNeeded();
        await shot(page, side + '-trial-' + stage);
        if (stage === 11) {
          await card.tap();
          const fresh = (await state(page)).deck;
          assert(own.every(id => fresh.includes(id)),JSON.stringify(fresh));
          assert.deepEqual(fresh.slice(0,2),[own[0],own[2]]);
          await guide.locator('[data-action=bond-undo]').tap();
          assert.deepEqual((await state(page)).deck, old);
          await card.tap();
        } else {
          await options.first().tap();
          assert.notDeepEqual((await state(page)).deck,old);
          await card.tap();
        }
        const applied = (await state(page)).deck;
        assert.equal(await card.getAttribute('aria-pressed'),'true');
        await page.locator('.outcome [data-action=again]').tap();
        const live = await battle();
        assert.equal(live.stage,stage);
        assert.deepEqual(live.opening[0],applied);
        assert.equal(live.commander,opposing[0]);
        const enemy = live.opening[1];
        assert(enemy.slice(0,4).includes(opposing[0]) && enemy.includes(opposing[2]));
        if (stage === 11) assert(opposing.every(id => enemy.includes(id)),JSON.stringify(enemy));
        else assert.equal(enemy.filter(id => [136,144,145,151,244,251].includes(id)).length,3);
        report.trials.push({side, stage, applied, enemy});
        await shot(page, side + '-battle-' + stage);
        await win();
        await check();
      }
      assert.equal(await guide.count(),0);
      console.log('PASS',side,'10 → 11 → 12');
    }
  });
}

(async () => {
  const browser = await chromium.launch({ headless:true, executablePath:process.env.CHROME_PATH,
    args:['--use-gl=angle','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'] });
  console.log('Full roster QA', out, 'PID', process.pid);
  try {
    await trials(browser);
    await showcases(browser,true);
    await showcases(browser,false);
    assert.equal(report.layouts.length,12);
    assert.equal(report.trials.length,4);
    report.pass = true;
  } finally {
    fs.writeFileSync(path.join(out,'roster.json'),JSON.stringify(report,null,2));
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

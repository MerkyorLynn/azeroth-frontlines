// Run from the candidate root. No listener, fixture analytics, or network origin.
const { probePage, fixtureOrigin } = require('./probe.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');

const dist = path.resolve(process.env.AF_RIVALS_DIST || 'dist');
const out = process.env.AF_RIVALS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'frontlines-rivals-'));
const base = fixtureOrigin + '/azeroth-frontlines/';
const sizes = [[1360,860],[320,568],[390,844],[568,320],[844,390]];
const evidence = [];
fs.mkdirSync(out, { recursive: true });
console.log('Rivals QA', out);

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH,
    args: ['--use-gl=angle', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  const errors = [];
  try {
    const page = await probePage(browser, {
      viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1.5,
      hasTouch: true, offline: true, reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai',
    });
    page.setDefaultTimeout(12000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(origin => {
      if (location.origin !== origin) return;
      localStorage.setItem('af.stats.choice', 'off');
      sessionStorage.removeItem('af.stats.pending');
      localStorage.setItem('azeroth.frontlines.v4', JSON.stringify({
        levelScale: 15, faction: 'alliance', factionChosen: true, firstStep: 'done',
        muted: true, introMatches: 2, rapidSeen: true, arrowTaught: true, skyArrowCount: 3,
        talentPoints: 5, alliance: {cards:{244:{level:1,shards:150,owned:true}}, stage: 8, wins: 7, rating: 520, deck: [204,206,203,244,144,247,201,240]},
      }));
    }, fixtureOrigin);
    await page.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(base)) {
        errors.push('Foreign origin refused: ' + new URL(url).origin);
        return route.abort();
      }
      const sub = new URL(url).pathname.slice('/azeroth-frontlines/'.length) || 'index.html';
      if (/^events\/?$/.test(sub)) {
        errors.push('Unexpected telemetry on offline origin');
        return route.fulfill({ status: 204 });
      }
      const file = path.resolve(dist, sub);
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        errors.push('Missing local asset: ' + sub);
        return route.abort();
      }
      return route.fulfill({ path: file });
    });

    const action = (name, value) => page.locator('[data-action="' + name + '"]' +
      (value === undefined ? '' : '[data-value="' + value + '"]')).first();
    const state = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
    const settle = win => page.evaluate(v => window.__AZEROTH_DEBUG__.forceSettleBattle(v), win);
    async function capture(name, controls, scroll = '.page') {
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        const pane = page.locator(scroll);
        await pane.evaluate(el => { el.scrollTop = 0; });
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(Array.from(document.querySelectorAll('img'), img => img.decode().catch(() => {})));
        });
        await page.waitForTimeout(150);
        if (name === 'modes') await page.locator('.hub .modes').evaluate(el=>el.scrollIntoView({block:'center'}));
        const measure = () => page.locator(controls).evaluateAll(nodes => nodes.map(el => {
          const b = el.getBoundingClientRect();
          const hit = document.elementFromPoint(b.x + b.width/2, b.y + b.height/2);
          return {
            action: el.dataset.action || el.className, value: el.dataset.value,
            rect: [b.left, b.top, b.right, b.bottom].map(Math.round),
            visible: b.left >= -1 && b.right <= innerWidth + 1 && b.top >= -1 && b.bottom <= innerHeight + 1 &&
              b.width > 0 && b.height > 0 && el.contains(hit),
            overflow: el.scrollWidth - el.clientWidth,
          };
        }));
        const start = await measure();
        const geometry = await pane.evaluate(el => ({
          overflow: el.scrollWidth - el.clientWidth, scroll: el.scrollHeight - el.clientHeight,
          choice: localStorage.getItem('af.stats.choice'), origin: location.origin, dpr: devicePixelRatio,
        }));
        const tag = name + '-' + width + 'x' + height;
        await page.screenshot({ path: path.join(out, tag + '.png'), scale: 'device', animations: 'disabled' });
        evidence.push({ tag, ...geometry, controls: start });
        assert.equal(geometry.choice, 'off');
        assert.equal(geometry.origin, fixtureOrigin);
        assert.equal(geometry.dpr, 1.5);
        assert(geometry.overflow <= 1, tag + ' horizontal overflow');
        assert(start.length && start.every(n => n.visible && n.overflow <= 1), tag + ' ' + JSON.stringify(start));
        if (scroll === '.outcome-scroll') {
          await pane.evaluate(el => { el.scrollTop = el.scrollHeight; });
          const footer = list => list.filter(n => ['home','again'].includes(n.action));
          assert.equal(footer(start).length, 2);
          assert.deepEqual(footer(await measure()), footer(start), tag + ' footer moved while scrolling');
          await pane.evaluate(el => { el.scrollTop = 0; });
        }
      }
      console.log('PASS', name, sizes.length, 'viewports');
    }

    await page.goto(base);
    await page.locator('.arena-column .modes').waitFor();
    assert.equal((await state()).stage, 8);
    assert.match(await page.locator('.feature .rival-intel').innerText(), /敌军情报/);
    assert.match(await action('launch','arena').innerText(), /天梯竞技/);
    assert.match(await action('launch','arena').locator('small').innerText(), /再赢 \d+ 杯进入|已到达最高赛区/);
    assert.match(await action('bounties').innerText(), /红卡碎片|明日零点/);
    await capture('hub', '.campaign-actions button, .net-entry button');
    await capture('modes', '.modes button');
    await action('bounties').tap();
    const panel = page.locator('.modal.bounties');
    await panel.waitFor();
    assert.equal(await panel.locator('button.bounty-row').count(), 3);
    assert(await action('bounty',0).isEnabled());
    for (const i of [1, 2]) assert(await action('bounty',i).isDisabled());
    assert.match(await panel.innerText(), /明日零点轮换/);
    await capture('panel', '.modal.bounties button, .modal.bounties .bounty-forecast', '.modal.bounties');
    await action('close').tap();
    await action('launch','campaign').tap();
    assert.equal((await state()).battle.mode, 'campaign');
    const loss = await settle(false);
    assert(loss.rival?.tip);
    assert.equal(await page.locator('.rival-advice p').innerText(), loss.rival.tip);
    await capture('loss', '.rival-links button, .outcome .actions button', '.outcome-scroll');
    assert(await action('rival-talents').isEnabled());
    assert.equal(await page.locator('.rival-forge').count(),1);
    await action('forge-result').tap();
    await page.locator('.rival-links .promotion-done').waitFor();
    assert.equal(await page.locator('.rival-forge,.forge-copy').count(),0);
    await action('rival-talents').tap();
    assert.equal((await state()).tab, 'talents');
    assert(await page.locator('.branches [data-action=learn]:enabled').first().isVisible());
    await action('tab','battle').tap();
    await action('launch','campaign').tap();
    await settle(false);
    await action('rival-deck').tap();
    assert.equal((await state()).tab, 'deck');
    await action('tab','battle').tap();
    await action('bounties').tap();
    await action('bounty',0).tap();
    assert.equal((await state()).battle.mode, 'bounty');
    const victory = await settle(true);
    assert.equal(victory.bounty?.stars, 1);
    assert.equal(victory.bounty?.reward?.red, 5);
    assert.match(await page.locator('.bounty-result').innerText(), /首通奖励已到账/);
    assert.match(await action('again').innerText(), /英雄/);
    await capture('victory', '.bounty-prize, .bounty-forecast, .outcome .actions button', '.outcome-scroll');
    await action('home').tap();
    await action('bounties').tap();
    assert(await action('bounty',0).isEnabled());
    assert(await action('bounty',1).isEnabled());
    assert(await action('bounty',2).isDisabled());
    assert.deepEqual(errors, []);
    console.log('PASS', evidence.length, 'screenshots at 150%, offline. Output', out);
  } finally {
    fs.writeFileSync(path.join(out,'rivals-ui.json'), JSON.stringify({ errors, evidence }, null, 2));
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });

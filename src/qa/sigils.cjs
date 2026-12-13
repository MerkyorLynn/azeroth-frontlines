const { probePage } = require('./probe.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path'),
  assert = require('node:assert/strict');
async function test() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-sigils-'));
  console.log('QA output', dir);
  const ext = process.env.FRONTLINES_URL;
  if (ext) assert.match(ext, /^http:\/\/127\.0\.0\.1:\d+\/?$/);
  const server = ext ? null : await (await import('vite')).preview({ preview: { host: '127.0.0.1', port: 0 } });
  const url = ext || 'http://127.0.0.1:' + server.httpServer.address().port;
  const errors = [],
    report = {};
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      args: ['--use-gl=angle'],
    });
    const page = await probePage(browser, { viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    const shot = (n) => page.screenshot({ path: path.join(dir, n + '.png') });
    const state = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
    const click = (k, v) =>
      page
        .locator('[data-action="' + k + '"]' + (v == null ? '' : '[data-value="' + v + '"]'))
        .first()
        .click();
    await page.goto(url + '/?hall=1');
    await click('choose-faction', 'horde');
    await click('guide-red');
    await click('guide-deck');
    await click('skip-guide');
    await click('launch', 'practice');
    await page.locator('#field').waitFor();
    assert.equal((await state()).battle.sigils.round, -1);
    await page.evaluate(() => window.__AZEROTH_DEBUG__.startBattle({ mode: 'practice', sigils: true, ai: false }));
    assert.equal((await state()).battle.hand[2], 136);
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle.elapsed >= 22.2, null, {
      timeout: 36000,
    });
    assert.equal((await state()).audio.track, 'bg_war');
    for (const [width, height] of [
      [1360, 880],
      [390, 844],
      [320, 568],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(165);
      const points = await page.evaluate(() => {
        const b = document.querySelector('#field').getBoundingClientRect();
        return Array.from(document.querySelectorAll('.river-sigil:not([hidden])'), (el) => {
          const s = el.getBoundingClientRect(),
            l = el.querySelector('b').getBoundingClientRect();
          return {
            x: (s.x + s.width / 2 - b.x) / b.width,
            y: (s.y + s.height / 2 - b.y) / b.height,
            clip: Math.max(0, b.x - l.x, l.right - b.right),
          };
        });
      });
      console.log(width, JSON.stringify(points));
      assert.equal(points.length, 2);
      for (const [i, p] of points.entries())
        assert(Math.abs(p.x - (i ? 0.72 : 0.28)) < 0.01 && Math.abs(p.y - 0.5) < 0.01 && p.clip < 1.5);
      await shot('sigils-' + width);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
      const d = window.__AZEROTH_DEBUG__;
      if (!d.deploy(2, -4.2, 2.3)) throw Error('deploy');
    });
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle.sigils.counts[0] === 1, null, {
      timeout: 10000,
    });
    await page.waitForTimeout(550);
    const claimed = await state();
    assert.equal(claimed.audio.track, 'xiu3');
    assert(claimed.battle.itemUsed);
    assert.equal(await page.locator('.river-sigil:not([hidden])').count(), 1);
    await page.waitForSelector('.tower-life.foe.sealed');
    const sealed = page.locator('.tower-life.sealed');
    assert.equal(await sealed.count(), 1);
    assert.match(await sealed.textContent(), /^封 [1-7]s · 2/);
    assert.equal(await page.locator('.tower-life.sealed').filter({ hasText: '♛' }).count(), 0);
    await shot('sigil-claimed');
    await page.locator('.myth-cue[data-cast="136"]').waitFor({ state: 'attached', timeout: 16000 });
    await page.waitForTimeout(300);
    await shot('myth-cue');
    const start = (await state()).audio.time;
    await click('arrow');
    await page.waitForTimeout(360);
    const after = await state();
    assert.equal(after.audio.track, 'xiu3');
    assert(after.audio.time > start);
    assert(after.battle.usedSkyArrowThisMatch);
    Object.assign(report, {
      sigils: claimed.battle.sigils,
      graphics: claimed.battle.graphics.motion,
      time: [start, after.audio.time],
      hero: 136,
    });
    const result = await page.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(true));
    assert.deepEqual(result.sigils, [1, 0]);
    await page.waitForTimeout(350);
    await shot('sigils-end');
    assert.equal((await state()).audio.track, 'xiu3');
    await click('again');
    assert.equal((await state()).audio.track, 'bg_war');
    assert.equal((await state()).battle.itemUsed, false);
    assert.deepEqual(errors, []);
    console.log('PASS', JSON.stringify(report));
  } finally {
    await fs.writeFile(path.join(dir, 'results.json'), JSON.stringify({ report, errors }, null, 2));
    await browser?.close();
    await server?.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

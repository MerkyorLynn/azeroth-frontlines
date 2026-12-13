const { probePage } = require('./probe.cjs');
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
(async () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'af-gallery-'));
  console.log('screens', output);
  const server = await (await import('vite')).preview({ preview: { host: '127.0.0.1', port: 0 } });
  const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/?hall=1';
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--use-gl=angle'],
  });
  try {
    const page = await probePage(browser, { viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference' });
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 500));
    });
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    const seen = new Set();
    page.on('response', (r) => {
      if (r.ok()) seen.add(new URL(r.url()).pathname);
    });
    const save = () => page.evaluate(() => JSON.parse(localStorage.getItem('azeroth.frontlines.v4')));
    const click = async (k, v) =>
      page
        .locator('[data-action="' + k + '"]' + (v === undefined ? '' : '[data-value="' + v + '"]'))
        .first()
        .click();
    const shot = async (tag) => {
      await page.waitForTimeout(320);
      await page.screenshot({ path: path.join(output, tag + '.png') });
    };
    const ready = async () => page.waitForSelector('.painted-ready>.epoch-canvas');
    await page.goto(base);
    await ready();
    await shot('hall');
    await click('eras');
    await ready();
    assert.equal((await save()).origins.length, 4);
    await page.reload();
    await ready();
    assert.equal((await save()).origins.length, 4);
    for (const [width, height] of [
      [320, 568],
      [375, 600],
      [390, 844],
      [568, 320],
      [844, 390],
      [1360, 860],
    ]) {
      await page.setViewportSize({ width, height });
      await shot('hall-' + width);
      assert(
        await page.locator('.hall :is(.choice,.epoch-switch,.leader-skill)').evaluateAll(
          (els) =>
            els.length === 5 &&
            els.every((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.top >= 0 &&
                r.bottom <= innerHeight + 0.5 &&
                el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
              );
            }),
        ),
        'hall hit targets ' + width,
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await click('showcase', 136);
    await page.waitForSelector('.showcase-body canvas');
    await page.waitForFunction(() => document.querySelector('.show-plate img')?.naturalWidth > 0);
    assert.equal(await page.locator('.show-plate img').getAttribute('src'), './assets/epochs/136.webp');
    await page.waitForFunction(() =>
      performance.getEntriesByType('resource').some((r) => r.name.endsWith('/era/1136.webp')),
    );
    await click('close');
    await ready();
    await click('choose-faction', 'horde');
    await ready();
    await shot('muster');
    assert(
      (
        await page
          .locator('.briefing [data-id="136"] .painted')
          .first()
          .evaluate((el) => getComputedStyle(el, '::before').backgroundImage)
      ).includes('/assets/epochs/136-card.webp'),
    );
    await click('art-open');
    await ready();
    for (let i = 0; i < 4; i++) {
      const current = await page.locator('.masterwork').getAttribute('data-portrait');
      await shot('origin-' + current);
      const flip = async () => {
        await page.locator('.masterwork [data-action="epoch"]').click();
        await ready();
      };
      await flip();
      await shot('classic-' + current);
      await flip();
      await page.locator('.masterwork [data-action="art-page"]').last().click();
      await ready();
    }
    await click('close');
    await click('guide-sortie');
    await page.waitForSelector('#field canvas');
    assert.equal(await page.locator('.epoch-canvas').count(), 0);
    await shot('field');
    await page.waitForFunction(() =>
      performance.getEntriesByType('resource').some((r) => r.name.endsWith('/era/1144.webp')),
    );
    for (const key of [1136, 1144])
      for (const ext of ['webp', 'bin'])
        assert(seen.has('/assets/motion/era/' + key + '.' + ext), 'missing battle asset ' + key + '.' + ext);
    await page.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(true));
    await page.locator('.outcome details').first().locator('summary').click();
    await shot('drops');
    assert((await page.locator('.drops-grid .shard-track').count()) > 0);
    await click('home');
    await click('tab', 'deck');
    await shot('deck');
    await page.locator('.deck-row [data-action="detail"][data-value="136"]').click();
    await click('upgrade', 136);
    assert.equal((await save()).horde.cards[136].level, 2);
    await click('forge-max', 136);
    assert.equal((await save()).horde.cards[136].level, 15);
    await shot('max');
    await click('close');
    await page.reload();
    assert.equal((await save()).horde.cards[136].level, 15);
    await page.evaluate(() => {
      const key = 'azeroth.frontlines.v4',
        s = JSON.parse(localStorage.getItem(key));
      s.horde.cards[103].shards = 5;
      for (const side of ['horde', 'alliance']) s[side].cards[144].shards = 45;
      localStorage.setItem(key, JSON.stringify(s));
    });
    await page.goto(base.replace('?hall=1', ''));
    await click('tab', 'deck');
    await click('forge-deck');
    await shot('forge-deck');
    const profile = await save();
    assert.equal(profile.horde.cards[103].level, 3);
    assert.equal(profile.horde.cards[103].shards, 1);
    assert.equal(profile.alliance.cards[144].level, 15);
    assert.equal(profile.alliance.cards[144].shards, 0);
    assert(await page.locator('[data-action="forge-deck"]').isDisabled());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await click('open-hall');
    assert.equal(await page.locator('.epoch-canvas').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS epochs and forging');
  } finally {
    await browser.close();
    await server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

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
    const cover = (width, height) => '/assets/ui/commanders-' + (width <= height ? 'tall' : 'wide') + '.webp';
    const checkArt = async (selector, expected) => {
      const background = await page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundImage);
      assert(background.includes(expected), selector + ' ' + background);
      await page.evaluate(async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode();
      }, expected);
    };
    // Hold the entry script so the boot composition is observable even with a warm cache.
    const entry = '**/assets/index-*.js';
    await page.route(entry, (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
    for (const [width, height] of [[1360, 860], [390, 844]]) {
      await page.setViewportSize({ width, height });
      seen.clear();
      await page.goto(base);
      assert.equal(await page.locator('#opening-art,.boot-switch,[data-epoch-stage]').count(), 0);
      const expected = cover(width, height);
      assert.deepEqual([...seen].filter((src) => src.includes('/commanders-')), [expected]);
      await checkArt('#boot-splash', expected);
      await shot('boot-' + width);
    }
    await page.unroute(entry);
    const hallReady = async () => {
      await page.waitForSelector('.hall .choice');
      await page.waitForSelector('#boot-splash', { state: 'detached' });
      assert.equal(await page.locator('.epoch-rail,.epoch-switch,.epoch-canvas,[data-epoch-stage],.epoch-static').count(), 0);
    };
    const noCollage = () =>
      assert.deepEqual([...seen].filter((src) => /[/]assets[/](epochs|ui[/]portraits)[/]/.test(src)), []);
    seen.clear();
    await page.goto(base);
    await hallReady();
    for (const [width, height] of [
      [320, 568],
      [375, 600],
      [390, 844],
      [568, 320],
      [844, 390],
      [1360, 860],
    ]) {
      await page.setViewportSize({ width, height });
      await checkArt('.hall .panorama', cover(width, height));
      await shot('hall-' + width);
      const controls = page.locator('.hall :is(.choice,.leader-skill)');
      assert.equal(await controls.count(), 4);
      for (const el of await controls.all()) {
        assert(await el.evaluate((button) => {
          const r = button.getBoundingClientRect();
          return r.top >= 0 && r.left >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 &&
            button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }), 'hall hit target ' + width);
        await el.click({ trial: true });
      }
      await page.mouse.move(1, 1);
      console.log('hall', width, height, '4/4');
    }
    noCollage();
    await page.setViewportSize({ width: 390, height: 844 });
    await click('choose-faction', 'horde');
    await ready();
    await page.locator('.muster-leader [data-action="epoch"]').click();
    await ready();
    assert.deepEqual((await save()).origins, [136]);
    // Simulate returning with V11's all-origin selection without exposing a global switch.
    await page.evaluate(() => {
      const key = 'azeroth.frontlines.v4';
      const profile = JSON.parse(localStorage.getItem(key));
      profile.origins = [136, 144, 145, 244];
      localStorage.setItem(key, JSON.stringify(profile));
    });
    seen.clear();
    await page.goto(base);
    await hallReady();
    await checkArt('.hall .panorama', cover(390, 844));
    noCollage();
    assert.equal((await save()).origins.length, 4);
    await click('showcase', 136);
    await page.waitForSelector('.showcase-body canvas');
    await page.waitForFunction(() => document.querySelector('.show-plate img')?.naturalWidth > 0);
    assert.equal(await page.locator('.show-plate img').getAttribute('src'), './assets/epochs/136.webp');
    await page.waitForFunction(() =>
      performance.getEntriesByType('resource').some((r) => r.name.endsWith('/era/1136.webp')),
    );
    await click('close');
    await hallReady();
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
    const visited = new Set();
    for (let i = 0; i < 4; i++) {
      const current = await page.locator('.masterwork').getAttribute('data-portrait');
      visited.add(Number(current));
      await shot('origin-' + current);
      const flip = async () => {
        await page.locator('.masterwork [data-action="epoch"]').click();
        await ready();
      };
      await flip();
      assert(!(await save()).origins.includes(Number(current)));
      await shot('classic-' + current);
      await flip();
      assert((await save()).origins.includes(Number(current)));
      await page.locator('.masterwork [data-action="art-page"]').last().click();
      await ready();
    }
    assert.deepEqual(visited, new Set([136, 144, 145, 244]));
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
    for (const origin of [false, true]) {
      await page.locator('.forge-bar [data-action="epoch"]').click();
      assert.equal((await save()).origins.includes(136), origin);
      const art = await page.locator('.deck-row .painted[data-portrait="136"]').first()
        .evaluate((el) => getComputedStyle(el, '::before').backgroundImage);
      assert(art.includes((origin ? '/epochs/' : '/ui/retina/') + '136-card.webp'), art);
    }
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

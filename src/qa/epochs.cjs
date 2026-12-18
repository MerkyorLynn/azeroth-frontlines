const { probePage } = require('./probe.cjs');
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
// Exercise the real cast renderer with the production stylesheet, including the
// partner badge whose .ally class is shared with a friendly cast.
async function checkCastArt(page) {
  const { outputFiles } = await require('esbuild').build({
    stdin: {
      contents: `
        export { Actor } from './src/engine/CombatSim';
        export { BattleCues } from './src/ui/BattleCues';
        export { portrait } from './src/ui/common';
      `,
      resolveDir: process.cwd(),
    },
    bundle: true, format: 'iife', globalName: 'cueFixture', write: false,
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.addScriptTag({ content: outputFiles[0].text });
  const result = await page.evaluate(async () => {
    const { Actor, BattleCues, portrait } = window.cueFixture;
    const root = document.createElement('section');
    root.innerHTML = '<div class="map-label"><span class="cast-title"></span></div>' +
      '<div class="details"><div class="tactic"><button class="ally">' + portrait(201) + '</button></div></div>';
    document.body.append(root);
    const badge = getComputedStyle(root.querySelector('.details .portrait')).width;
    const sim = { elapsed: 0, store: { data: { origins: [] } } };
    const cues = new BattleCues(sim, root, root);
    const samples = [];
    for (const id of [136, 144, 145, 244]) {
      for (const origin of [false, true]) {
        sim.store.data.origins = origin ? [id] : [];
        for (const side of [0, 1]) {
          sim.elapsed += 3;
          sim.onFx({ signature: id, from: Object.assign(Object.create(Actor.prototype), { side }) });
          const plate = root.querySelector('.myth-cue.' + (side ? 'enemy' : 'ally') + ' .portrait');
          const box = plate.getBoundingClientRect();
          const src = getComputedStyle(plate, '::before').backgroundImage.slice(5, -2);
          const img = new Image();
          img.src = src;
          await img.decode();
          samples.push({ id, origin, side, width: box.width, height: box.height, path: new URL(src).pathname, pixels: img.naturalWidth });
        }
      }
    }
    sim.elapsed += 2;
    cues.update('');
    const cleared = !root.querySelector('.myth-cue');
    const img = new Image();
    img.src = samples.find(s => s.id === 136 && s.origin).path;
    await img.decode();
    cues.images.set(136, img);
    const release = [];
    img.decode = () => new Promise((resolve, reject) => release.push({resolve, reject}));
    function recast() {
      sim.elapsed += 2;
      sim.onFx({ signature: 136 });
      return root.querySelector('.myth-cue.ally .portrait');
    }
    const first = recast(), second = recast();
    const deferred = second.style.visibility === 'hidden' && !!root.querySelector('.myth-cue strong');
    release[0].resolve();
    await Promise.resolve();
    const separate = !first.isConnected && second.style.visibility === 'hidden';
    release[1].reject(new Error('decode unavailable'));
    await Promise.resolve();
    const fallback = second.style.visibility === '';
    const third = recast();
    release[2].resolve();
    await Promise.resolve();
    const restored = third.style.visibility === '';
    const last = recast();
    cues.destroy();
    release[3].resolve();
    await Promise.resolve();
    const disposed = !last.isConnected && !root.querySelector('.myth-cue') && !cues.images.size;
    root.remove();
    return { samples, badge, cleared, deferred, separate, fallback, restored, disposed };
  });
  assert.equal(result.badge, '30px');
  assert(result.cleared);
  assert(result.deferred && result.separate && result.fallback && result.restored && result.disposed);
  console.log('PASS async portrait decode, replacement, fallback, success and disposal');
  assert.equal(result.samples.length, 16);
  for (const s of result.samples) {
    assert(s.width === 340 && Math.abs(s.height - 410) < 1, JSON.stringify(s));
    assert(s.pixels >= 680 && s.path.endsWith((s.origin ? '/epochs/' : '/ui/ultimates/') + s.id + '.webp'), JSON.stringify(s));
  }
  console.log('PASS cast art, 16 hero/era/side combinations, partner badge and cleanup');
}

(async () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'af-gallery-'));
  console.log('screens', output);
  const server = await (await import('vite')).preview({ preview: { host: '127.0.0.1', port: 0 } });
  const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/?hall=1';
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH,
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
    const ready = async () => page.waitForFunction(() => {
      const host = document.querySelector('.masterwork') || document.querySelector('.muster-portrait');
      const c = host?.querySelector('.epoch-canvas');
      if (!host?.classList.contains('painted-ready') || !c || host.hasAttribute('aria-busy')) return false;
      return !host.dataset.form || c.dataset.source === host.querySelector('img')?.dataset.source;
    });
    const cover = (width, height) => '/assets/ui/commanders-' + (width <= height ? 'tall' : 'wide') + '.webp';
    const checkArt = async (selector, expected) => {
      const background = await page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundImage);
      assert(background.includes(expected + '?v=26'), selector + ' ' + background);
      await page.evaluate(async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode();
      }, expected + '?v=26');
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
    assert.equal(await page.locator('.show-plate img').getAttribute('src'), './assets/epochs/136.webp?v=24');
    await page.waitForFunction(() =>
      performance.getEntriesByType('resource').some((r) => r.name.endsWith('/v24/1136.webp')),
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
      const flip = async (form) => {
        const prior = (await save()).origins;
        await page.locator('.masterwork [data-action="art-form"][data-value="'+form+'"]').click();
        await ready();
        assert.deepEqual((await save()).origins, prior);
        await page.locator('.masterwork [data-action="epoch"]').click();
        await ready();
      };
      await flip('present');
      assert(!(await save()).origins.includes(Number(current)));
      await shot('classic-' + current);
      await flip('origin');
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
    // The neutral champion is not part of V38's first-battle bond.
    await page.waitForFunction(() => {
      const m = window.__AZEROTH_DEBUG__.getState().battle.graphics.motion;
      return m.loaded > 8 && m.loaded === m.requested && m.loaded === m.interpolated;
    });
    assert(!(await save()).horde.deck.includes(144));
    for (const ext of ['webp', 'bin']) {
      assert(seen.has('/assets/motion/v24/1136.' + ext));
      assert(!seen.has('/assets/motion/v18/1144.' + ext));
    }
    await page.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(true));
    await page.locator('.outcome details:has(.drops-grid)').locator('summary').click();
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
      // Put 144 into play explicitly for the cross-faction forge and atlas checks.
      s.horde.deck[7] = 144;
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
    await page.evaluate(() => window.__AZEROTH_DEBUG__.startBattle({mode:'practice',ai:false}));
    await page.waitForSelector('#field canvas');
    await page.waitForFunction(() =>
      performance.getEntriesByType('resource').some((r) => r.name.endsWith('/v18/1144.webp')),
    );
    for (const key of [1136, 1144])
      for (const ext of ['webp', 'bin'])
        assert(seen.has('/assets/motion/' + (key === 1136 ? 'v24/' : 'v18/') + key + '.' + ext), 'missing battle asset ' + key + '.' + ext);
    await page.evaluate(() => window.__AZEROTH_DEBUG__.go('battle'));
    await checkCastArt(page);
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

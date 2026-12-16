const { probePage, fixtureURL, mountCandidate } = require('./probe.cjs');
// Build first. Use a private offline context with an unreachable origin.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function run() {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-webgl-'));
  console.log('QA output', out);
  let browser, page;
  const errors = [],
    log = {};
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH,
      args: ['--use-gl=angle', '--autoplay-policy=no-user-gesture-required'],
    });
    log.browser = browser.version();
    log.clock = 'native requestAnimationFrame';
    page = await probePage(browser, { offline:true, viewport: { width: 1360, height: 880 } });
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    const state = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
    const click = (action, value = '') =>
      page
        .locator('[data-action="' + action + '"]' + (value === '' ? '' : '[data-value="' + value + '"]'))
        .first()
        .click();
    const shot = async (name) => {
      await page.waitForTimeout(260);
      await page.screenshot({ path: path.join(out, name + '.png') });
    };
    const verifyIsolation = await mountCandidate(page);
    await page.goto(fixtureURL);
    await page.waitForFunction(() => {
      const d = window.__AZEROTH_DEBUG__?.getState(),
        c = document.documentElement.classList;
      return (
        d?.loadedArenas.length === 6 &&
        d.loadedSpriteSheets.length === 20 &&
        c.contains('has-towersNorth') &&
        c.contains('has-hall')
      );
    });
    await shot('hall');
    await page.setViewportSize({ width: 390, height: 844 });
    await shot('mobile-hall');
    await page.setViewportSize({ width: 1360, height: 880 });
    await click('choose-faction', 'horde');
    await click('skip-guide');
    await page.locator('.paint img, .thumbs img').evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode())));
    assert.equal(await page.locator('.thumbs img').count(), 6);
    await shot('hub');
    log.regression = await page.evaluate(() => window.__AZEROTH_DEBUG__.verifyIntegration());
    assert(log.regression.pass);
    const hordeOwned = (await state()).owned;
    assert.equal(hordeOwned.length, 55);
    assert.deepEqual(hordeOwned.filter(id => id >= 151 && id <= 154).sort(), [151,152,153,154]);
    assert(hordeOwned.includes(136) && hordeOwned.includes(144) && hordeOwned.includes(145));
    console.log('Isolated tests', log.regression);
    await click('launch', 'practice');
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle.graphics?.points === 160);
    log.gpu = await page.evaluate(() => {
      const gl = document.querySelector('#field canvas').getContext('webgl2');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    });
    log.maps = [];
    for (const id of (await state()).loadedArenas) {
      await page.evaluate((id) => window.__AZEROTH_DEBUG__.setArena(id), id);
      await shot(id);
      const b = (await state()).battle,
        g = b.graphics;
      assert.equal(g.texture, 'map-' + id);
      assert.deepEqual([g.repeatY, g.offsetY], [1, 0]);
      assert.equal(g.uBiomeMode, id === 'blackrock' ? 1 : id === 'icecrown' ? 2 : 0);
      assert(g.webgl2 && g.points === 160 && g.uTime > 0);
      assert.deepEqual(g.dimensions, [1024, 1536]);
      assert.deepEqual(
        b.towers.map((a) => [Math.round(a.u * 100), Math.round(a.v * 100)]),
        [
          [28, 77],
          [72, 77],
          [50, 85],
          [28, 23],
          [72, 23],
          [50, 15],
        ],
      );
      log.maps.push(g);
    }
    console.log('Maps verified', log.gpu);
    await page.evaluate(() => window.__AZEROTH_DEBUG__.go('battle'));
    // Serve a real truncated response on the first attempt, then the real image.
    // Release the retry after observing the fallback. The timeout is a
    // teardown safety net, not a delay in the successful path.
    let attempts = 0, releaseRetry;
    const fallbackChecked = new Promise(resolve => { releaseRetry = resolve; });
    const deadline = setTimeout(releaseRetry, 15000);
    deadline.unref();
    await page.route('**/royale-battlefield-icecrown.jpg*', async (route) => {
      if (++attempts === 1)
        await route.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from([255, 216, 255, 224]) });
      else { await fallbackChecked; await route.fallback(); }
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.classList.contains('has-map-elwynn_durotar'));
    await page.evaluate(() =>
      window.__AZEROTH_DEBUG__.startBattle({ mode: 'practice', arenaId: 'icecrown', faction: 'alliance', ai: false }),
    );
    const first = (await state()).battle.graphics;
    assert.equal(first.texture, 'map-elwynn_durotar');
    assert.deepEqual([first.repeatY, first.offsetY], [1, 0]);
    assert(attempts > 0);
    clearTimeout(deadline);
    releaseRetry();
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle.graphics.texture === 'map-icecrown');
    log.recovery = [first, (await state()).battle.graphics];
    assert.equal(log.recovery[1].repeatY, 1);
    await page.evaluate(() => window.__AZEROTH_DEBUG__.setArena('durotar_elwynn'));
    const alliance = (await state()).battle.graphics;
    assert.equal(alliance.texture, 'map-elwynn_durotar');
    assert.deepEqual([alliance.repeatY, alliance.offsetY], [1, 0]);
    await shot('alliance');
    await page.evaluate(() => window.__AZEROTH_DEBUG__.switchFaction('horde'));
    await page.setViewportSize({ width: 390, height: 844 });
    await shot('mobile-hub');
    await click('map', 4);
    await click('launch', 'practice');
    await shot('mobile-combat');
    await click('card', 0);
    await page.locator('#field').click({ position: { x: 105, y: 360 } });
    assert.equal((await state()).battle.units.filter((u) => u.id === 101).length, 2);
    await click('arrow');
    await shot('flare');
    assert((await state()).battle.graphics.impulses > 0);
    assert.equal(await page.evaluate(() => window.__AZEROTH_DEBUG__.fireSkyArrow()), false);
    await click('exit');
    await click('again');
    await click('exit');
    assert.equal((await state()).arenaPoints, 220);
    await click('double');
    await page.locator('dialog button').click();
    assert.equal((await state()).daily.adsWatchedToday, 0);
    await click('double');
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().daily.adsWatchedToday === 1);
    assert.equal((await state()).arenaPoints, 275);
    await shot('settlement');
    await click('home');
    await click('tab', 'honorShop');
    await shot('shop');
    await click('shards', 134);
    assert.equal((await state()).arenaPoints, 200);
    await click('detail', 134);
    await click('equip');
    await click('swap', 0);
    assert.equal((await state()).deck[0], 134);
    await click('tab', 'deck');
    await shot('deck');
    await click('rarity', 3);
    await click('role', 'flying');
    assert.equal(await page.locator('.grid-cards .unit').count(), 2);
    await click('tab', 'talents');
    await page.locator('#hero').selectOption('134');
    await click('learn', 0);
    assert.equal((await state()).talentPoints, 5);
    await shot('talents');
    await click('tree', 0);
    assert.equal(await page.locator('[data-action=learn]').count(), 18);
    await click('tab', 'records');
    assert.equal(await page.locator('.record').count(), 2);
    await click('track', 2);
    await shot('records');
    await click('tab', 'battle');
    const beforeGift = await state();
    await click('gift');
    await click('gift', 144);
    const afterGift = await state();
    assert.equal(afterGift.heroShards[144] - beforeGift.heroShards[144], 45);
    assert.equal(afterGift.talentPoints - beforeGift.talentPoints, 12);
    assert.equal(await page.locator('[data-value=chess],.chess,.tavern-game').count(), 0);
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some(e => e.name.includes('chessboard.jpg'))), false);
    assert.equal(await page.locator('[data-action=switch]').count(), 1);
    // Both matches can drop a random high-rarity shard, including a neutral hero.
    const beforeCampaign = (await state()).heroShards;
    await click('launch', 'campaign');
    const report = await page.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(true));
    await page.locator('[data-action=guide-talents]').first().waitFor();
    const awarded = (await state()).heroShards;
    for (const id of [144, 145]) assert.equal(awarded[id], beforeCampaign[id] + (report.rewards.drops[id] ?? 0));
    await click('home');
    await click('switch');
    const allianceOwned = (await state()).owned;
    assert.equal(allianceOwned.length, 55);
    assert.deepEqual(allianceOwned.filter(id => id >= 251 && id <= 254).sort(), [251,252,253,254]);
    assert.equal(new Set([...hordeOwned,...allianceOwned]).size,108);
    assert.deepEqual(hordeOwned.filter(id => allianceOwned.includes(id)).sort(), [144,145]);
    assert(allianceOwned.includes(244) && allianceOwned.includes(144) && allianceOwned.includes(145));
    const switched = (await state()).heroShards;
    for (const id of [144, 145]) assert.equal(switched[id], awarded[id]);
    await page.reload();
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__?.getState().faction === 'alliance');
    const restored = (await state()).heroShards;
    for (const id of [144, 145]) assert.equal(restored[id], awarded[id]);
    await page.evaluate(() => {
      window.azerothRewardedVideo = () => Promise.resolve(true);
    });
    await click('ad-arrow');
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().daily.canClaimArrow === false);
    await click('tab', 'deck');
    await click('detail', 201);
    for (let n = 3; n <= 10; n++) {
      await click('training');
      await page.waitForFunction((n) => window.__AZEROTH_DEBUG__.getState().daily.adsWatchedToday === n, n);
    }
    assert(await page.locator('[data-action=training]').isDisabled());
    await click('upgrade');
    await click('close');
    log.daily = (await state()).daily;
    console.log('Daily limit', log.daily);
    await page.setViewportSize({ width: 1360, height: 880 });
    await page.evaluate(() =>
      window.__AZEROTH_DEBUG__.startBattle({ faction: 'horde', mode: 'practice', arenaId: 'durotar_elwynn' }),
    );
    await click('arrow');
    await click('card', 1);
    await page.locator('#field').click({ position: { x: 154, y: 547 } });
    // Warm up each new texture before measuring. Do not capture screenshots during these windows.
    log.frames = [];
    for (const id of (await state()).loadedArenas) {
      await page.evaluate((id) => window.__AZEROTH_DEBUG__.setArena(id), id);
      await page.waitForTimeout(600);
      const sample = await page.evaluate(async () => {
        const d = window.__AZEROTH_DEBUG__,
          before = d.getState();
        const times = [];
        return new Promise((resolve) => {
          let last = 0;
          function frame(now) {
            if (last) times.push(now - last);
            last = now;
            if (times.length < 180) {
              requestAnimationFrame(frame);
              return;
            }
            const sorted = times.sort((a, b) => a - b),
              elapsed = times.reduce((a, b) => a + b, 0),
              end = d.getState();
            resolve({
              id: end.battle.arenaId,
              frames: times.length,
              elapsed: +elapsed.toFixed(1),
              fps: +((1000 * times.length) / elapsed).toFixed(2),
              p95: +sorted[170].toFixed(2),
              p99: +sorted[178].toFixed(2),
              max: +sorted[179].toFixed(2),
              over25: sorted.filter((n) => n > 25).length,
              drawCalls: end.battle.graphics.drawCalls,
              units: [before.battle.units.length, end.battle.units.length],
            });
          }
          requestAnimationFrame(frame);
        });
      });
      log.frames.push(sample);
      console.log(JSON.stringify(sample));
      await page.evaluate(() => {
        const d = window.__AZEROTH_DEBUG__;
        d.deploy(1, 4.2, 4.9);
        d.deploy(2, -4.2, 5.8);
      });
    }
    assert.equal(log.frames.length, 6);
    for (const s of log.frames) {
      assert.equal(s.frames, 180);
      assert.equal(s.fps.toFixed(1), '60.0', s.id + ' fps');
      assert(s.p99 < 18, s.id + ' p99');
      assert.equal(s.over25, 0, s.id + ' over25');
      assert(s.drawCalls > 0 && s.drawCalls <= 18, s.id + ' draw calls');
    }
    assert.deepEqual(errors, []);
    await verifyIsolation();
    log.pass = true;
  } catch (e) {
    if (page && !page.isClosed()) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    throw e;
  } finally {
    await browser?.close();
    await fs.writeFile(path.join(out, 'report.json'), JSON.stringify({ ...log, errors }, null, 2));
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

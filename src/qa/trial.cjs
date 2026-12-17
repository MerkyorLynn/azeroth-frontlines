const { probePage, mountCandidate, fixtureURL } = require('./probe.cjs');
// Run after build with the project Playwright dependency. No user profile or server required.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
async function trial() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-trial-'));
  console.log('Trial QA', dir);
  let browser, page;
  const state = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
  const shot = (name) => page.screenshot({ path: path.join(dir, name + '.png') });

  const errors = [],
    report = { tracks: [], errors };
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH,
      args: ['--use-gl=angle', '--autoplay-policy=no-user-gesture-required'],
    });
    page = await probePage(browser, { offline: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.addInitScript(() => {
      const connect = AudioContext.prototype.createMediaElementSource;
      window.players = [];
      window.starts = [];
      const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
      Object.defineProperty(HTMLMediaElement.prototype, 'src', {
        ...src,
        set(url) {
          if (this instanceof HTMLAudioElement) window.starts.push(url.split('/').pop());
          src.set.call(this, url);
        },
      });
      AudioContext.prototype.createMediaElementSource = function (media) {
        const node = connect.call(this, media),
          meter = this.createAnalyser();
        node.connect(meter);
        window.players.push({ media, meter });
        return node;
      };
    });
    const click = (a, v) =>
      page
        .locator('[data-action="' + a + '"]' + (v == null ? '' : '[data-value="' + v + '"]'))
        .first()
        .click();
    const verify = async (name) => {
      await page.waitForFunction((name) => {
        const { media, meter } = window.players[0] ?? {};
        if (!media || media.paused || !media.currentSrc.endsWith('/' + name + '.mp3') || media.currentTime < 0.15)
          return false;
        const v = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(v);
        return v.some((x) => Math.abs(x) > 0.001);
      }, name);
      const info = await page.evaluate(() => {
        const { media, meter } = window.players[0],
          v = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(v);
        return {
          file: media.currentSrc.split('/').pop(),
          time: media.currentTime,
          peak: Math.max(...v.map(Math.abs)),
          players: window.players.length,
        };
      });
      assert.equal(info.players, 1);
      report.tracks.push(info);
      console.log(info);
    };
    const verifyIsolation = await mountCandidate(page);
    await page.goto(fixtureURL);
    await page.waitForSelector('.hall');
    await page.keyboard.press('Shift');
    await verify('mm_title');
    await click('choose-faction', 'horde');
    await click('skip-guide');
    await verify('bg_normal');
    for (const [tab, name] of [
      ['honorShop', 'gu'],
      ['talents', 'mm_fortress'],
      ['records', 'mm_wilderness'],
      ['battle', 'bg_normal'],
    ]) {
      await click('tab', tab);
      await verify(name);
    }
    assert.equal(await page.locator('[data-action=preview],[data-action=classic],[data-action=banners-only]').count(),0);
    await shot('practice-options');
    await page.evaluate(() => window.__AZEROTH_DEBUG__.startBattle({ mode: 'practice', banners: false, ai:false }));
    assert.equal(await page.locator('.signal').count(), 0);
    assert.equal((await state()).battle.banners, undefined);
    await page.evaluate(() => window.__AZEROTH_DEBUG__.startBattle({ mode: 'practice', ai: false }));
    await verify('bg_war');
    report.layout = [];
    for (const [width, height] of [
      [320, 568],
      [375, 667],
      [430, 932],
      [1360, 768],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(130);
      const rects = await page.evaluate(() =>
        Array.from(
          document.querySelectorAll('.battle-hud,#field,.console,.signal,#arrow,.hand button,.upcoming,.elixir'),
        ).map((e) => {
          const { top, left, bottom, right } = e.getBoundingClientRect();
          return [e.id || e.className, left, top, right, bottom];
        }),
      );
      report.layout.push({ width, height, rects });
      assert.equal(await page.locator('.hand [data-action=card]').count(), 4);
      for (const [el, l, t, r, b] of rects)
        assert(
          l >= -1 && t >= -1 && r <= width + 1 && b <= height + 1,
          JSON.stringify({ el, width, height, l, t, r, b }),
        );
    }
    const starts = () => page.evaluate(() => window.starts.slice());
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle.elapsed > 8.1);
    await click('banner', 1);
    assert.equal((await state()).battle.itemUsed, false);
    assert.equal((await state()).audio.track, 'bg_war');
    const ordinary = (await starts()).length;
    const field = await page.locator('#field').boundingBox();
    const card = await page.locator('.hand [data-action=card]').first().boundingBox();
    const aim = async (y) => {
      await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
      await page.mouse.down();
      await page.mouse.move(field.x + field.width * 0.28, field.y + field.height * y, { steps: 9 });
      assert.equal(await page.locator('.aim rect').getAttribute('width'), '1');
      assert(+(await page.locator('.aim circle').getAttribute('r')) > 0);
      return page.locator('.aim').evaluate((el) => el.style.color);
    };
    const before = (await state()).battle.hand;
    assert.equal(await aim(0.25), 'rgb(255, 119, 85)');
    await page.mouse.up();
    assert.deepEqual((await state()).battle.hand, before);
    assert.equal(await aim(0.65), 'rgb(115, 255, 223)');
    await page.waitForTimeout(1400);
    await shot('aim');
    await page.mouse.up();
    assert.notDeepEqual((await state()).battle.hand, before);
    // The V38 formation opens with a single shield guard. Deploy its ranged
    // escort as well so this still exercises two live instances in one batch.
    const next = (await state()).battle.hand;
    const escort = next.indexOf(104);
    assert(escort >= 0, 'starter escort missing');
    await page.locator('.hand [data-action=card]').nth(escort).click();
    await page.mouse.click(field.x + field.width * 0.28, field.y + field.height * 0.74);
    assert.notDeepEqual((await state()).battle.hand, next);
    await page.waitForSelector('.signal.ready');
    await click('banner', -1);
    await verify('xiu3');
    await page.waitForTimeout(450);
    await shot('rally');
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle.banners[0].hits === 1);
    report.rally = (await state()).battle.banners;
    report.graphics = (await state()).battle.graphics;
    assert.equal(report.rally[0].used, 1);
    assert(report.graphics.motion.batched >= 2);
    await shot('crossing');
    const timeBefore = (await state()).audio.time;
    await click('arrow');
    assert((await state()).battle.usedSkyArrowThisMatch);
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().audio.time > 9.5);
    const timeAfter = (await state()).audio.time;
    assert(timeAfter > timeBefore);
    assert.equal((await state()).audio.track, 'xiu3');
    report.practiceMusic = { changes: (await starts()).slice(ordinary), timeBefore, timeAfter };
    assert.deepEqual(report.practiceMusic.changes, ['xiu3.mp3']);
    await click('exit');
    assert.equal((await state()).audio.track, 'xiu3');
    await page.waitForTimeout(400);
    await shot('trial-result');
    await click('again');
    await verify('bg_war');
    assert.equal((await state()).battle.itemUsed, false);
    const stock = (await state()).daily.skyArrowCount;
    await page.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(true));
    assert.equal((await state()).daily.skyArrowCount,stock+1);
    await click('home');
    assert.equal(await page.locator('[data-action=ad-arrow]').count(),0);
    await page.evaluate(() => window.__AZEROTH_DEBUG__.startBattle({ mode: 'boss_raid', ai: false }));
    await verify('getReward');
    const bossStart = (await starts()).length;
    assert(await page.locator('#arrow').isDisabled());
    await page.locator('#arrow:enabled').waitFor({timeout:45000});
    assert((await state()).battle.elapsed >= 28 - 1e-8);
    await click('arrow');
    await verify('xiu3');
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().audio.time > 9.5);
    assert.equal((await state()).audio.track, 'xiu3');
    report.bossMusic = { changes: (await starts()).slice(bossStart), time: (await state()).audio.time };
    assert(report.bossMusic.time > 8.5);
    assert.deepEqual(report.bossMusic.changes, ['xiu3.mp3']);
    await page.evaluate(() => window.__AZEROTH_DEBUG__.startBattle({ mode: 'campaign', stage: 60 }));
    await verify('getReward');
    await page.evaluate(() => window.__AZEROTH_DEBUG__.go('records'));
    await verify('mm_wilderness');
    assert.equal(await page.locator('.tracks .selected').getAttribute('data-value'), '1');
    await click('track', 9);
    await verify('mm_noah');
    assert.equal(await page.locator('.tracks .selected').getAttribute('data-value'), '9');
    await shot('jukebox');
    await click('track', 3);
    await verify('mm_march');
    await page.evaluate(() => window.__AZEROTH_DEBUG__.go('battle'));
    await verify('bg_normal');
    await click('mute');
    assert.equal((await state()).audio.playing, false);
    await click('mute');
    await verify('bg_normal');
    report.audio = (await state()).audio;
    report.musicChanges = await starts();
    console.log(report.practiceMusic, report.bossMusic);
    assert.equal(report.audio.loaded, 38);
    assert(report.audio.stereo.every((n) => n > 0));
    assert(report.audio.peakVoices <= 24);
    assert.deepEqual(errors, []);
    const hallUrl = fixtureURL + '?hall=1';
    await page.goto(hallUrl);
    await page.waitForSelector('.hall');
    assert.equal((await state()).canSwitch, true);
    await click('choose-faction', 'alliance');
    await page.waitForSelector('.home');
    assert.equal((await state()).faction, 'alliance');
    assert.equal(await page.locator('[data-action=switch],[data-action=open-hall]').count(), 2);
    await click('switch');
    assert.equal((await state()).faction, 'horde');
    assert.equal((await state()).firstStep, 'paused');
    await click('launch', 'campaign');
    assert.equal((await state()).battle.stageNumber, 1);
    await page.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(false));
    assert.equal((await state()).canSwitch, true);
    assert.equal((await state()).firstStep, 'talent');
    await page.goto(hallUrl);
    await page.waitForSelector('.hall');
    assert.equal((await state()).faction, 'horde');
    await verifyIsolation();
    assert.deepEqual(errors, []);
    report.pass = true;
    console.log(report.audio, report.rally, report.graphics.motion);
  } catch (e) {
    if (page) {
      await shot('failure').catch(() => {});
      console.error(
        await state()
          .then((s) => s.audio)
          .catch(() => null),
      );
    }
    throw e;
  } finally {
    await fs.writeFile(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));
    await browser?.close();
  }
}
trial().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

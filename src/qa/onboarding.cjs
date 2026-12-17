const { probePage } = require('./probe.cjs');
// Exercise real UI controls in a new, disposable browser profile per faction.
// Only the outcome is accelerated. All rewards, saves and level-ups run normally.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function run() {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-intro-'));
  console.log('QA output', out);
  const external = process.env.FRONTLINES_URL;
  if (external) assert.match(external, /^http:\/\/127\.0\.0\.1:\d+\/?$/);
  const server = external ? null : await (await import('vite')).preview({ preview: { host: '127.0.0.1', port: 0 } });
  const origin = external || 'http://127.0.0.1:' + server.httpServer.address().port;
  const errors = [],
    report = [];
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH,
      args: ['--use-gl=angle'],
    });
    for (const faction of ['horde', 'alliance']) {
      const win = faction === 'horde',
        leader = win ? 136 : 244;
      const page = await probePage(browser, { viewport: { width: 1360, height: 860 } });
      page.setDefaultTimeout(6500);
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      const get = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
      const action = (name, value) =>
        page.locator('[data-action="' + name + '"]' + (value == null ? '' : '[data-value="' + value + '"]')).first();
      const click = (a, v) => action(a, v).click();
      const readCards = () => page.locator('.briefing [data-id]').evaluateAll((els) => els.map((el) => +el.dataset.id));
      const shot = async (name) => {
        await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(out, faction + '-' + name + '.png') });
      };
      const reload = async () => {
        await page.reload();
        await page.waitForFunction(() => window.__AZEROTH_DEBUG__?.getState().loadedSpriteSheets.length === 20);
      };
      const layout = async (step) => {
        await page.waitForTimeout(900);
        for (const [width, height] of [
          [1360, 860],
          [390, 844],
          [320, 568],
          [844, 390],
          [568, 320],
          [667, 375],
          [375, 667],
          [852, 393],
          [1280, 720],
          [1280, 750],
          [1366, 768],
          [768, 1024],
          [1024, 768],
          [1920, 1080],
        ]) {
          await page.setViewportSize({ width, height });
          const v = await page.evaluate(() => {
            const pane = document.querySelector('.briefing'),
              btn = pane.querySelector('.brief-primary');
            const rect = btn.getBoundingClientRect();
            return [
              pane.scrollWidth - pane.clientWidth,
              pane.scrollHeight - pane.clientHeight,
              Math.round(rect.bottom),
              getComputedStyle(pane.querySelector('.oath-painting') || pane.querySelector('.brief-art'))
                .backgroundImage,
            ];
          });
          if (v[0] > 1 || v[1] > 2 || v[2] > height || !v[3].includes('.webp'))
            errors.push([faction, step, width, height, v]);
          if ([1360, 390, 568, 844, 768, 320].includes(width)) await shot(step + '-' + width);
        }
        await page.setViewportSize(win ? { width: 1360, height: 860 } : { width: 390, height: 844 });
      };
      await page.goto(origin + '/?hall=1');
      await page.waitForSelector('.hall');
      await click('choose-faction', faction);
      const before = await get();
      assert.equal(before.firstStep, 'red');
      assert.equal(before.faction, faction);
      assert.equal((await readCards())[3],leader); assert.equal(new Set(await readCards()).size,8);
      await click('switch');
      assert.notEqual((await get()).faction, faction);
      await click('open-hall');
      await click('choose-faction', faction);
      assert.equal((await readCards())[3],leader); assert.equal(new Set(await readCards()).size,8);
      await layout('red');
      // The card well uses a dedicated UI plate. The gallery below must still decode the full painting.
      assert.deepEqual(
        await page.locator('.briefing [data-id="' + leader + '"] .hs-portrait-well .painted').first().evaluate(async (el) => {
          const photo = new Image();
          photo.src = getComputedStyle(el, '::before').backgroundImage.slice(5, -2);
          await photo.decode();
          return [photo.naturalWidth, photo.naturalHeight, new URL(photo.src).pathname];
        }),
        [512, 768, '/assets/ui/retina/' + leader + '-card.webp'],
      );
      await click('art-open');
      const seen = new Set();
      const commanders = [136,144,145,151,244,251];
      for (let k = 0; k < commanders.length; k++) {
        const gallery = page.locator('.masterwork:not([aria-busy])');
        const id = Number(await gallery.getAttribute('data-portrait'));
        if (!k) assert.equal(id, leader);
        seen.add(id);
        assert.deepEqual(
          await gallery.locator('.art-window > img').evaluate(async (img) => {
            await img.decode();
            return [img.naturalWidth, img.naturalHeight];
          }),
          [1024, 1536],
        );
        if (!k) await shot('gallery');
        await page.keyboard.press('ArrowRight');
      }
      assert.deepEqual([...seen].sort((a,b)=>a-b),commanders);
      await page.keyboard.press('Escape');
      assert.equal((await get()).firstStep, 'red');
      assert.equal((await get()).talentPoints, before.talentPoints);
      await click('guide-red');
      const claimed = await get();
      assert.equal(claimed.talentPoints - before.talentPoints, 12);
      assert.equal(claimed.heroShards[leader] - before.heroShards[leader], 45);
      assert.equal(claimed.day.gift, true);
      const trio = faction==='alliance' ? [245,240,226] : [134,135,143];
      assert.deepEqual([claimed.deck[2],claimed.deck[4],claimed.deck[6]],trio);
      for(const id of trio) assert.equal(claimed.heroShards[id]-before.heroShards[id],15);
      await shot('receipt');
      assert.match(await page.locator('.briefing [role=status]').textContent(), /45.*12/);
      assert.equal(await page.locator('#message.show').count(), 0);
      await click('skip-guide');
      assert.deepEqual((await get()).deck, claimed.deck);
      assert.equal(await page.locator('[data-action="switch"],[data-action="open-hall"]').count(), 2);
      const viewport = page.viewportSize();
      for (const width of [320, 390, 625, 1360]) {
        await page.setViewportSize({ width, height: 800 });
        const measured = await page
          .locator('.home header')
          .evaluate((el) => [el.scrollWidth - el.clientWidth, el.querySelector('[data-action=switch]').innerText]);
        assert.equal(measured[0], 0, 'header at ' + width);
        assert.equal(measured[1], win ? '部落 ⇄ 联盟' : '联盟 ⇄ 部落');
      }
      await page.setViewportSize(viewport);
      await click('switch');
      assert.notEqual((await get()).faction, faction);
      await click('open-hall');
      await click('choose-faction', faction);
      assert.equal((await get()).firstStep, 'paused');
      await reload();
      assert.equal(await page.locator('.hall').count(), 0);
      await click('open-guide');
      await click('guide-red');
      assert.equal((await get()).talentPoints, claimed.talentPoints);
      assert.equal((await get()).heroShards[leader], claimed.heroShards[leader]);
      await reload();
      assert.equal((await get()).firstStep, 'deck');
      const preview = await readCards();
      assert.equal(new Set(preview).size, 8);
      assert.equal(preview[3], leader);assert.equal(preview[4],trio[1]);
      assert(preview.every((id) => claimed.owned.includes(id)));
      await layout('deck');
      await click('guide-deck');
      assert.deepEqual((await get()).deck, preview);
      assert.deepEqual(await readCards(), preview.slice(0, 4));
      await reload();
      assert.equal((await get()).firstStep, 'ready');
      await layout('ready');
      await click('guide-fight');
      const started = await get();
      assert.equal(started.battle.mode, 'campaign');
      assert.equal(started.battle.stage, 1);
      assert.deepEqual(started.battle.hand, preview.slice(0, 4));
      assert.equal(started.canSwitch, true);
      await shot('field');
      const markers = page.locator('.deploy-target.ready:visible');
      const deploy = async (slot, n, pos = 0) => {
        await page.locator(`.suggested[data-value="${slot}"]`).waitFor({ timeout: 20000 });
        await click('card', slot);
        assert.equal(await markers.count(), n);
        if (!slot) await shot('aim');
        const rect = await markers.nth(pos).boundingBox();
        await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
        assert.notEqual((await get()).battle.hand[slot], preview[slot]);
      };
      await deploy(0, 1);
      await deploy(1, 1);
      const charged = (await get()).battle;
      assert(charged.energy >= 6 && charged.energy < 7);
      assert.equal(charged.hand[3], leader);
      assert(await page.locator('.horn-call').isVisible());
      assert(await page.locator('.hand .horn-ready[data-value="3"]').isVisible());
      await shot('advance');
      if (win) {
        assert.equal(await page.locator('.hand .horn-ready').count(),1);
        await click('card',3);
        await page.locator('#field').click({position:{x:100,y:375}});
        assert.notEqual((await get()).battle.hand[3],preview[3]);
      }
      else {
        await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle.energy >= 2);
        await click('card', 2);
        await page.locator('#field').click({ position: { x: 100, y: 375 } });
        assert.notEqual((await get()).battle.hand[2], preview[2]);
      }
      if (win) assert.equal(await page.locator('.horn-ready,.horn-call').count(),0);
      assert.equal(await page.locator('.suggested,.deploy-target,#guide.coaching').count(), 0);
      await page.evaluate((win) => window.__AZEROTH_DEBUG__.forceSettleBattle(win), win);
      const result = await get();
      assert.equal(result.canSwitch, true);
      assert.equal(result.firstStep, 'talent');
      assert.equal(result.talentPoints - claimed.talentPoints, win ? 5 : 3);
      await shot('result');
      await click('guide-talents');
      assert.equal(await page.locator('#hero').inputValue(), String(leader));
      assert.equal(await action('learn', 0).evaluate((b) => b.matches('.first-node')), true);
      await shot('talents');
      await click('learn', 0);
      const trained = await get();
      assert.equal(trained.talentPoints, result.talentPoints - 1);
      assert.equal(trained.firstStep, 'done');
      assert(await action('learn', 0).isDisabled());
      await shot('trained');
      await page.goto(origin);
      await click('switch');
      assert.notEqual((await get()).faction, faction);
      await click('switch');
      assert.deepEqual((await get()).deck, preview);
      assert.equal((await get()).talentPoints, trained.talentPoints);
      await click('open-hall');
      await page.waitForSelector('.hall');
      report.push({ faction, leader, preview, hand: started.battle.hand, win, talentPoints: trained.talentPoints });
      console.log(report.at(-1));
      await page.close();
    }
    await fs.writeFile(path.join(out, 'checks.json'), JSON.stringify({ report, errors }, null, 2));
    assert.deepEqual(errors, []);
    console.log('Onboarding PASS', origin);
  } finally {
    if (browser) await browser.close();
    if (server) await server.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

const { probePage } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
async function run() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-cards-'));
  console.log('Cards QA', dir, 'PID', process.pid);
  const server = await (await import('vite')).preview({ preview: { host: '127.0.0.1', port: 0 } });
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--use-gl=angle'],
  });
  const report = { entries: [], errors: [] };
  try {
    for (const side of ['horde', 'alliance']) {
      const page = await probePage(browser, { viewport: { width: 390, height: 844 } });
      page.setDefaultTimeout(7200);
      page.on('pageerror', (e) => report.errors.push(e.message));
      page.on('response', (r) => {
        if (r.status() >= 400) report.errors.push(r.url());
      });
      const click = (name, n) =>
        page
          .locator('[data-action="' + name + '"]' + (n ? '[data-value="' + n + '"]' : ''))
          .first()
          .click();
      const shot = (name) => page.screenshot({ path: path.join(dir, side + '-' + name + '.png') });
      const read = () =>
        page.evaluate(() => {
          const { deck, talentPoints, heroShards, stage, arenaPoints } = window.__AZEROTH_DEBUG__.getState();
          return { deck, talentPoints, heroShards, stage, arenaPoints };
        });
      await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/?hall=1');
      await click('choose-faction', side);
      await click('skip-guide');
      await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().loadedSpriteSheets.length === 20);
      await click('tab', 'deck');
      const ids = await page
        .locator('.grid-cards [data-action=detail]')
        .evaluateAll((els) => els.map((e) => Number(e.dataset.value)));
      assert.equal(new Set(ids).size, 51);
      const saved = await read();
      for (const [i, id] of ids.entries()) {
        const [width, height] = [136, 244, 101, 145, 238, 150].includes(id)
          ? [390, 844]
          : i % 3 === 0
            ? [320, 568]
            : i % 3 === 1
              ? [1280, 780]
              : [844, 390];
        await page.setViewportSize({ width, height });
        await click('detail', id);
        const info = await page.locator('[data-guide]').evaluate((el) => {
          const d = el.parentElement;
          return {
            role: el.querySelector('.bio b').textContent,
            ally: +el.querySelector('.ally').dataset.value,
            skill: el.querySelector('.signature h3').textContent,
            effect: el.querySelector('.signature p').textContent,
            tip: el.querySelector('.tactic p').textContent,
            risk: el.querySelector('.tactic p+p').textContent,
            clip: d.scrollWidth - d.clientWidth,
            locked: !!el.querySelector('.condition.locked'),
            stats: el.querySelectorAll('dd').length,
          };
        });
        assert(
          info.role &&
            info.effect.length > 8 &&
            info.tip.length >= 18 &&
            info.risk.length >= 10 &&
            !/undefined|NaN/.test(JSON.stringify(info)),
          JSON.stringify({ id, info }),
        );
        assert.equal(info.stats, 4);
        assert(ids.includes(info.ally) && info.ally !== id);
        assert(info.clip <= 1, 'overflow ' + id + ' ' + info.clip);
        if ([101, 136, 142, 144, 145, 150, 243, 244, 238, 206, 246, 134, 245].includes(id)) {
          await page.waitForTimeout(260);
          await shot(id + '-guide');
          await click('guide-pair');
          assert.equal(await page.locator('[data-guide]').getAttribute('data-guide'), String(info.ally));
          await click('pair-back');
          assert.equal(await page.locator('[data-guide]').getAttribute('data-guide'), String(id));
        }
        await click('card-demo');
        await page.waitForSelector('.practice-card[data-phase=cast]');
        assert.equal(await page.locator('.practice-card').getAttribute('data-hero'), String(id));
        assert(info.skill.startsWith(await page.locator('.show-beat').textContent()));
        assert(await page.locator('.show-field canvas').isVisible());
        const compact = width <= height || height <= 480;
        const demoArt = page.locator('.practice-card ' + (compact ? '.demo-bust' : '.hs-portrait-well') + ' .portrait');
        assert(await demoArt.isVisible(), 'missing demo portrait ' + id);
        assert(await demoArt.evaluate((el, id) => {
          const painted = el.classList.contains('painted');
          const url = getComputedStyle(el, painted ? '::before' : '::after').backgroundImage;
          return url.includes('/' + id + (painted ? '-card' : '') + (id === 145 ? '.webp?v=27' : id === 136 ? '.webp?v=26' : '.webp?v=24'));
        },id), 'stale demo portrait ' + id);
        if ([101, 136, 142, 145, 150, 238, 244, 246, 134].includes(id)) {
          await page.waitForTimeout(110);
          await shot(id + '-cast');
          await page.locator('[data-local=pause]').click();
          await page.locator('[data-local=speed]').click();
          await page.locator('[data-local=replay]').click();
          assert.equal(await page.locator('.practice-card').getAttribute('data-phase'), 'entry');
        }
        await page.locator('footer [data-action=close]').click();
        assert.equal(await page.locator('[data-guide]').getAttribute('data-guide'), String(id));
        await click('close');
        report.entries.push({ side, id, width, height, ...info });
        if (i % 5 === 0) console.log(side, i + 1, id, report.entries.length);
      }
      assert.deepEqual(await read(), saved);
      await page.close();
    }
    assert.equal(new Set(report.entries.map((x) => x.id)).size, 100);
    assert.equal(report.entries.length, 102);
    for (const side of ['horde', 'alliance'])
      assert.equal(new Set(report.entries.filter((x) => x.side === side).map((x) => x.id)).size, 51);
    // Neutral heroes may teach a different combination in each faction.
    for (const key of ['tip', 'risk']) {
      const owner = new Map();
      for (const row of report.entries) {
        const text = row[key].replace(/\s/g, '');
        assert(text);
        if (owner.has(text)) assert.equal(owner.get(text), row.id, 'shared ' + key + ' ' + row.id);
        owner.set(text, row.id);
      }
      assert(owner.size >= 100);
    }
    assert.deepEqual(report.errors, []);
    console.log(
      'PASS',
      report.entries.length,
      'appearances',
      report.entries.filter((x) => x.locked).length,
      'locked previews',
    );
  } finally {
    await fs.writeFile(path.join(dir, 'cards.json'), JSON.stringify(report, null, 2));
    await browser.close();
    await server.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

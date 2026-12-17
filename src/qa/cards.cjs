const { probePage, fixtureURL, mountCandidate } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const bondHeroes = new Set([245, 240, 226, 238, 242, 227, 236, 243, 237, 229, 235, 234, 233, 134, 135, 143, 125, 133, 142, 139, 127, 140, 126, 138, 148, 128, 151, 152, 153, 251, 252, 253]);
const expansion = new Set([151, 152, 153, 154, 251, 252, 253, 254]);
assert.equal(bondHeroes.size, 32);
async function run() {
  const dir = process.env.AF_CARDS_OUT || await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-cards-'));
  await fs.mkdir(dir, { recursive: true });
  console.log('Cards QA', dir, 'PID', process.pid);
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH,
    args: ['--use-gl=angle'],
  });
  const report = { entries: [], errors: [] };
  try {
    for (const side of ['alliance', 'horde']) {
      const page = await probePage(browser, { offline: true, viewport: { width: 390, height: 844 } });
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
      const checkIsolation = await mountCandidate(page);
      await page.goto(fixtureURL + '?hall=1');
      await click('choose-faction', side);
      await click('skip-guide');
      await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().loadedSpriteSheets.length === 20);
      await click('tab', 'deck');
      const ids = await page
        .locator('.grid-cards [data-action=detail]')
        .evaluateAll((els) => els.map((e) => Number(e.dataset.value)));
      assert.equal(new Set(ids).size, 55);
      assert.equal(ids.length, 55);
      const fresh = side === 'horde' ? [151,152,153,154] : [251,252,253,254];
      const grid = () => page.locator('.grid-cards [data-action=detail]').evaluateAll(
        es => es.map(e => +e.dataset.value).sort((a, b) => a - b));
      for (const mode of ['deck','honorShop']) {
        if (mode === 'honorShop') await click('tab', mode);
        assert.equal(await page.locator('[data-action=role]').count(),0);
        assert.deepEqual((await grid()).filter(id=>fresh.includes(id)), fresh, mode + ' / ' + side + ' expansion');
        await click('rarity',5);
        assert((await grid()).includes(fresh[0]));
        await shot(mode + '-new');
        await click('rarity',0);
        assert.equal((await grid()).length, 55);
      }
      await click('tab', 'deck');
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
            skill: el.querySelector('.signature h3').firstChild.textContent.trim(),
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
        if (expansion.has(id)) {
          assert.equal(await page.locator('.era-picker').count(), 0);
          assert.equal(await page.locator('.bond-detail .bond-partner').count(), bondHeroes.has(id) ? 2 : 0);
          if (id === 154 || id === 254) {
            assert.deepEqual(await page.locator('.bio dt').allTextContents(), ['生命', '驻场', '半径', '脉冲']);
            assert.match(await page.locator('.bio').innerText(), /14秒/);
            assert.match(await page.locator('.signature .condition').innerText(), /落地/);
          }
        }
        const links = page.locator('.bond-detail [data-action="art-open"]');
        assert.equal(await links.count(), Number(bondHeroes.has(id)));
        if (bondHeroes.has(id)) {
          assert.equal(await links.getAttribute('data-value'), String(id));
          const badge = page.locator('.bond-detail .bond-partner').first();
          const target = await badge.getAttribute('data-value');
          assert(bondHeroes.has(+target) && +target !== id);
          await badge.click();
          assert.equal(await page.locator('[data-guide]').getAttribute('data-guide'), target);
          await click('pair-back');
          assert.equal(await page.locator('[data-guide]').getAttribute('data-guide'), String(id));
        }
        assert(ids.includes(info.ally) && info.ally !== id);
        assert(info.clip <= 1, 'overflow ' + id + ' ' + info.clip);
        if (expansion.has(id) || [101, 136, 142, 144, 145, 150, 243, 244, 238, 206, 246, 134, 245].includes(id)) {
          await page.waitForTimeout(260);
          await shot(id + '-guide');
          await page.locator('.tactic .ally').click();
          assert.equal(await page.locator('[data-guide]').getAttribute('data-guide'), String(info.ally));
          await click('pair-back');
          assert.equal(await page.locator('[data-guide]').getAttribute('data-guide'), String(id));
        }
        await click('card-demo');
        await page.waitForSelector('.practice-card[data-phase=cast]');
        assert.equal(await page.locator('.practice-card').getAttribute('data-hero'), String(id));
        assert.equal(await page.locator('.show-beat').textContent(), '大招 · ' + info.skill);
        assert(await page.locator('.show-field canvas').isVisible());
        const compact = width <= height || height <= 480;
        const demoArt = page.locator('.practice-card ' + (compact ? '.demo-bust' : '.hs-portrait-well') + ' .portrait');
        assert(await demoArt.isVisible(), 'missing demo portrait ' + id);
        assert(await demoArt.evaluate(async (el, {id, bond, fresh}) => {
          const painted = el.classList.contains('painted');
          const url = getComputedStyle(el, painted ? '::before' : '::after').backgroundImage;
          if (id === 119) {
            const expected = new URL('./assets/ui/retina/119.webp?v=35', document.baseURI).href;
            if (painted || url !== 'url("' + expected + '")') return false;
            const image = new Image();
            image.src = expected;
            await image.decode();
            return image.naturalWidth === 384 && image.naturalHeight === 384;
          }
          return url.includes('/' + id + (painted ? '-card' : '') + ([227,235].includes(+id) ? '.webp?v=37' : [151,253].includes(+id) ? '.webp?v=34' : fresh ? '.webp?v=33' : bond ? '.webp?v=29' : id === 145 ? '.webp?v=27' : id === 136 ? '.webp?v=26' : '.webp?v=24'));
        },{id, bond:bondHeroes.has(id), fresh:expansion.has(id)}), 'stale demo portrait ' + id);
        if (expansion.has(id)) {
          await shot(id + '-cast');
          if (id === 151) {
            await page.waitForSelector('.practice-card[data-reaction=egg]');
            await shot('151-egg');
            await page.waitForSelector('.practice-card[data-reaction=hatch]');
            await shot('151-hatch');
          }
          if (id === 252) await page.waitForSelector('.practice-card[data-reaction=morph]');
          if (id === 253) await page.waitForSelector('.practice-card[data-reaction=recall]');
          if (id === 152) await page.waitForSelector('.practice-card[data-reaction=guard]');
        }
        if ([101, 119, 136, 142, 145, 150, 238, 244, 246, 134].includes(id)) {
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
      await checkIsolation();
      await page.close();
    }
    assert.equal(new Set(report.entries.map((x) => x.id)).size, 108);
    assert.equal(report.entries.length, 110);
    for (const side of ['horde', 'alliance'])
      assert.equal(new Set(report.entries.filter((x) => x.side === side).map((x) => x.id)).size, 55);
    // Neutral heroes may teach a different combination in each faction.
    for (const key of ['tip', 'risk']) {
      const owner = new Map();
      for (const row of report.entries) {
        const text = row[key].replace(/\s/g, '');
        assert(text);
        if (owner.has(text)) assert.equal(owner.get(text), row.id, 'shared ' + key + ' ' + row.id);
        owner.set(text, row.id);
      }
      assert(owner.size >= 108);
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
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

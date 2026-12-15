const { probePage, fixtureURL, mountCandidate } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path'),
  os = require('node:os'),
  fs = require('node:fs/promises');
async function run() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-stage-'));
  console.log('Rehearsal QA', dir, 'PID', process.pid);
  let browser;
  const report = { errors: [], layouts: [], actors: [], cells: 0 };
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH,
    });
    const page = await probePage(browser, { offline: true, viewport: { width: 1280, height: 810 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(7000);
    page.on('pageerror', (e) => report.errors.push(String(e)));
    page.on('response', (r) => {
      if (
        r.status() >= 400 ||
        (r.status() !== 304 &&
          r.request().resourceType() === 'image' &&
          !r.headers()['content-type']?.startsWith('image/'))
      )
        report.errors.push(r.status() + ' ' + r.url());
    });
    const verifyIsolation = await mountCandidate(page);
    const base = fixtureURL;
    const click = (id) => page.locator('[data-study="' + id + '"]').click();
    const ready = async (id) => {
      await page.waitForFunction(
        (id) =>
          +document.querySelector('.rehearsal')?.dataset.unit === id &&
          document.querySelector('.study-loading')?.hidden,
        id,
      );
    };
    await page.goto(base + '?motion=244');
    await ready(244);
    if ((await page.locator('[data-study=play]').textContent()) === '暂停') await click('play');
    await click('2');
    for (let j = 0; j < 4; j++) await click('forward');
    const pose = () => page.locator('.rehearsal').getAttribute('data-pose');
    assert.equal(await pose(), '20');
    await click('back');
    assert.equal(await pose(), '19');
    await click('forward');
    await click('speed');
    assert.equal(await page.locator('[data-study=speed]').textContent(), '0.5×');
    await click('speed');
    assert.equal(await page.locator('[data-study=speed]').textContent(), '0.25×');
    await click('play');
    await page.waitForFunction(() => document.querySelector('.rehearsal canvas[aria-hidden]')?.hidden === false);
    await page.waitForFunction(() => document.querySelector('.rehearsal').dataset.pose !== '20');
    report.gpuPlayback = true;
    await click('play');
    await click('speed');
    assert.equal(await page.locator('[data-study=speed]').textContent(), '1×');
    await click('2');
    for (let j = 0; j < 4; j++) await click('forward');
    assert.equal(await pose(), '20');
    const shot = (name) => page.screenshot({ path: path.join(dir, name + '.png') });
    for (const [width, height] of [
      [1280, 810],
      [390, 844],
      [320, 568],
      [844, 390],
      [768, 1024],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      const box = await page.locator('.study').evaluate((el) => {
        const bounds = el.getBoundingClientRect(),
          canvas = el.querySelector('canvas').getBoundingClientRect(),
          caption = el.querySelector('.study-caption').getBoundingClientRect();
        return {
          clip: el.scrollWidth - el.clientWidth,
          left: bounds.left,
          right: bounds.right,
          bottom: bounds.bottom,
          captionGap: canvas.top - caption.bottom,
          scroll: el.scrollHeight - el.clientHeight,
        };
      });
      report.layouts.push({ width, height, ...box });
      await shot('stage-' + width);
      assert(
        box.left >= 0 && box.right <= width + 0.5 && box.bottom <= height + 0.5 && box.clip <= 1 && box.scroll <= 1,
        JSON.stringify(box),
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await click('next');
    assert.notEqual(await page.locator('select').last().inputValue(), '244');
    await click('prev');
    await ready(244);
    await click('play');
    await page.waitForFunction(() => document.querySelector('.rehearsal').dataset.pose !== '20');
    await click('play');
    await click('0');
    const ids = await page.locator('.study-cast select').evaluate((el) => Array.from(el.options, (o) => +o.value));
    assert.equal(new Set(ids).size, 108);
    assert.equal(ids.length,108);
    for (const id of [151,152,153,154,251,252,253,254]) assert(ids.includes(id));

    const rarities = await page.evaluate(() =>
      Object.fromEntries(window.__AZEROTH_DEBUG__.getRoster().map((u) => [u.id, u.rarity])),
    );
    for (const id of ids) {
      await page.selectOption('.study-cast select', String(id));
      await ready(id);
      const count = await page.locator('.rehearsal').evaluate((stage) => {
        const input = stage.querySelector('input'),
          canvas = stage.querySelector('canvas'),
          c = canvas.getContext('2d');
        const seen = new Set(),
          hashes = new Set();
        for (let i = 0; i <= +input.max; i++) {
          input.value = String(i);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          const pose = +stage.dataset.pose;
          if (seen.has(pose)) continue;
          const bytes = c.getImageData(0, 0, canvas.width, canvas.height).data;
          let solid = 0,
            hash = 2166136261;
          for (let n = 0; n < bytes.length; n += 16) {
            if (bytes[n + 3] > 20) solid++;
            hash = Math.imul(hash ^ bytes[n] ^ bytes[n + 3], 16777619);
          }
          if (solid > 180 * (canvas.width / 192) ** 2) {
            hashes.add(hash);
            seen.add(pose);
          }
        }
        return Math.min(seen.size, hashes.size);
      });
      assert.equal(count, rarities[id] === 5 ? 64 : 48, 'Unit ' + id);
      if ([151,152,153,154,251,252,253,254].includes(id)) {
        const btn = page.locator('.portraits [aria-pressed=true] i');
        const hero = rarities[id] === 5;
        const thumb = await btn.evaluate((el, hero) =>
          getComputedStyle(el, hero ? '::before' : '::after').backgroundImage,hero);
        assert(thumb.includes('/retina/' + id + (hero ? '-card' : '') + '.webp?v=' + ([151,253].includes(+id) ? 34 : 33)),thumb);
        await shot('new-' + id);
      }
      report.cells += count;
      report.actors.push(id);
      if (report.actors.length % 20 === 0)
        console.log('Verified', report.actors.length, 'actors', report.cells, 'cells');
    }
    assert.equal(report.cells, 5280);
    assert.equal(ids.filter(id => rarities[id] === 5).length, 6);
    await page.locator('.study-cast select').evaluate((el) => {
      for (const id of [101, 201, 144, 207, 136]) {
        el.value = String(id);
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await ready(136);
    assert((await page.locator('.study h2').innerText()).includes('希尔瓦娜斯'));
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.rehearsal').count(), 0);
    await page.locator('[data-action=choose-faction][data-value=alliance]').click();
    await page.locator('[data-action=skip-guide]').click();
    await page.locator('[data-action=tab][data-value=deck]').click();
    await shot('deck');
    await page.locator('.study-open').click();
    await ready(244);
    await page.locator('.study .close').click();
    const card = page.locator('.deck-row [data-action=detail]').first();
    const id = Number(await card.getAttribute('data-value'));
    await card.click();
    await page.waitForTimeout(260);
    await shot('detail');
    await page.locator('.study-portrait').click();
    await ready(id);
    for (const key of [1136, 1144, 1145, 1244]) {
      await page.goto(base + '?motion=' + key);
      await ready(key - 1000);
      await page.waitForFunction(
        (key) =>
          ['.study.webp', '.study.bin'].every((ext) =>
            performance.getEntriesByType('resource').some((entry) => entry.name.endsWith((key === 1136 || key === 1244 ? '/v24/' : '/v18/') + key + ext)),
          ),
        key,
      );
      const thumb = await page.locator('.portraits [aria-pressed=true] i').evaluate(el =>
        getComputedStyle(el, '::before').backgroundImage);
      assert(thumb.includes('/epochs/' + (key - 1000) + '-card.webp' + (key === 1145 ? '?v=27' : '?v=24')), thumb);
      if ((await page.locator('[data-study=play]').textContent()) === '暂停') await click('play');
      await click('7');
      assert.equal(await pose(), '28');
      for (let i = 0; i < 6; i++) await click('forward');
      assert.equal(await pose(), '34');
      await shot('origin-' + key);
    }
    await page.addInitScript(() => {
      Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined });
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type.includes('webgl') ? null : get.call(this, type, ...args);
      };
    });
    await page.goto(base + '?motion=101');
    await ready(101);
    await page.waitForFunction(() => document.querySelector('.rehearsal').dataset.pose !== '38');
    report.fallback = await page.locator('.rehearsal canvas').evaluate(
      (el) =>
        !el.hidden &&
        el
          .getContext('2d')
          .getImageData(0, 0, el.width, el.height)
          .data.some((x, i) => i % 4 === 3 && x > 127),
    );
    assert(report.fallback);
    report.cachedArt = await page.evaluate(async () => {
      const image = new Image();
      image.src = './assets/ui/commanders-tall.webp?v=26';
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    });
    assert(report.cachedArt.every((n) => n > 0));
    assert.deepEqual(report.errors, []);
    await verifyIsolation();
    report.pass = true;
  } finally {
    await fs.writeFile(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));
    await browser?.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

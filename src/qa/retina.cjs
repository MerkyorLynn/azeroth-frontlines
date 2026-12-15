const { probePage, fixtureURL, mountCandidate } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-retina-view-'));
  console.log('screens', dir);
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--use-gl=angle'],
  });
  const errors = [];
  try {
    for (const dpr of [2, 3]) {
      const page = await probePage(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: dpr });
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('response', (r) => {
        if (r.status() >= 400) errors.push(r.url());
      });
      const click = (name, val) =>
        page
          .locator('[data-action="' + name + '"]' + (val ? '[data-value="' + val + '"]' : ''))
          .first()
          .click();
      const shot = (name) =>
        page.screenshot({ animations: 'disabled', path: path.join(dir, name + '-' + dpr + 'x.png') });
      const check = async (selector, pseudo, width, height, file) => {
        const image = await page
          .locator(selector)
          .first()
          .evaluate(async (el, pseudo) => {
            const css = getComputedStyle(el, pseudo).backgroundImage;
            const image = new Image();
            image.src = css.slice(5, -2);
            await image.decode();
            return [image.naturalWidth, image.naturalHeight, new URL(image.src).pathname + new URL(image.src).search];
          }, pseudo);
        assert.deepEqual(image, [width, height, '/assets/ui/retina/' + file + (file === '134.webp' ? '?v=29' : file === '145-card.webp' ? '?v=27' : file === '136-card.webp' ? '?v=26' : '?v=24')]);
      };
      const checkIsolation = await mountCandidate(page);
      await page.goto(fixtureURL + '?hall=1');
      await click('choose-faction', 'horde');
      await click('skip-guide');
      await click('tab', 'deck');
      await page.waitForSelector('html.has-frames');
      await check('.grid-cards .hs-frame', null, 3840, 1152, 'royale-card-frames.webp');
      await check('.grid-cards [data-bust="101"]', '::after', 384, 384, '101.webp');
      await check('.grid-cards .painted[data-portrait="136"]', '::before', 512, 768, '136-card.webp');
      await check('.grid-cards .painted[data-portrait="145"]', '::before', 512, 768, '145-card.webp');
      await check('.grid-cards [data-bust="134"]', '::after', 384, 384, '134.webp');
      await shot('deck');
      await click('detail', 101);
      await check('.study-portrait [data-bust="101"]', '::after', 384, 384, '101.webp');
      await shot('detail');
      await page.locator('.study-portrait').click();
      await page.waitForSelector('.theater canvas[aria-hidden="true"]:visible');
      await check('.portraits [data-bust="101"]', '::after', 384, 384, '101.webp');
      const size = async () => {
        await page.waitForFunction(() => {
          const layers = [...document.querySelectorAll('.theater canvas')];
          const c = layers.find((c) => !c.hidden);
          return (
            c &&
            layers.length === 2 &&
            layers.every(
              (layer) =>
                layer.width === layer.height &&
                layer.width ===
                  Math.min(1024, Math.max(192, Math.ceil(parseFloat(getComputedStyle(c).height)) * devicePixelRatio)) &&
                layer.width >= Math.min(1024, Math.ceil(c.getBoundingClientRect().height * devicePixelRatio)),
            )
          );
        });
        return page.locator('.theater canvas:visible').evaluate((c) => [c.getBoundingClientRect().height, c.width]);
      };
      const moving = await size();
      await page.locator('[data-study="play"]').click();
      await page.waitForSelector('.theater canvas:not([aria-hidden]):visible');
      const paused = await size();
      await shot('study');
      await page.setViewportSize({ width: 844, height: 390 });
      const rotated = await size();
      await shot('landscape');
      console.log({ dpr, moving, paused, rotated });
      await checkIsolation();
      await page.close();
    }
    assert.deepEqual(errors, []);
    console.log('PASS Retina 2x / 3x');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

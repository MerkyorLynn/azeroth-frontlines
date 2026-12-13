const { probePage } = require('./probe.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const { chromium } = require('playwright');
async function main() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-mythic-'));
  console.log('QA output', dir);
  const external = process.env.FRONTLINES_URL;
  if (external) assert.match(external, /^http:\/\/127\.0\.0\.1:\d+\/?$/);
  const server = external ? null : await (await import('vite')).preview({ preview: { host: '127.0.0.1', port: 0 } });
  const base = external || 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser;
  const errors = [],
    report = [];
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      args: ['--use-gl=angle'],
    });
    const page = await probePage(browser, { viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(9000);
    page.on('pageerror', (e) => {
      errors.push(String(e));
      console.log(String(e));
    });
    page.on('console', (m) => {
      if (m.type() === 'error' || /shader error|invalid_operation|WebGL unavailable/i.test(m.text())) {
        console.log(m.text().slice(0, 400));
        errors.push(m.text());
      }
    });
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    const shot = (n) => page.screenshot({ path: path.join(dir, n + '.png') });
    const local = (k) => page.locator('[data-local="' + k + '"]').click();
    const status = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
    await page.goto(base + '/?showcase=244');
    const before = await status();
    await page.locator('.showcase-body').waitFor();
    await page.waitForTimeout(480);
    for (const id of [244, 136, 144, 145]) {
      if (id !== 244) await page.locator('.show-nav button[data-value="' + id + '"]').click();
      await page.locator('.showcase-body[data-hero="' + id + '"]').waitFor();
      if (id === 244) {
        await local('replay');
      }
      await local('speed');
      await page.waitForTimeout(680);
      await shot(id + '-summon');
      await page.locator('[data-phase="cast"]').waitFor();
      await page.waitForTimeout(id === 136 ? 355 : 510);
      await local('pause');
      await shot(id + '-cast');
      const read = await page.evaluate(() => {
        const c = document.querySelector('.show-field canvas'),
          desc = document.querySelector('.show-beat').innerText;
        return {
          webgl: !!c.getContext('webgl2'),
          desc,
          drawn: c.width,
          ready: document.querySelector('.show-plate img').naturalWidth,
          paused: document.querySelector('[data-local=pause]').textContent,
        };
      });
      assert(
        read.ready >= 600 && read.webgl && read.drawn > 400 && read.desc !== '集结中' && read.paused === '继续',
        JSON.stringify(read),
      );
      for (const [width, height] of [
        [390, 844],
        [320, 568],
        [844, 390],
        [568, 320],
        [768, 1024],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(80);
        const size = await page
          .locator('.modal.showcase')
          .evaluate((el) => ({ overflow: el.scrollWidth - el.clientWidth, clip: el.scrollHeight - el.clientHeight }));
        const { PNG } = require('pngjs');
        const pic = PNG.sync.read(await page.locator('.show-crop').screenshot({ animations: 'disabled' }));
        const colors = new Set();
        for (let y = (pic.height * 0.25) | 0; y < pic.height * 0.75; y += 4)
          for (let x = (pic.width * 0.25) | 0; x < pic.width * 0.75; x += 4)
            colors.add(pic.data.readUInt32BE((y * pic.width + x) * 4));
        assert(colors.size > 120, 'empty battlefield ' + id + '/' + width + ' ' + colors.size);
        report.push({ id, width, height, colors: colors.size, ...size, ...read });
        if (width === 390 || width === 568) await shot(id + '-' + width);
      }
      console.log(
        id,
        read.desc,
        read.drawn,
        report
          .slice(-6)
          .map((v) => v.overflow + '/' + v.clip)
          .join(' '),
      );
    }
    await page.keyboard.press('ArrowRight');
    await page.locator('[data-hero="244"]').waitFor();
    await page.locator('.showcase button.close').click();
    await page.locator('.masterwork button.play-hero').click();
    await page.locator('.showcase button.close').click();
    await page.locator('.gallery button.close').click();
    const after = await status();
    for (const k of ['deck', 'faction', 'firstStep']) assert.deepEqual(after[k], before[k]);
    assert.equal(await page.locator('.show-field').count(), 0);
    assert.deepEqual(errors, []);
    assert(
      report.every((v) => v.overflow < 3 && v.clip < 3),
      'layout overflow',
    );
    console.log('PASS', report.length, 'screens', errors.length, 'errors');
  } finally {
    await fs.writeFile(path.join(dir, 'results.json'), JSON.stringify({ report, errors }, null, 2));
    await browser?.close();
    await server?.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

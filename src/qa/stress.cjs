const { probePage } = require('./probe.cjs');
// Test-only bundle, never exposed to the live game or its player profile.
const { chromium } = require('playwright');
const { build } = require('esbuild');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
async function stress() {
  const { preview } = await import('vite');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-load-'));
  console.log('Stress QA', dir);
  const bundle = await build({
    entryPoints: ['src/qa/crowd.ts'],
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    minify: true,
    write: false,
  });
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const myths = process.argv.includes('--mythic');
  const report = { maps: [], errors: [], myths };
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      args: ['--use-gl=angle'],
    });
    const page = await probePage(browser, { viewport: { width: 480, height: 720 }, deviceScaleFactor: 2 });
    page.on('pageerror', (e) => {
      report.errors.push(String(e));
      console.log(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        report.errors.push(m.text());
        console.log(m.text());
      }
    });
    await page.route('**/fixture', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset=utf-8><style>body{margin:0}#field{position:relative;width:480px;height:720px;overflow:hidden}canvas{width:100%;height:100%}.floating{color:white;position:absolute;opacity:0}.tower-life{display:none}</style><div id=field></div>',
      }),
    );
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/fixture');
    if(process.argv.includes('--origin'))await page.evaluate(()=>{window.originCrowd=true});
    if (myths)
      await page.evaluate(() => {
        window.redCrowd = true;
      });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.waitForFunction(() => window.ready?.(), null, { timeout: 12000 });
    for (let n = 0; n < 6; n++) {
      await page.evaluate((i) => window.select(i), n);
      await page.waitForTimeout(700);
      const sample = await page.evaluate(() => window.measure());
      console.log(JSON.stringify(sample));
      report.maps.push(sample);
      await page.screenshot({ path: path.join(dir, sample.id + '.png') });
    }
    assert.deepEqual(report.errors, []);
    for (const row of report.maps) {
      assert(
        row.fps >= 59.95 &&
          row.p99 < 18 &&
          row.over25 === 0 &&
          row.maxCalls <= 18 &&
          row.minUnits === 30 &&
          row.minBatched === 30,
        JSON.stringify(row),
      );
    }
    if (myths)
      for (const hero of [136, 144, 145, 244]) assert(report.maps.at(-1).casts[hero] > 0, 'missing cast ' + hero);
    report.pass = true;
  } finally {
    await fs.writeFile(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));
    await browser?.close();
    await server.close();
  }
}
stress().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

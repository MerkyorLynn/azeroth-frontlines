const { probePage } = require('./probe.cjs');
// Test-only bundle, never exposed to the live game or its player profile.
const { chromium } = require('playwright');
const { build } = require('esbuild');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
async function flow() {
  const { preview } = await import('vite');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-motion-'));
  console.log('Motion QA', dir);
  const bundle = await build({
    entryPoints: ['src/qa/flow.ts'],
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    minify: true,
    write: false,
  });
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const report = { actors: [], errors: [] };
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
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (let group = 0; group < 10; group++) {
      const rows = await page.evaluate((n) => window.measure(n), group);
      report.actors.push(...rows);
      console.log(report.actors.length, '/ 100');
    }
    report.origins = await page.evaluate(() => window.measure(10));
    assert.equal(report.origins.length, 4);
    assert(
      report.origins.every((r) => r.unique === 64 && r.still === 0 && r.ratio < 1),
      JSON.stringify(report.origins),
    );
    console.log('Origins 4/4 · 256 unique samples');
    report.companions = await page.evaluate(() => window.measure(11));
    assert.deepEqual(
      report.companions.map((r) => r.id),
      [901, 902],
    );
    assert(
      report.companions.every((r) => r.unique === 64 && r.still === 0 && r.ratio < 1),
      JSON.stringify(report.companions),
    );
    console.log('Companions 2/2 · 128 unique samples');
    const { actors } = report;
    report.unique = actors.reduce((n, a) => n + a.unique, 0);
    report.still = actors.reduce((n, a) => n + a.still, 0);
    report.improved = actors.filter((a) => a.ratio < 1).length;
    report.meanPeakRatio = actors.reduce((n, a) => n + a.ratio, 0) / actors.length;
    console.log(
      'Unique',
      report.unique,
      'holds',
      report.still,
      'improved',
      report.improved,
      'ratio',
      report.meanPeakRatio,
    );
    assert.deepEqual(report.errors, []);
    assert.equal(actors.length, 100);
    assert.equal(report.still, 0);
    assert.equal(report.unique, 6400);
    assert.equal(report.improved, 100);
    report.pass = true;
  } finally {
    await fs.writeFile(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));
    await browser?.close();
    await server.close();
  }
}
flow().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

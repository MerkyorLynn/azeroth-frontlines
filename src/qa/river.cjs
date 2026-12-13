const { probePage } = require('./probe.cjs');
// Test-only bundle, never exposed to the live game or its player profile.
const { chromium } = require('playwright');
const { build } = require('esbuild');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
async function river() {
  const { preview } = await import('vite');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'frontlines-river-'));
  console.log('River QA', dir);
  const bundle = await build({
    entryPoints: ['src/qa/river.ts'],
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    minify: true,
    write: false,
  });
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const report = { maps: [], errors: [] };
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
        body: '<!doctype html><meta charset=utf-8><style>body{margin:0}#field{position:relative;width:480px;height:720px;overflow:hidden}canvas{width:100%;height:100%}.floating{font:bold 12px sans-serif;color:white;position:absolute;opacity:0;white-space:nowrap;text-shadow:0 2px 3px black}.tower-life{display:none}</style><div id=field></div>',
      }),
    );
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/fixture');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.waitForFunction(() => window.riverReady?.(), null, { timeout: 14000 });
    if (process.env.RIVER_CLIP) {
      // Fixed-step effects reel. No profiler runs while encoding.
      const { spawn } = require('node:child_process');
      const { once } = require('node:events');
      const encoder = spawn(
        'ffmpeg',
        [
          '-y',
          '-loglevel',
          'error',
          '-f',
          'image2pipe',
          '-framerate',
          '60',
          '-vcodec',
          'mjpeg',
          '-i',
          '-',
          '-vf',
          'crop=960:780:0:330,scale=out_color_matrix=bt709,format=yuv420p,fade=t=in:d=0.35,fade=t=out:st=14.5:d=0.5',
          '-c:v',
          'libx264',
          '-crf',
          '16',
          '-preset',
          'veryfast',
          '-colorspace',
          'bt709',
          '-movflags',
          '+faststart',
          process.env.RIVER_CLIP,
        ],
        { stdio: ['pipe', 'ignore', 'inherit'] },
      );
      console.log('Encoder PID', encoder.pid);
      const result = once(encoder, 'close');
      try {
        for (const [map, length, scene] of [
          [0, 150, -1],
          [4, 120, -1],
          [5, 120, -1],
          [0, 255, 0],
          [0, 255, 1],
        ]) {
          if (scene >= 0) await page.evaluate((reverse) => window.cast(reverse, 0), !!scene);
          for (let i = 0; i < length; i++) {
            const encoded = await page.evaluate(([map, scene]) => window.still(map, scene >= 0), [map, scene]);
            if (!encoder.stdin.write(Buffer.from(encoded, 'base64'))) await once(encoder.stdin, 'drain');
          }
          console.log({ map, length, scene });
        }
      } finally {
        encoder.stdin.end();
      }
      assert.equal((await result)[0], 0);
      assert.deepEqual(report.errors, []);
      return;
    }
    for (let i = 0; i < 6; i++) {
      const row = await page.evaluate((i) => window.flow(i), i);
      report.maps.push(row);
      console.log(row);
    }
    report.first = await page.evaluate(() => window.cast());
    const shot = async (name) => page.screenshot({ path: path.join(dir, name + '.png') });
    await shot('volley');
    report.second = await page.evaluate(() => window.advance(36));
    await shot('ice-spikes');
    report.third = await page.evaluate(() => window.advance(30));
    await shot('melee');
    await page.waitForTimeout(850);
    report.reverse = await page.evaluate(() => window.cast(true));
    await shot('frost');
    console.log(
      'Skills',
      report.first.signatures,
      report.reverse.signatures,
      'Silence',
      report.first.silenced,
      'Ripples',
      report.third.ripples,
    );
    assert.deepEqual(report.errors, []);
    for (const row of report.maps) {
      assert(row.river > Math.max(row.bridge, row.bank) * 3, row.id + ' moving water');
      assert(row.offsets.reduce((s, x) => s + x, 0) > 0, row.id + ' downstream');
    }
    assert(report.first.signatures.includes(136) && report.first.silenced.includes(244));
    assert(report.reverse.signatures.includes(244));
    assert(report.third.ripples > 0);
    assert(report.third.drawCalls <= 28);
    report.departure = await page.evaluate(() => window.depart());
    assert.deepEqual(report.departure, { showing: 1, present: false, remaining: 0 });
    assert.deepEqual(report.errors, []);
    report.readouts = await page.evaluate(() => window.readoutTest());
    console.log('Readouts', report.readouts);
    assert.deepEqual(report.readouts.labels.sort(), ['78', '+17', '亡灵军团', '沉默射击', '暴风雪', '201'].sort());
    assert(report.readouts.inside && !report.readouts.collision);
    assert(report.readouts.stats.merged > 0);
    report.pass = true;
  } finally {
    await fs.writeFile(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));
    await browser?.close();
    await server.close();
  }
}
river().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

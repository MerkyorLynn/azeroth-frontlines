const { probePage } = require('./probe.cjs');
// Test-only bundle, never exposed to the live game or its player profile.
const { chromium } = require('playwright');
const { build } = require('esbuild');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
async function stress(profile) {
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
  const myths = !!profile || process.argv.includes('--mythic');
  const frames = profile ? 540 : 180;
  const viewport = profile?.viewport ?? {width:480,height:720};
  const report = { maps: [], errors: [], myths, profile };
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      args: ['--use-gl=angle'],
    });
    const page = await probePage(browser, { viewport, deviceScaleFactor: profile?.dpr ?? 2 });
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
        body: profile
          ? '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body><main class="duel"><div class="battle-hud"><span class="cast-title"></span></div><div id="field"></div></main>'
          : '<!doctype html><meta charset=utf-8><style>body{margin:0}#field{position:relative;width:480px;height:720px;overflow:hidden}canvas{width:100%;height:100%}.floating{color:white;position:absolute;opacity:0}.tower-life{display:none}</style><div id=field></div>',
      }),
    );
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/fixture');
    if(profile){
      const css=(await fs.readdir('dist/assets')).find(name=>/^index-.*\.css$/.test(name));
      await page.addStyleTag({path:path.resolve('dist/assets',css)});
      console.log('profile',profile.name,viewport,frames);
    }
    if(profile?.origin||process.argv.includes('--origin'))await page.evaluate(()=>{window.originCrowd=true});
    if (myths)
      await page.evaluate(() => {
        window.redCrowd = true;
      });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.waitForFunction(() => window.ready?.(), null, { timeout: 12000 });
    for (let n = 0; n < 6; n++) {
      await page.evaluate((i) => window.select(i), n);
      await page.waitForTimeout(700);
      const sample = await page.evaluate(n=>window.measure(n),frames);
      console.log(JSON.stringify(sample));
      report.maps.push(sample);
      await page.screenshot({ path: path.join(dir, sample.id + '.png') });
    }
    assert.deepEqual(report.errors, []);
    for (const row of report.maps) {
      if(profile)assert(row.frames===540 && row.cutinFrames>0 && row.maxCalls<=16 &&
          row.fps.toFixed(1)==='60.0',JSON.stringify(row));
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
    if(profile && process.env.AF_QA_OUT)await fs.writeFile(path.join(process.env.AF_QA_OUT,'stress-'+profile.name+'.json'),JSON.stringify(report,null,2));
  } finally {
    await fs.writeFile(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));
    await browser?.close();
    await server.close();
  }
}
async function main(){
  if(!process.argv.includes('--ultimate'))return stress();
  for (const profile of [
    {name:'mobile', viewport:{width:390,height:844}, dpr:2},
    {name:'origin', viewport:{width:480,height:824}, dpr:2, origin:true},
    {name:'desktop',viewport:{width:1920,height:1080},dpr:1}
  ])await stress(profile);
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

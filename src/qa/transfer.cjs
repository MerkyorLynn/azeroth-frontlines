const atlas = require('../../public/assets/motion/v24/atlas.json');
const { chromium } = require('playwright');
const { probePage } = require('./probe.cjs');
const assert = require('node:assert/strict'),
  fs = require('node:fs/promises');
async function run() {
  const server = process.env.FRONTLINES_URL
    ? null
    : await (await import('vite')).preview({ preview: { host: '127.0.0.1', port: 0 } });
  const base = process.env.FRONTLINES_URL || 'http://127.0.0.1:' + server.httpServer.address().port + '/';
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH,
    args: ['--use-gl=angle'],
  });
  const report = { base, factions: {}, errors: [] };
  try {
    for (const side of ['horde', 'alliance']) {
      const page = await probePage(browser, { viewport: { width: 390, height: 844 } });
      page.setDefaultTimeout(process.env.FRONTLINES_URL ? 90000 : 12000);
      page.on('pageerror', (e) => report.errors.push(e.message));
      page.on('response', (r) => {
        if (r.status() >= 400) report.errors.push(r.url());
      });
      await page.addInitScript(() => performance.setResourceTimingBufferSize(1000));
      await page.goto(base + '?hall=1');
      const click = (a, v) =>
        page
          .locator('[data-action="' + a + '"]' + (v ? '[data-value="' + v + '"]' : ''))
          .first()
          .click();
      assert.equal(
        await page.evaluate(
          () => performance.getEntriesByType('resource').filter((r) => r.name.includes('/assets/motion/')).length,
        ),
        0,
      );
      await click('choose-faction', side);
      await click('guide-sortie');
      await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle?.mode === 'campaign');
      // A prior idle gap at the hall can satisfy networkidle before the match downloads begin.
      // Shared neutral cards use one image. Both sides request the same companion at most once.
      const decks=await page.evaluate(()=>window.__AZEROTH_DEBUG__.getState().battle.opening);
      assert(decks.length===2 && decks.every(d=>d.length===8 && new Set(d).size===8));
      const ids=new Set(decks.flat());
      if(ids.has(244))ids.add(901);
      if(ids.has(136)||ids.has(144))ids.add(902);
      await page.waitForFunction(n => {
        const m = window.__AZEROTH_DEBUG__.getState().battle?.graphics?.motion;
        return m && m.loaded===n && m.loaded===m.requested && m.interpolated===m.requested;
      },ids.size);
      await page.waitForLoadState('networkidle');
      const rows = await page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .map((r) => [new URL(r.name).pathname.split('/assets/').at(-1), r.encodedBodySize, r.transferSize]),
      );
      const used = rows.filter(([f]) => /^(motion|ui\/spirits)\//.test(f));
      assert(!rows.some(([f]) => /^(motion\/v3[34]\/|sprites\/roster-v3[34]|ui\/(portraits|retina|ultimates)\/[12]5[1-4][.-])/.test(f)), 'Expansion bytes leaked into opening');
      const sum = (a) => a.reduce((n, r) => n + r[1], 0);
      const stat = {
        motion: sum(used),
        total: sum(rows),
        staticCards: sum(rows.filter(([f]) => f.startsWith('ui/retina/') || f.endsWith('-card.webp'))),
        images: used.filter((r) => r[0].endsWith('.webp')).length,
        flow: used.filter((r) => r[0].endsWith('.bin')).length,
        summons: sum(used.filter(([n]) => /\/90[12]\./.test(n))),
        gpu: await page.evaluate(() => window.__AZEROTH_DEBUG__.getState().battle.graphics.motion),
      };
      console.log(side, stat);
      report.factions[side] = { ...stat, used, rows };
      assert.equal(stat.flow, stat.images);
      assert(stat.gpu.depth <= 160 && stat.gpu.depth * 2 >= stat.gpu.rows);
      assert(used.every(([f, b]) => {
        const file = /^motion\/(v18|v24|v33|v34|v35)\/(\d+)\.(webp|bin)$/.exec(f);
        return file && file[1] === atlas[file[2]]?.version && b > 0;
      }));
      assert.deepEqual(
        used
          .filter(([f]) => f.endsWith('.webp'))
          .map(([f]) => f.replace('.webp', '.bin'))
          .sort(),
        used
          .filter(([f]) => f.endsWith('.bin'))
          .map(([f]) => f)
          .sort(),
      );
      const loaded=used.filter(([k])=>k.endsWith('.webp')).map(([k])=>parseInt(k.split('/').pop()));
      assert.deepEqual(new Set(loaded),ids);
      assert.equal(stat.images,ids.size);
      assert(
        !rows.some(
          ([f]) =>
            f.includes('.study.') || f.includes('/Gallery-') || f.includes('study.worker') || f.startsWith('strides/'),
        ),
      );
      await page.close();
    }
    assert.deepEqual(report.errors, []);
  } finally {
    if (process.env.QA_RECEIPT) await fs.writeFile(process.env.QA_RECEIPT, JSON.stringify(report, null, 2));
    await browser.close();
    await server?.close();
  }
  if (!process.env.MEASURE_ONLY)
    for (const side of Object.values(report.factions))
      assert(side.motion < 3500000, side.motion + ' battle animation bytes');
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

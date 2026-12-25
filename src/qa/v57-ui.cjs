'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { capture, sheet, measure } = require('./blink-probe.cjs');
const { probePage, mountCandidate, fixtureURL } = require('./probe.cjs');

const out = path.resolve(process.env.AF_V57_OUT || path.join(process.env.AF_QA_OUT || 'artifacts/qa', 'v57'));
fs.mkdirSync(out, { recursive: true });
const phases = [['open', 0], ['mid', .55], ['closed', 1]];
const order = [136, 1136, 2136, 244, 1244, 1144, 151, 2151, 251, 2251, 152, 153, 252, 253];
const report = { passed: false, plates: [], errors: [] };

async function select(page, key) {
  const id = key % 1000;
  const form = ['present', 'origin', 'ultimate'][Math.floor(key/1000)];
  const group = [152, 153].includes(id) ? 'horde' : [252, 253].includes(id) ? 'alliance' : 'myths';
  const choose = async (action, value) => {
    const button = page.locator('.masterwork [data-action=art-' + action + '][data-value="' + value + '"]');
    if (await button.getAttribute('aria-pressed') !== 'true') await button.click();
  };
  await choose('group', group);
  if (group !== 'myths') await choose('bond', group === 'horde' ? 151 : 251);
  await choose('hero', id);
  if (group === 'myths') await choose('form', form);
  const folder = { present: 'ui/portraits', origin: 'epochs', ultimate: 'ui/ultimates' }[form];
  await page.waitForFunction(({ id, form, source }) => {
    const f = document.querySelector('.masterwork.painted-ready[data-motion=live2d]');
    const canvas = f?.querySelector('.epoch-canvas'), img = f?.querySelector('.art-window > img');
    return f?.dataset.portrait === String(id) && f.dataset.form === form && !f.hasAttribute('aria-busy') &&
      !f.querySelector('.art-afterimage, [data-error]') && canvas?.dataset.source === img?.dataset.source &&
      img?.dataset.source.split('?')[0] === source;
  }, { id, form, source: './assets/' + folder + '/' + id + '.webp' });
  return form;
}

const controls = {
  136: [[530,187], [594,191], [562,177], [622,205]],
  1136: [[518,181], [580,186]],
  2136: [[534,160], [578,158], [493,181], [527,193]],
};

function verify({ key, eyes, outside, changed }) {
  for (const p of outside) assert.equal(p.maxDelta, 0, key + ' outside eye ' + p.point);
  assert(changed[0] > 0 && changed[0] < changed[1], key + ' partial sweep');
  for (const { point, rgb, redMinusBlue, centerRedMinusBlue, above, below } of eyes) {
    const [open,,closed] = redMinusBlue;
    assert(rgb[0].some((v,i)=>Math.abs(v-rgb[2][i]) > 8), key + ' uncovered pupil ' + point);
    if (key === 136 || key === 2136) {
      assert(above[0] > 15 && below[0] <= 3 && below[1] > 15, key + ' top-down sweep ' + point);
      assert(centerRedMinusBlue[0]-centerRedMinusBlue[2] >= 18 && centerRedMinusBlue[2] <= 15,
        key + ' center pixel ' + point);
      assert(open > 18 && open-closed >= 18, key + ' red pupil ' + point);
      assert(closed <= 15, key + ' warm cast ' + point);
    }
    if (key === 1136) assert(closed > 10, 'origin skin ' + point);
    if (key === 152) assert(rgb[2][1] > rgb[2][0], 'green skin ' + point);
  }
}

async function run() {
  const { pupils } = await import('./v57-contract.mjs');
  assert.deepEqual([...order].sort((a,b)=>a-b), Object.keys(pupils).map(Number));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--use-gl=angle'] });
  try {
    const page = await probePage(browser, {
      viewport: { width: 1344, height: 1024 }, deviceScaleFactor: 1.5, offline: true, reducedMotion: 'no-preference',
    });
    page.setDefaultTimeout(12000);
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' || (m.type() === 'warning' && /shader|compile|linkProgram/i.test(m.text())))
        report.errors.push(m.text());
    });
    const isolated = await mountCandidate(page);
    await page.addInitScript(() => {
      window.__AZEROTH_ART_BLINK__ = 0;
      window.artDiagnostics = { links: 0, logs: [] };
      const link = WebGL2RenderingContext.prototype.linkProgram;
      WebGL2RenderingContext.prototype.linkProgram = function (program) {
        link.call(this, program);
        if (!this.canvas.classList?.contains('epoch-canvas')) return;
        window.artDiagnostics.links++;
        for (const log of [this.getProgramInfoLog(program),
          ...this.getAttachedShaders(program).map(s=>this.getShaderInfoLog(s))])
          if (log?.trim()) window.artDiagnostics.logs.push(log);
      };
    });
    await page.goto(fixtureURL + '?hall=1');
    await page.locator('.hall .art-link').click();
    const rows = [];
    for (const key of order) {
      const form = await select(page, key);
      const title = key + ' ' + form, name = key + '_' + form;
      const frames = [];
      for (const [phase, lid] of phases) {
        const frame = await capture(page, lid, pupils[key], path.join(out, name + '_' + phase + '.png'));
        assert.deepEqual(frame.size, [1024, key === 2136 ? 1280 : 1536]);
        if (frames.length) assert.deepEqual(frame.map, frames[0].map);
        frames.push(frame);
      }
      report.renderer = frames[0].renderer;
      const row = { title, images: frames.map(f => f.png) };
      rows.push(row);
      await sheet(page, [row], 4, path.join(out, name + '_400.png'));
      const data = { key, form, size: frames[0].size, canvas: frames[0].canvas, ...measure(key, pupils[key], frames, controls) };
      report.plates.push(data);
      console.log(JSON.stringify(data));
    }
    await sheet(page, rows, 1.5, path.join(out, 'all_14_blink_rigs.png'));
    report.shaders = await page.evaluate(()=>window.artDiagnostics);
    await page.locator('.masterwork .close').click();
    await isolated();
    assert.deepEqual(report.errors, []);
    assert(report.shaders.links > 0);
    assert.deepEqual(report.shaders.logs, []);
    report.plates.forEach(verify);
    report.passed = true;
    console.log('PASS 14 live gallery rigs, 42 frames, 400% triptychs and pixel checks', report.renderer, out);
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out, 'pixels.json'), JSON.stringify(report, null, 2));
  }
}
run().catch(e => { console.error(e, report.errors); process.exitCode = 1; });

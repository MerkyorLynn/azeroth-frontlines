'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { PNG } = require('pngjs');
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

// Read inside rAF immediately after the real WebGL draw. The default framebuffer
// is transient. Map landmarks through the gallery fit, overscan and t=0 breath.
async function capture(page, lid, landmarks, file) {
  const result = await page.locator('.masterwork .epoch-canvas').evaluate(async (canvas, { lid, landmarks }) => {
    window.__AZEROTH_ART_BLINK__ = lid;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const gl = canvas.getContext('webgl2');
    const img = canvas.parentElement.querySelector(':scope > img');
    const { naturalWidth: w, naturalHeight: h } = img;
    const { clientWidth: cw, clientHeight: ch } = canvas.parentElement;
    const fit = .958 * Math.min(cw / w, ch / h);
    const sx = fit * canvas.width / cw, sy = fit * canvas.height / ch;
    const px = x => canvas.width / 2 + sx * 1.032 * (x - w/2);
    const py = y => canvas.height / 2 + sy * (1.032 * (y - h/2) + .00125*h);
    const [[x,y], [u,v] = [x,y]] = landmarks;
    const face = document.createElement('canvas');
    face.width = 216;
    face.height = 140;
    const left = Math.round(px((x+u)/2)) - face.width/2, top = Math.round(py((y+v)/2)) - face.height/2;
    const rgba = new Uint8Array(face.width * face.height * 4);
    gl.readPixels(left, canvas.height - top - face.height, face.width, face.height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    const ctx = face.getContext('2d'), pixels = ctx.createImageData(face.width, face.height);
    const stride = face.width * 4;
    for (let i = 0; i < face.height; i++)
      pixels.data.set(rgba.subarray(i*stride, (i+1)*stride), (face.height-1-i)*stride);
    ctx.putImageData(pixels, 0, 0);
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      png: face.toDataURL(), size: [w,h], canvas: [canvas.width,canvas.height], glError: gl.getError(),
      renderer: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      map: [px(0)-left, py(0)-top, 1.032*sx, 1.032*sy],
    };
  }, { lid, landmarks });
  assert.equal(result.glError, 0);
  await page.screenshot({ path: path.join(out, file), animations: 'disabled' });
  return result;
}

// Compose lossless crops from the readbacks. Each panel uses the same origin.
async function sheet(page, rows, zoom, file) {
  const uri = await page.evaluate(async ({ rows, zoom }) => {
    const canvas = document.createElement('canvas');
    const w = 216*zoom, h = 140*zoom, gap = 8, header = 36;
    const cols = rows.length === 1 ? 1 : 2;
    canvas.width = (3*w + 4*gap)*cols;
    canvas.height = (header+h+gap)*Math.ceil(rows.length/cols);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#101421';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    for (const [i,row] of rows.entries()) {
      const y = Math.floor(i/cols)*(header+h+gap);
      for (const [j,uri] of row.images.entries()) {
        const x = (i%cols)*(3*w+4*gap) + gap + j*(w+gap);
        const img = new Image();
        img.src = uri;
        await img.decode();
        ctx.fillStyle = j ? '#e2e8f4' : '#ffd788';
        ctx.font = 'bold ' + (zoom > 2 ? 21 : 15) + 'px sans-serif';
        ctx.fillText([row.title + '   /   Open', 'Mid-Blink   0.55', 'Closed   1.0'][j], x, y+25);
        ctx.drawImage(img, x, y+header, w, h);
      }
    }
    return canvas.toDataURL();
  }, { rows, zoom });
  fs.writeFileSync(path.join(out, file), Buffer.from(uri.split(',')[1], 'base64'));
}

const controls = {
  136: [[530,187], [594,191], [562,177], [622,205]],
  1136: [[518,181], [580,186]],
  2136: [[534,160], [578,158], [493,181], [527,193]],
};

function measure(key, landmarks, frames) {
  const [dx,dy,sx,sy] = frames[0].map;
  const images = frames.map(f => PNG.sync.read(Buffer.from(f.png.split(',')[1], 'base64')));
  function patch(image, [x,y], radius) {
    const cx = Math.floor(dx+x*sx), cy = Math.floor(dy+y*sy);
    const values = [];
    for (let j=cy-radius; j<=cy+radius; j++) for (let i=cx-radius; i<=cx+radius; i++) {
      assert(i>=0 && i<image.width && j>=0 && j<image.height, key + ' sample outside crop');
      const n = (j*image.width+i)*4;
      assert.equal(image.data[n+3], 255, key + ' empty WebGL read');
      values.push(...image.data.subarray(n,n+3));
    }
    return values;
  }
  const [[x,y], [u,v] = [x,y]] = landmarks;
  const angle = Math.atan2(v-y, u-x);
  const eyes = landmarks.map(point => {
    const rgb = images.map(image => {
      const values = patch(image, point, 1);
      return [0,1,2].map(c => Math.round(values.filter((_,i)=>i%3===c).reduce((a,b)=>a+b,0)/9));
    });
    // A uniform dissolve would also affect the bottom of the iris at 55%.
    const sweep = distance => {
      const p = [point[0]-Math.sin(angle)*distance, point[1]+Math.cos(angle)*distance];
      const [open, ...rest] = images.map(image => patch(image, p, 0));
      return rest.map(channels => Math.max(...channels.map((n,i)=>Math.abs(n-open[i]))));
    };
    const dy = key === 2136 ? 2.5 : 4;
    const centerRedMinusBlue = images.map(image => {
      const [r,,b] = patch(image, point, 0);
      return r-b;
    });
    return { point, rgb, redMinusBlue: rgb.map(([r,,b])=>r-b), centerRedMinusBlue,
      above: sweep(-dy), below: sweep(dy) };
  });
  const outside = (controls[key] || []).map(point => {
    const [open,mid,closed] = images.map(image => patch(image, point, 2));
    const maxDelta = Math.max(...open.map((v,i)=>Math.max(Math.abs(mid[i]-v), Math.abs(closed[i]-v))));
    return { point, maxDelta };
  });
  const changed = images.slice(1).map(image => {
    let count = 0;
    for (let i=0; i<image.data.length; i+=4) {
      if ([0,1,2].some(c => Math.abs(images[0].data[i+c]-image.data[i+c]) > 4)) count++;
    }
    return count;
  });
  return { eyes, outside, changed };
}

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
        const frame = await capture(page, lid, pupils[key], name + '_' + phase + '.png');
        assert.deepEqual(frame.size, [1024, key === 2136 ? 1280 : 1536]);
        if (frames.length) assert.deepEqual(frame.map, frames[0].map);
        frames.push(frame);
      }
      report.renderer = frames[0].renderer;
      const row = { title, images: frames.map(f => f.png) };
      rows.push(row);
      await sheet(page, [row], 4, name + '_400.png');
      const data = { key, form, size: frames[0].size, canvas: frames[0].canvas, ...measure(key, pupils[key], frames) };
      report.plates.push(data);
      console.log(JSON.stringify(data));
    }
    await sheet(page, rows, 1.5, 'all_14_blink_rigs.png');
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

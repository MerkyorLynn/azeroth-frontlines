// Run from the project root after build. No network server, persistent profile,
// unsafe WebGPU flags, synthetic FPS, or production analytics are used.
const { probePage, fixtureOrigin, fixtureURL, mountCandidate } = require('./probe.cjs');
const { chromium } = require('playwright');
const { build } = require('esbuild');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { gzipSync } = require('node:zlib');
const out = process.env.AF_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'af-storm-'));
fs.mkdirSync(out, { recursive: true });
const heroes = [244, 136, 144, 145];
const desktop = { width: 1280, height: 800 };
const report = { origin: fixtureOrigin, mobile: [], gates: [], desktop: [], showcase: [], errors: [] };
const asset = name => fs.readFileSync(path.join('dist/assets', name), 'utf8');
const shot = (p, name) => p.screenshot({ path: path.join(out, name + '.png') });
const save = () => fs.writeFileSync(path.join(out, 'webgpu-50k.json'), JSON.stringify(report, null, 2));
const js = /index-[\w-]+\.js/, css = /index-[\w-]+\.css/;
const html = fs.readFileSync('dist/index.html', 'utf8');
const index = html.match(js)[0], style = html.match(css)[0];
const entry = asset(index);
const chunkRE = /WebGpuMythicStorm-[\w-]+\.js/;
const uiRE = /StormControls-[\w-]+\.js/;
const storm = (entry.match(chunkRE) || asset(entry.match(uiRE)[0]).match(chunkRE))[0];
const heroActive = id => '.webgpu-storm[data-active="1"][data-hero="' + id + '"]';

// Installed before application code. Keep the getter lazy even in the observer:
// testing the no-access path must not itself instantiate navigator.gpu.
function observe({ saveData, unavailable }) {
  if (saveData) Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
  const m = window.gpuQA = {
    reads: 0, adapters: 0, created: 0, overlays: 0, destroy: 0, buffers: [], adaptersInfo: [],
    dispatch: 0, draws: 0, uploaded: 0, configs: [], violations: [],
  };
  const get = Object.getOwnPropertyDescriptor(Navigator.prototype, 'gpu')?.get;
  Object.defineProperty(navigator, 'gpu', { configurable: true, get() {
    m.reads++;
    return unavailable ? undefined : get?.call(this);
  }});
  const selector = '.webgpu-storm,.storm-toggle,.storm-test';
  new MutationObserver(records => {
    for (const r of records) for (const n of r.addedNodes)
      if (n.nodeType === 1 && (n.matches(selector) || n.querySelector(selector))) m.overlays++;
  }).observe(document, { childList: true, subtree: true });
  // Observe the real calls, without changing descriptors, buffers or results.
  function hook(type, method, inspect) {
    const proto = window[type]?.prototype;
    if (!proto?.[method]) return;
    const original = proto[method];
    proto[method] = function (...args) {
      const result = original.apply(this, args);
      inspect(this, args, result);
      return result;
    };
  }
  hook('GPU', 'requestAdapter', (_, args, pending) => {
    m.adapters++;
    pending.then(adapter => {
      const info = adapter?.info;
      m.adaptersInfo.push(info ? [info.vendor, info.architecture, info.description, info.isFallbackAdapter] : []);
    }).catch(() => {});
  });
  hook('GPUCanvasContext', 'configure', (_, [d]) => m.configs.push(d.alphaMode));
  hook('GPUDevice', 'createBuffer', (device, [desc]) => {
    window.stormDevice = device;
    m.buffers.push({ size: desc.size, storage: !!(desc.usage & GPUBufferUsage.STORAGE) });
  });
  hook('GPUDevice', 'destroy', () => { m.destroy++; });
  hook('GPUQueue', 'writeBuffer', (_, [buf, , data, offset = 0, size]) => {
    const bytes = data.BYTES_PER_ELEMENT || 1;
    m.uploaded += size == null ? data.byteLength - offset * bytes : size * bytes;
    if (buf.usage & GPUBufferUsage.STORAGE) m.violations.push('CPU writes to particle storage');
  });
  hook('GPUComputePassEncoder', 'dispatchWorkgroups', (_, [x, y = 1, z = 1]) => {
    m.dispatch++;
    if (x !== 196 || y !== 1 || z !== 1) m.violations.push(['dispatch', x, y, z]);
  });
  hook('GPURenderPassEncoder', 'draw', (_, [n, count]) => {
    m.draws++;
    if (n !== 4 || count !== 50000) m.violations.push(['draw', n, count]);
  });
  hook('GPUDevice', 'createShaderModule', () => { m.created++; });
}

async function isolated(browser, name, options, run) {
  const { saveData, unavailable, inspectBattle, ...device } = options;
  const p = await probePage(browser, { viewport: desktop, offline: true, ...device });
  const requests = [];
  const error = e => report.errors.push(name + ': ' + String(e).slice(0, 800));
  p.setDefaultTimeout(18000);
  p.on('pageerror', error);
  p.on('console', msg => { if (msg.type() === 'error' || /uncaptured.*gpu|validation error/i.test(msg.text())) error(msg.text()); });
  p.on('request', r => {
    const u = new URL(r.url());
    if (u.origin !== fixtureOrigin || /\/events\/?$/.test(u.pathname)) error('Unexpected traffic ' + u.pathname);
    if (chunkRE.test(u.pathname) || uiRE.test(u.pathname)) requests.push(u.pathname);
  });
  const verify = await mountCandidate(p);
  await p.addInitScript(observe, { saveData, unavailable });
  if (inspectBattle) {
    // Same debug access as ultimate.cjs, only in this isolated response.
    const body = entry.replace(/fireSkyArrow:\(\)=>([\w$]+)\?\.sim\.fireSkyArrow\(\)/, 'inspect:fn=>fn($1),$&');
    assert.notEqual(body === entry, true, 'Could not locate battle debug method');
    await p.route(fixtureOrigin + '/assets/' + index, r => r.fulfill({ contentType: 'application/javascript', body }));
  }
  const start = report.errors.length;
  try {
    console.log('QA', name);
    await run(p, requests);
    await verify();
    assert.deepEqual(report.errors.slice(start), []);
  } catch (e) {
    await shot(p, name + '-failed').catch(() => {});
    throw e;
  } finally {
    await p.context().close();
    save();
  }
}

const mobileCases = [
  [390, 844, 'iPhone; CPU iPhone OS 17_4 like Mac OS X', 'MicroMessenger/8.0.51'],
  [360, 640, 'Linux; Android 14; Pixel 8'],
  [320, 568, 'iPhone; CPU iPhone OS 16_6 like Mac OS X'],
  [568, 320, 'Linux; Android 13'],
];

async function noStorm(p, requests) {
  const m = await p.evaluate(() => window.gpuQA);
  const row = { requests, reads: m.reads, adapters: m.adapters, overlays: m.overlays,
    shaders: m.created, buffers: m.buffers.length, draws: m.draws,
    dom: await p.locator('.webgpu-storm,.storm-toggle,.storm-test').count() };
  assert.deepEqual(row, { requests: [], reads: 0, adapters: 0, overlays: 0, shaders: 0, buffers: 0, draws: 0, dom: 0 });
  return row;
}

// rAF timestamps measure actual scheduling. No screenshots or CDP polling in
// this interval. The first frame establishes a baseline, never a dropped sample.
function sample({ hero, count }) {
  const m = window.gpuQA;
  const field = hero ? window.crowd.field : window.__AZEROTH_DEBUG__.inspect(c => c.field);
  const intervals = [];
  let last, previous, minBatched = Infinity, maxCalls = 0;
  let maxUpload = 0, minUpload = Infinity, peak = 0, violations = 0;
  return new Promise(resolve => {
    function frame(t) {
      const stats = field.snapshot();
      if (last !== undefined) {
        intervals.push(t - last);
        minBatched = Math.min(minBatched, stats.motion.batched);
        maxCalls = Math.max(maxCalls, stats.drawCalls);
        if (hero) {
          const draw = m.draws - previous.draws, dispatch = m.dispatch - previous.dispatch;
          const uploaded = m.uploaded - previous.uploaded;
          if (!document.querySelector('.webgpu-storm[data-active="1"][data-hero="' + hero + '"]') ||
              draw !== 1 || dispatch !== 1 || uploaded >= 768 || uploaded < 1) violations++;
          maxUpload = Math.max(maxUpload, uploaded);
          minUpload = Math.min(minUpload, uploaded);
          peak = Math.max(peak, draw, dispatch);
        }
      }
      last = t;
      previous = { draws: m.draws, dispatch: m.dispatch, uploaded: m.uploaded };
      if (intervals.length < count) return requestAnimationFrame(frame);
      const ms = intervals.reduce((a, b) => a + b, 0);
      intervals.sort((a, b) => a - b);
      resolve({ frames: count, ms, fps: +(1000 * count / ms).toFixed(2),
        p99: +intervals[Math.ceil(count * .99) - 1].toFixed(2), maxMs: +intervals[count - 1].toFixed(2),
        over25: intervals.filter(x => x > 25).length, minBatched, maxCalls,
        ...(hero ? { hero, maxUpload, minUpload, peak, violations } : {}) });
    }
    requestAnimationFrame(frame);
  });
}
function budget(metrics) {
  console.log('timing', metrics);
  assert.ok(metrics.fps >= 59.95 && metrics.over25 === 0, '60.0 FPS / 0 long frames ' + JSON.stringify(metrics));
  assert.ok(metrics.maxCalls > 0 && metrics.maxCalls <= 10, 'WebGL2 draw budget ' + JSON.stringify(metrics));
  assert.ok(metrics.minBatched >= (metrics.hero ? 30 : 2), 'Missing units ' + JSON.stringify(metrics));
  if (metrics.hero) assert.equal(metrics.violations, 0, 'Invalid WebGPU frame ' + JSON.stringify(metrics));
}

async function campaign(p,arenaId) {
  await p.goto(fixtureURL + '?hall=1');
  await p.locator('[data-action="choose-faction"][data-value="alliance"]').first().click();
  await p.locator('[data-action="guide-sortie"]').first().click();
  await p.waitForSelector('#field canvas');
  await p.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(true));
  await p.waitForSelector('.outcome');
  await p.locator('[data-action="home"]').first().click();
  await p.waitForSelector('.hub');
  await p.evaluate(arenaId => window.__AZEROTH_DEBUG__.startBattle({ mode: 'practice', ai: false, banners: false, arenaId }),arenaId);
  await p.waitForFunction(() => window.__AZEROTH_DEBUG__.inspect(c => {
    const m = c.field.snapshot().motion;
    return m.loaded === m.requested && m.loaded > 0;
  }));
}
async function cast(p) {
  await p.evaluate(() => window.__AZEROTH_DEBUG__.inspect(c => {
    const s = c.sim, lane = -4.2;
    const hero = s.spawn(0, 244, lane, 3.15);
    const target = s.spawn(1, s.queues[1].find(id => id === 103) || s.queues[1][0], lane, -.76);
    for (const unit of s.units) { unit.age = 2; unit.hp = unit.maxHp = 3000; }
    hero.strikes = hero.opener;
    hero.skillCD = 0;
    s.strike(hero, target);
  }));
  await p.waitForSelector('.myth-cue[data-cast="244"]');
}

async function mobiles(browser) {
  for (const [width, height, os, suffix = ''] of mobileCases) {
    const viewport = { width, height }, name = 'mobile-' + width + 'x' + height;
    const userAgent = 'Mozilla/5.0 (' + os + ') AppleWebKit/537.36 Mobile Safari/537.36 ' + suffix;
    const options = { viewport, userAgent, inspectBattle: true, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
    await isolated(browser, name, options, async (p, requests) => {
      await campaign(p);
      assert.deepEqual(await p.evaluate(() => [innerWidth, innerHeight]), [width, height]);
      await cast(p);
      await p.waitForTimeout(240);
      await shot(p, name);
      await p.waitForFunction(() => window.__AZEROTH_DEBUG__.inspect(c => c.field.snapshot().motion.batched >= 2));
      // Re-cast to time a full ultimate independently of the capture overhead.
      await p.waitForSelector('.myth-cue[data-cast="244"]', { state: 'detached' });
      await cast(p);
      const metrics = await p.evaluate(sample, { count: 120 });
      report.mobile.push({ viewport, userAgent, metrics, ...await noStorm(p, requests) });
      budget(metrics);
    });
  }
  for (const [name, opts] of Object.entries({
    narrow: { viewport: { width: 899, height: 800 } }, touch: { hasTouch: true },
    wechat: { userAgent: 'Mozilla/5.0 Mac MicroMessenger/8.0' },
    mobileUA: { userAgent: 'Mozilla/5.0 Android 14' }, saveData: { saveData: true },
  })) await isolated(browser, name, opts, async (p, requests) => {
    await p.goto(fixtureURL + '?showcase=244');
    await p.waitForSelector('.showcase-body[data-phase="cast"]');
    report.gates.push({ name, ...await noStorm(p, requests) });
  });
}

async function crowdScript() {
  // Extend the existing 30-unit fixture in memory. Keep live combat running;
  // pin only the signature being studied so another hero cannot steal the layer.
  const source = fs.readFileSync('src/qa/crowd.ts', 'utf8') + [
    '', 'let focus = 0;',
    'const paint = sim.onFx;',
    'sim.onFx = e => { if (!e.signature || e.signature === focus) paint(e); };',
    'window.crowd = { field, sim, burst(id) {',
    '  if(id<3){',
    '    focus=id;',
    '    sim.onRiverImpact(id===1?"heavy":"arrow",{x:-4.2,z:1.56});',
    '    return;',
    '  }',
    '  const from = sim.units.find(a => a.unit?.id === id && !a.summonName && a.hp > 0);',
    '  const to = sim.units.filter(a => a.side !== from.side && a.hp > 0)',
    '    .sort((a,b) => Math.hypot(a.x-from.x,a.z-from.z)-Math.hypot(b.x-from.x,b.z-from.z))[0];',
    '  focus = id;',
    '  sim.onFx({ kind:"hit", signature:id, from, to, color:"#ffdf78" });',
    '} };',
  ].join('\n');
  const result = await build({
    stdin: { contents: source, loader: 'ts', sourcefile: 'crowd.ts', resolveDir: path.resolve('src/qa') },
    bundle: true, minify: true, write: false, target: 'es2020', platform: 'browser', format: 'esm',
    plugins: [{ name: 'same-candidate-storm', setup(b) {
      b.onResolve({ filter: /WebGpuMythicStorm(\.ts)?$/ }, () => ({ path: '/assets/' + storm, external: true }));
    }}],
  });
  return result.outputFiles[0].text;
}
async function toggle(p, on) {
  await p.locator('.storm-toggle').click();
  await p.waitForSelector('.storm-toggle[aria-pressed="' + on + '"]');
}
async function settings(p) {
  const row = await p.evaluate(() => {
    const overlay = document.querySelector('.webgpu-storm');
    const gl = overlay.parentElement.querySelector('canvas:not(.webgpu-storm)');
    const a = overlay.getBoundingClientRect(), b = gl.getBoundingClientRect();
    return {
      width: overlay.width, height: overlay.height, pointer: getComputedStyle(overlay).pointerEvents,
      mismatch: Math.max(...['width','height','left','top'].map(k => Math.abs(a[k] - b[k]))),
      metrics: window.gpuQA,
    };
  });
  const m = row.metrics;
  assert.ok(row.width > 0 && row.height > 0 && row.pointer === 'none' && row.mismatch <= 1, 'Canvas geometry mismatch');
  assert.ok(m.configs.length > 0 && m.configs.every(x => x === 'premultiplied'));
  assert.deepEqual(m.buffers.filter(x => x.storage).map(x => x.size), [50000 * 32]);
  assert.ok(m.adapters === 1 && m.created > 0 && m.draws > 0 && m.dispatch === m.draws);
  assert.ok(!m.adaptersInfo.some(([vendor, arch, desc, fallback]) =>
    fallback || /swiftshader|llvmpipe|software/i.test([vendor,arch,desc].join(' '))), 'Hardware WebGPU required');
  assert.deepEqual(m.violations, []);
  return row;
}

async function loadCrowd(p, src) {
  await p.route(fixtureURL, r => r.fulfill({ contentType: 'text/html',
    body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body><main class="duel">' +
      '<div class="battle-top"></div><div class="battle-hud"><span class="cast-title"></span></div>' +
      '<div id="field"></div></main></body></html>' }));
  await p.goto(fixtureURL);
  await p.addStyleTag({ path: path.resolve('dist/assets', style) });
  await p.evaluate(() => { window.redCrowd = true; window.sixCrowd = true; });
  await p.addScriptTag({ type: 'module', content: src });
  await p.waitForFunction(() => window.ready?.());
  await p.waitForSelector('.storm-toggle[aria-pressed=false]');
  await toggle(p, true);
}
async function burst(p, id) {
  await p.evaluate(id => window.crowd.burst(id), id);
  await p.waitForSelector(heroActive(id));
}
async function extreme(browser) {
  const src = await crowdScript();
  await isolated(browser, 'crowd', {}, async (p, requests) => {
    await loadCrowd(p, src);
    const liveHeroes=await p.evaluate(()=>window.crowd.sim.units.filter(a=>!a.summonName).map(a=>a.unit.id));
    for(const id of [...heroes,151,251])assert(liveHeroes.includes(id),'Missing real actor '+id);
    for (const id of [...heroes,151,251,1,2]) {
      await p.waitForSelector('.webgpu-storm[data-active="1"]', { state:'detached' });
      await burst(p, id);
      if (id>2) await p.evaluate(() => window.crowd.sim.onRiverImpact('heavy',{x:4.2,z:1.5}));
      await p.waitForTimeout(390);
      assert.equal(await p.locator('.webgpu-storm').getAttribute('data-hero'), String(id));
      const gap = await p.evaluate(() => {
        const cue = document.querySelector('.myth-cue.enemy');
        const badge = document.querySelector('.battle-hud .storm-tools output');
        if (!cue || !badge?.textContent) return null;
        const a = cue.getBoundingClientRect(), b = badge.getBoundingClientRect();
        return Math.max(a.top - b.bottom, a.left - b.right, b.left - a.right, b.top - a.bottom);
      });
      (report.clearance ??= []).push({ id, gap });
      if (gap != null) assert(gap >= 12, 'Enemy art overlaps the GPU readout: ' + gap);
      await shot(p, 'crowd-' + id);
      await p.waitForSelector(heroActive(id), { state: 'detached' });
      await burst(p, id);
      const metrics = await p.evaluate(sample, { hero: id, count: 96 });
      report.desktop.push(metrics);
      budget(metrics);
    }
    assert(report.clearance.some(row => row.id === 244 && row.gap >= 12), 'No enemy 244 with an active FPS readout');
    report.hardware = await settings(p);
    assert.equal(requests.filter(r => chunkRE.test(r)).length, 1);
    // Separate overload drill. Render ten real, deliberately long intervals,
    // never patch clocks or edit watchdog state. Verify WebGL continues.
    await burst(p, 244);
    const drill = await p.evaluate(() => new Promise(resolve => {
      const m = window.gpuQA, before = m.destroy;
      const times = [];
      let last;
      function overload() {
        const now = performance.now();
        if (last != null) times.push(now - last);
        if (m.destroy > before || times.length === 10) {
          resolve({ times, destroyed: m.destroy - before });
          return;
        }
        last = now;
        while (performance.now() - now < 24) { /* force a real slow frame */ }
        requestAnimationFrame(overload);
      }
      requestAnimationFrame(overload);
    }));
    report.watchdog = drill;
    assert.ok(drill.times.every(ms => ms > 19) && drill.times.length === 10 && drill.destroyed === 1, JSON.stringify(drill));
    await p.waitForSelector('.webgpu-storm', { state: 'detached' });
    const before = await p.evaluate(() => window.gpuQA.draws);
    await p.evaluate(() => window.crowd.burst(145));
    const fallback = await p.evaluate(() => window.measure(60));
    report.fallback = fallback;
    assert.equal(await p.evaluate(() => window.gpuQA.draws), before);
    assert.ok(fallback.minBatched >= 30 && fallback.maxCalls > 0 && fallback.maxCalls <= 10);
  });
}

async function controls(browser) {
  await isolated(browser, 'unsupported', { unavailable: true }, async (p, requests) => {
    await p.goto(fixtureURL + '?showcase=244');
    await p.waitForSelector('.showcase-body[data-phase="cast"]');
    assert.equal(await p.locator('.webgpu-storm,.storm-toggle,.storm-test').count(), 0);
    assert.equal(requests.filter(r => chunkRE.test(r)).length, 0);
    report.unsupported = await p.evaluate(() => window.gpuQA);
    assert.equal(report.unsupported.adapters, 0);
  });
  await isolated(browser, 'duel', { inspectBattle: true }, async (p, requests) => {
    await campaign(p);
    await p.waitForSelector('.storm-toggle[aria-pressed=false]');
    assert.equal(requests.filter(r => chunkRE.test(r)).length, 0);
    assert.equal(await p.locator('.webgpu-storm').count(), 0);
    await toggle(p, true);
    await cast(p);
    await p.waitForSelector(heroActive(244));
    await p.waitForTimeout(350);
    await shot(p, 'duel-enabled');
    report.duel = await settings(p);
    await toggle(p, false);
    await p.waitForSelector('.webgpu-storm', { state: 'detached' });
    await p.waitForFunction(() => window.gpuQA.destroy > 0);
    await shot(p, 'duel-disabled');
  });
  for (const id of heroes) {
    await isolated(browser, 'showcase-' + id, {}, async (p, requests) => {
      await p.goto(fixtureURL + '?showcase=' + id);
      await p.waitForSelector('.showcase-body[data-hero="' + id + '"] .storm-toggle[aria-pressed=false]');
      assert.equal(requests.filter(r => chunkRE.test(r)).length, 0);
      assert.equal(await p.locator('.webgpu-storm').count(), 0);
      await p.locator('.storm-test').click();
      await p.waitForSelector(heroActive(id));
      await p.waitForSelector('.storm-toggle[aria-pressed=true]');
      await p.waitForTimeout(410);
      await shot(p, 'showcase-' + id);
      assert.equal(requests.filter(r => chunkRE.test(r)).length, 1);
      report.showcase.push({ id, ...await settings(p) });
      if (id === 145) {
        // Real GPUDevice.lost, not a fabricated event or a simulated callback.
        report.deviceLoss = await p.evaluate(async () => {
          const device = window.stormDevice;
          const pending = device.lost;
          device.destroy();
          return (await pending).reason;
        });
        assert.equal(report.deviceLoss, 'destroyed');
        await p.waitForSelector('.webgpu-storm', { state: 'detached' });
        assert.equal(await p.locator('.storm-toggle[aria-pressed=true]').count(), 0);
        const before = await p.evaluate(() => window.gpuQA.draws);
        await p.waitForTimeout(500);
        assert.equal(await p.evaluate(() => window.gpuQA.draws), before);
        assert.ok(await p.locator('.show-field canvas').first().isVisible());
      }
    });
  }
}

async function tides(browser) {
  report.tides=[];
  for (const [arenaId,mode,desktopGpu] of [
    ['durotar_elwynn',0,true],['blackrock',1,true],['icecrown',2,true],['durotar_elwynn',0,false]
  ]) {
    const tag='river-'+arenaId+(desktopGpu?'-gpu':'-touch');
    const options = {inspectBattle:true,deviceScaleFactor:2,viewport:desktopGpu?{width:1360,height:920}:{width:390,height:844},
      isMobile:!desktopGpu, hasTouch:!desktopGpu};
    await isolated(browser,tag,options,async(p,requests)=>{
      await campaign(p,arenaId);
      if(desktopGpu)await toggle(p,true);
      const state=()=>p.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(({sim,field})=>{
        const {id,webgl2,uBiomeMode,pierWaves,crossings,volleys,drawCalls,texture,pressure}=field.snapshot();
        return {id,webgl2,uBiomeMode,pierWaves,crossings,volleys,drawCalls,texture,pressure,time:sim.elapsed,
          guards:sim.units.filter(u=>u.arrowGuard&&!u.summonName).length, events:window.waterLog};
      }));
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.inspect(({field})=>field.snapshot().texture));
      const before=await state();
      assert(before.webgl2 && before.id===arenaId && before.uBiomeMode===mode,JSON.stringify(before));
      await shot(p,tag+'-baseline');
      await p.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(({sim})=>{
        const receive=sim.onRiverImpact;
        window.waterLog=[];
        sim.onRiverImpact=(kind,a)=>{
          window.waterLog.push({kind,t:sim.elapsed,id:a.unit.id,x:a.x,z:a.z,age:a.age});
          receive(kind,a);
        };
        if(!sim.spawn(0,204,-4.2,2.55))throw Error('heavy spawn failed');
      }));
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.inspect(({field})=>field.snapshot().crossings>0));
      if(desktopGpu)await p.waitForSelector(heroActive(1));
      await p.waitForTimeout(230);
      await shot(p,tag+'-heavy');
      if(desktopGpu) await p.waitForTimeout(530); // allow the screenshot's compositor work to finish
      const heavy=await state();
      assert.equal(heavy.crossings,1);
      assert.deepEqual(heavy.pierWaves,[2,2,0,0]);
      const fired=await p.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(({sim})=>{
        const t=sim.elapsed;
        if(!sim.fireSkyArrow())throw Error('volley rejected');
        return t;
      }));
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.inspect(({field})=>field.snapshot().volleys===1));
      if(desktopGpu)await p.waitForSelector(heroActive(2));
      await p.waitForTimeout(197);
      await shot(p,tag+'-volley');
      const volley=await state();
      assert.equal(volley.volleys,1);
      assert.equal(volley.guards,4);
      assert.deepEqual(volley.pierWaves,[3,3,3,3]);
      const hits=volley.events.filter(a=>a.kind==='arrow');
      assert.equal(hits.length,4);
      assert(hits.every(a=>a.t-fired>=.135 && a.t-fired<=.18),JSON.stringify({fired,hits}));
      for(const r of [before,heavy,volley])assert(r.drawCalls>0 && r.drawCalls<=10);
      await p.waitForTimeout(395);
      await shot(p,tag+'-trail');
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.inspect(({field})=>field.snapshot().pierWaves.every(w=>w===0)));
      const clean=await state();
      assert.equal(clean.volleys,1);
      const guard=desktopGpu?(await settings(p)).metrics:await noStorm(p,requests);
      report.tides.push({tag,before,heavy,fired,volley,clean,guard});
      console.log(tag,'landing',hits[0].t-fired,'s',volley.drawCalls,'calls');
    });
  }
  report.passed=true;
  console.log('PASS live river crossings and simultaneous four-guard landings');
}

async function live(browser) {
  report.live=[];
  for (const warm of [false,true]) await isolated(browser,'timed-'+warm,
    {inspectBattle:true,deviceScaleFactor:2,viewport:{width:1360,height:920}},async(p)=>{
    await campaign(p);
    await toggle(p,true);
    if(warm){
      await p.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(({sim})=>!!sim.spawn(0,204,-4.2,2.55)));
      await p.waitForSelector(heroActive(1));
    }
    const result=await p.evaluate(warm=>new Promise(resolve=>{
      const stamps=[],fps=[],frames=[],schedule=[],g=window.gpuQA;
      const c=window.__AZEROTH_DEBUG__.inspect(b=>b);
      let fired=false,ok=false,last,first=-1,peak=0,seenHeavy=false;
      const ui=document.querySelector('.storm-tools output');
      const surface=document.querySelector('.webgpu-storm');
      function frame(t){
        if(last!==undefined)stamps.push(+(t-last).toFixed(2));
        last=t;
        const i=stamps.length;
        if(i===14){fired=true;ok=c.sim.fireSkyArrow()}
        if(surface.dataset.hero==='1')seenHeavy=true;
        if(surface.dataset.hero==='2' && first===-1) first=i;
        if(fired && ui.textContent && fps.at(-1)!==ui.textContent) fps.push(ui.textContent);
        peak=Math.max(peak,c.field.snapshot().drawCalls);
        schedule.push([g.draws,g.dispatch,surface.dataset.hero||'',c.field.snapshot().motion.loaded]);
        if(i<127)return requestAnimationFrame(frame);
        const sorted=[...stamps].sort((a,b)=>a-b);
        const long=stamps.map((ms,j)=>ms>25?[j,ms,schedule[j],schedule[j+1]]:null).filter(Boolean);
        const missed=schedule.slice(first+1).filter(([n,d,h],j)=>n-schedule[first+j][0]!==1 || n!==d || h!=='2').length;
        resolve({warm,ok,seenHeavy,first,peak,ms:t,rate:+(1000*i/stamps.reduce((a,b)=>a+b,0)).toFixed(3),
          p99:sorted[Math.ceil(.99*i)-1],max:sorted.at(-1),frames:i,missed,long,fps});
      }
      requestAnimationFrame(frame);
    }),warm);
    report.live.push(result);
    console.log(JSON.stringify(result));
    await settings(p);
  });
  for(const r of report.live){
    assert(r.ok && r.seenHeavy===r.warm && r.first>=20 && r.first<=26 && r.peak<=10 && !r.missed);
    assert(r.rate>=59.95 && !r.long.length);
  }
  report.passed=true;
}

async function studies(browser) {
  report.previews=[];
  for(const id of [151,251]) await isolated(browser,'preview-'+id,{},async(p,requests)=>{
    await p.goto(fixtureURL+'?showcase='+id);
    await p.waitForSelector('.showcase-body[data-hero="'+id+'"] .storm-toggle[aria-pressed=false]');
    assert.equal(requests.filter(r=>chunkRE.test(r)).length,0);
    await p.locator('.storm-test').click();
    await p.waitForSelector(heroActive(id));
    const metrics=await p.evaluate(()=>new Promise(resolve=>{
      const g=window.gpuQA;
      let prev=0,draws=0,dispatch=0,invalid=0;
      const times=[];
      function step(now){
        if(prev){
          times.push(now-prev);
          if(g.draws!==draws+1 || g.dispatch!==dispatch+1)invalid++;
        }
        prev=now;draws=g.draws;dispatch=g.dispatch;
        if(times.length<100)return requestAnimationFrame(step);
        resolve({rate:+(100000/times.reduce((a,b)=>a+b)).toFixed(3),max:Math.max(...times),invalid,frames:times.length,spikes:times.flatMap((ms,i)=>ms>19?[[i,ms]]:[])});
      }
      requestAnimationFrame(step);
    }));
    console.log('preview',id,metrics);
    const hw=await settings(p);
    report.previews.push({id,metrics,hw});
    await p.locator('.storm-test').click();
    await p.waitForTimeout(id===151?1010:485);
    await shot(p,'study-'+id);
    const bounds=await p.evaluate(async()=>{
      const root=document.querySelector('.showcase-body'), crop=root.querySelector('.show-crop');
      const img=root.querySelector('.show-plate img');
      await img.decode();
      const rect=s=>root.querySelector(s).getBoundingClientRect();
      const clip=rect('.show-crop'),gl=rect('.show-field canvas:not(.webgpu-storm)'), gpu=rect('.webgpu-storm');
      const controls=['.storm-toggle','.storm-test'].map(rect);
      return {drift:gpu.x+.5*gpu.width-clip.x-.5*clip.width, y:gpu.y+.578*gpu.height-clip.y-.5*clip.height,
        stack:Math.max(...['x','y','width','height'].map(k=>Math.abs(gpu[k]-gl[k]))),
        edges:Math.min(...controls.flatMap(el=>[el.left-clip.left,clip.right-el.right,el.top-clip.top,clip.bottom-el.bottom])),
        scroll:Math.abs(crop.scrollLeft)+Math.abs(crop.scrollTop),
        full:root.querySelectorAll('.show-nav button').length,
        width:img.naturalWidth,height:img.naturalHeight};
    });
    console.log('bounds',bounds);
    report.previews.at(-1).bounds=bounds;
    assert(Math.abs(bounds.drift)<2 && Math.abs(bounds.y)<2 && bounds.stack<1 && bounds.edges>=0 && bounds.scroll===0);
    assert.deepEqual([bounds.full,bounds.width,bounds.height],[6,1024,1536]);
    const other=id===151?251:151;
    await p.locator('.show-nav [data-value="'+other+'"]').click();
    await p.waitForSelector('.showcase-body[data-hero="'+other+'"]');
    await p.keyboard.press('Escape');
    await p.waitForSelector('.showcase-body',{state:'detached'});
    assert.equal(await p.evaluate(()=>window.gpuQA.destroy),1);
  });
  for(const id of [151,251]) await isolated(browser,'touch-'+id,{viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2},async(p,requests)=>{
    await p.goto(fixtureURL+'?showcase='+id);
    await p.waitForSelector('.showcase-body .show-field canvas');
    await p.waitForTimeout(990);
    await p.locator('[data-local="replay"]').click();
    await p.waitForTimeout(516);
    await shot(p,'touch-'+id);
    await noStorm(p,requests);
  });
  for(const {metrics:m} of report.previews)assert(m.rate>=59.95 && m.max<=25 && !m.invalid,JSON.stringify(m));
  report.passed=true;
}

async function main() {
  console.log('WebGPU isolated QA', out);
  const code = asset(storm);
  report.bundle = { index, style, storm, raw: Buffer.byteLength(code), gzip: gzipSync(code).length };
  console.log(report.bundle);
  assert.ok(report.bundle.gzip < 8192, 'Storm chunk exceeds 8 KiB gzip');
  assert.match(code, /@compute\s*@workgroup_size\(\s*256\s*\)/);
  assert.match(code, /triangle-strip/);
  assert.ok(!entry.includes('@workgroup_size') && !html.includes(storm), 'Shader bundled into initial load');
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH,
    args: ['--use-gl=angle', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  try {
    if(process.argv.includes('--studies'))return await studies(browser);
    if(process.argv.includes('--live'))return await live(browser);
    if(process.argv.includes('--river'))return await tides(browser);
    await mobiles(browser);
    await controls(browser);
    await extreme(browser);
    assert.deepEqual(report.errors, []);
    report.passed = true;
    console.log('PASS mobile isolation, showcase, duel, 30 fighters, 50k, device loss and watchdog');
  } finally {
    await browser.close();
    save();
  }
}
main().catch(e => { report.failure = String(e.stack || e); save(); console.error(e); process.exitCode = 1; });

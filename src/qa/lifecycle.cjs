// Run the real renderers in a single document so reloads cannot mask a leak.
const { chromium } = require('playwright');
const { probePage, mountCandidate, fixtureURL } = require('./probe.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const out = process.env.AF_QA_OUT || fs.mkdtempSync(path.join(require('node:os').tmpdir(),'af-life-'));
fs.mkdirSync(out, { recursive:true });

function devices() {
  const s = window.resources = { gl:0, loseCalls:0, released:0, device:0, destroyed:0, buffers:0, freed:0,
    bytes:0, peakBytes:0, url:0, revoked:0, voices:0, ended:0, textures:0, textureDeletes:0 };
  // A detached canvas can become unreachable before the browser dispatches
  // contextlost. Keep it alive until that event and release it before GC.
  const pending = window.pendingLoss = new Map();
  const contexts = new WeakSet(), seen = new WeakSet();
  const wrap = (obj, key, after) => {
    const original = obj[key];
    obj[key] = function (...args) {
      const result = original.apply(this, args);
      after(this, result, args);
      return result;
    };
  };
  wrap(HTMLCanvasElement.prototype, 'getContext', (canvas, gl, args) => {
    if (!gl || !/^webgl/.test(args[0]) || contexts.has(gl)) return;
    contexts.add(gl);
    s.gl++;
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) wrap(ext, 'loseContext', () => s.loseCalls++);
    pending.set(canvas, gl);
    canvas.addEventListener('webglcontextlost', () => {
      pending.delete(canvas);
      s.released++;
    }, {once:true});
  });
  wrap(WebGL2RenderingContext.prototype, 'createTexture', (_, texture) => {
    if (texture) { s.textures++; seen.add(texture); }
  });
  wrap(WebGL2RenderingContext.prototype, 'deleteTexture', (_, __, [texture]) => {
    if (seen.delete(texture)) s.textureDeletes++;
  });
  wrap(GPUAdapter.prototype,'requestDevice',(_, pending) => pending.then(() => s.device++));
  wrap(GPUDevice.prototype,'destroy',d => { if (!seen.has(d)) { seen.add(d); s.destroyed++; } });
  wrap(GPUDevice.prototype,'createBuffer',(_, buffer) => {
    s.buffers++; seen.add(buffer); s.bytes+=buffer.size; s.peakBytes=Math.max(s.peakBytes,s.bytes);
  });
  wrap(GPUBuffer.prototype,'destroy',b => { if (seen.delete(b)) { s.freed++; s.bytes-=b.size; } });
  wrap(URL,'createObjectURL',() => s.url++);
  wrap(URL,'revokeObjectURL',() => s.revoked++);
  wrap(BaseAudioContext.prototype,'createBufferSource',(_,node) => {
    s.voices++;
    node.addEventListener('ended',() => s.ended++, {once:true});
  });
}
async function main() {
  const browser = await chromium.launch({ executablePath:process.env.CHROME_PATH,
    args:['--use-gl=angle','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'] });
  const rows = [], errors = [], heroes = new Set();
  const save = () => fs.writeFileSync(path.join(out,'lifecycle.json'), JSON.stringify({rows,errors,heroes:[...heroes]}, null, 2));
  try {
    const p = await probePage(browser,{viewport:{width:1280,height:800}});
    const check = await mountCandidate(p);
    p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(devices);
    const cdp = await p.context().newCDPSession(p);
    // Return only coordinates, never an element handle. A debugger retaining a
    // clicked button would also retain its scene via DOM event handlers.
    const visible = (selector, opts = {}) => p.waitForFunction(({selector, detached}) => {
      const el = document.querySelector(selector);
      return detached ? !el : !!el?.getClientRects().length;
    }, {selector, detached:opts.state === 'detached'}, {timeout:opts.timeout ?? 10000});
    const click = async selector => {
      await visible(selector);
      const [x,y] = await p.evaluate(async selector => {
        const el = document.querySelector(selector);
        el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
        await new Promise(requestAnimationFrame);
        const r = el.getBoundingClientRect();
        return [r.x+r.width/2,r.y+r.height/2];
      },selector);
      await p.mouse.click(x,y);
    };
    const ready = () => visible('.masterwork.painted-ready:not([aria-busy]) canvas',{timeout:8000});
    const action = (key,v) => click('[data-action="'+key+'"]'+(v?'[data-value="'+v+'"]':''));
    const rest = async () => {
      await p.waitForFunction(() => !document.querySelector('.webgpu-storm,.duel,.masterwork,.show-field'));
      // Context-loss notifications are dispatched asynchronously. Do not
      // garbage collect a detached canvas before its notification arrives.
      await p.waitForFunction(() => window.resources.released === window.resources.gl,
        undefined, { timeout: 4000 }).catch(async e => {
          console.error(await p.evaluate(()=>({ ...window.resources, waiting:[...window.pendingLoss].map(
            ([c,g])=>[c.className,c.width,c.height,c.isConnected,g.isContextLost()]) })));
          throw e;
        });
      await p.waitForTimeout(300);
      // Playwright logs element handles to the DevTools console. Drop only
      // debugger history before sampling so it cannot retain detached scenes.
      await p.evaluate(() => console.clear());
      await cdp.send('Runtime.discardConsoleEntries');
      await cdp.send('HeapProfiler.collectGarbage');
      const heap = await cdp.send('Runtime.getHeapUsage');
      const dom = await cdp.send('Memory.getDOMCounters');
      return await p.evaluate(({heap,dom}) => ({...window.resources, ...heap,...dom,
        canvases:document.querySelectorAll('canvas').length, live:document.querySelectorAll('.epoch-canvas').length}),{heap,dom});
    };
    await p.goto(fixtureURL+'?hall=1');
    await action('choose-faction','alliance');
    await action('guide-sortie');
    await visible('#field canvas');
    const home = async () => {
      await p.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(true));
      await visible('.outcome');
      await action('home');
      await visible('.hub');
    };
    await home();
    const baseline = await rest();
    console.log('baseline',JSON.stringify(baseline));
    for (let round=1;round<=20;round++) {
      await click('.hub .art-link');
      await action('art-motion','live2d');
      await ready();
      if (round === 1) {
        for (const group of ['alliance','horde','myths']) {
          await action('art-group',group);
          const teams = group === 'myths' ? [null] : await p.locator('.art-bonds button').evaluateAll(items => items.map(i=>i.dataset.value));
          for (const team of teams) {
            if (team) await action('art-bond',team);
            const ids = await p.locator('.art-medallion').evaluateAll(items => items.map(i=>i.dataset.value));
            for (const id of ids) {
              await action('art-hero',id);
              await ready();
              heroes.add(id);
            }
          }
        }
        assert.equal(heroes.size,36);
        for (const hero of [151,152,153,251,252,253]) assert(heroes.has(String(hero)));
      }
      await action('art-motion','static');
      await visible('.masterwork canvas',{state:'detached'});
      await action('art-motion','live2d');
      await ready();
      await click('.masterwork [data-action=showcase]');
      await visible('.show-field canvas');
      // A visible button is not actionable until the stage finishes streaming.
      await visible('.storm-test:enabled',{timeout:2500});
      await click('.storm-test:enabled');
      await visible('.webgpu-storm[data-active="1"]',{timeout:7000});
      await p.keyboard.press('Escape');
      await ready();
      await p.keyboard.press('Escape');
      await visible('#overlay .modal',{state:'detached'});
      await p.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({mode:'practice',ai:false}));
      await click('.storm-toggle');
      await visible('.storm-toggle[aria-pressed=true]');
      if (round%2) await click('.storm-toggle');
      await home();
      const r=await rest();
      rows.push(r);save();
      console.log(round, JSON.stringify(r));
      assert.equal(r.device,round*2);
      assert.equal(r.device,r.destroyed);
      assert.equal(r.bytes,0); assert.equal(r.buffers,r.freed);
      assert.equal(r.url,r.revoked);
      assert.equal(r.gl,r.loseCalls);
      assert.equal(r.gl,r.released);
      assert.equal(r.canvases,baseline.canvases);
      assert(r.voices-r.ended<=24);
      assert.deepEqual(errors,[]);
      await check();
    }
    const warm=rows[4], last=rows.at(-1);
    // Only resident, post-GC samples. Driver memory is not observable via JS.
    assert(last.usedSize < warm.usedSize + 3*1024**2);
    assert(last.backingStorageSize < warm.backingStorageSize + 2*1024**2);
    assert(last.nodes <= warm.nodes + 150);
    assert(last.jsEventListeners <= warm.jsEventListeners + 12);
    console.log('PASS 20 cycles', heroes.size, 'heroes',out);
  } finally { save(); await browser.close(); }
}
main().catch(error=>{console.error(error); process.exitCode=1;});

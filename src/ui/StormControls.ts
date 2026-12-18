/// <reference types="@webgpu/types" />
import type { OrthographicCamera } from 'three';
import type { CombatSim, Effect } from '../engine/CombatSim';
import { BANK, BRIDGE_X, type Point } from '../engine/geometry';
import type { Storm } from '../engine/WebGpuMythicStorm';

// Keep even the controls' stylesheet out of the touch/low-data path.
const css = `
.webgpu-storm {position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
canvas.webgpu-storm[hidden],.storm-tools output:empty {display:none!important}
.storm-tools {position:absolute;z-index:3;display:flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap}
.battle-hud .storm-tools {left:calc(100% + 12px);top:6px}
.show-crop .storm-tools {left:4px;right:4px;bottom:calc(4% + 47px);flex-wrap:wrap}
.storm-tools output,.storm-tools button:is(.storm-toggle,.storm-test) {
  font:600 12px/1.35 system-ui;color:#ffdf9a;letter-spacing:0;padding:7px 11px;border-radius:24px;
  border:1px solid #ae8d58;background:linear-gradient(#232638f5,#0b1020f5);box-shadow:inset 0 1px #fff2,0 2px 7px #06071780
}
.storm-tools button.storm-test {color:#fff2c9;border-color:#e2b15c;background:linear-gradient(#5c3721,#2a1714)}
.storm-tools button.storm-toggle[aria-pressed=true] {color:#a1f8ff;border-color:#60d6f9;background:linear-gradient(#164660,#101933)}
.storm-tools button:focus-visible,.storm-tools button:hover {outline:1px solid #fff6dc;outline-offset:2px}
.storm-tools output {position:absolute;bottom:calc(100% + 5px);pointer-events:none;font-size:11px;padding:4px 10px;color:#c1f3ff;border-color:#6cd9ff66}
.battle-hud .storm-tools output {bottom:auto;top:calc(100% + 6px);left:0;width:100%;white-space:pre-line;text-align:center;border-radius:10px}
/* Keep the right cut-in below the two-line meter, even in a vertically
   centered short battlefield. Leave the playfield and its hit targets alone. */
@media (min-width:790px) and (min-aspect-ratio:1/1) {
  .duel:has(.storm-toggle[aria-pressed=true]) .myth-cue.enemy {top: max(30dvh, 128px)}
}
@media(max-width:1100px){.storm-tools button:is(.storm-toggle,.storm-test){font-size:11px;padding:6px 8px}}
`;
export function controls(
  host:HTMLElement, gpu:GPU, surface:HTMLCanvasElement, camera:OrthographicCamera,
  sim:CombatSim, eligible:()=>boolean, stageReady:()=>boolean, prepareBatches:()=>void,
) {
  const stage=host.closest<HTMLElement>('.showcase-body');
  const hero=Number(stage?.dataset.hero);
  const tools=document.createElement('div');
  tools.className='storm-tools';
  tools.innerHTML='<button type="button" class="storm-toggle" aria-pressed="false">⚡ WebGPU 5万粒子</button>'
    +(stage?'<button type="button" class="storm-test">🔥 触发 5 万粒子奥义实测</button>':'')+'<output aria-live="off"></output>';
  const style=document.createElement('style');
  style.textContent=css;
  tools.append(style);
  const toggle=tools.querySelector('button')!;
  const test=tools.querySelector<HTMLButtonElement>('.storm-test');
  const label=tools.querySelector('output')!;
  const anchor=stage?.querySelector('.show-crop') ?? host.closest('.duel')?.querySelector('.battle-hud');
  let run:AbortController | undefined, storm:Storm | undefined, timer=0;
  const events=new AbortController();
  // The gallery streams sprite rows while its stage is already visible. Keep the
  // first burst out of texture upload frames. Paused or missing art cannot lock it.
  if (stage && test) {
    const artwork=stage.querySelector<HTMLImageElement>('.show-plate img');
    const caption=test.textContent;
    const deadline=performance.now()+1800;
    let stable=0, raf=0;
    test.disabled=true;
    test.textContent='场景准备中…';
    const check=(now:number)=>{
      stable=stageReady() && (!artwork || artwork.complete) ? stable+1 : 0;
      if (stable<2 && now<deadline) { raf=requestAnimationFrame(check); return; }
      test.textContent=caption;
      test.disabled=false;
    };
    raf=requestAnimationFrame(check);
    events.signal.addEventListener('abort',()=>cancelAnimationFrame(raf),{once:true});
  }
  function fps(value?:number) {
    const text=value==null?'':'⚡ WebGPU Compute'+(stage?' · ':'\n')+'50,000 粒子 · '+value+' FPS';
    if (text!==label.textContent) label.textContent=text;
  }
  function stop(failure=false) {
    run?.abort();
    run=storm=undefined;
    toggle.setAttribute('aria-pressed','false');
    tools.removeAttribute('aria-busy');
    clearTimeout(timer);
    fps();
    if (failure) {
      label.textContent='已回到 WebGL2';
      timer=window.setTimeout(()=>fps(),2400);
    }
  }
  function resize() {
    if (eligible()) {
      if (!tools.isConnected) anchor?.append(tools);
    } else {
      stop();
      tools.remove();
    }
  }
  resize();
  const options={signal:events.signal};
  window.addEventListener('resize',resize,options);
  matchMedia('(any-pointer: coarse)').addEventListener('change',resize,options);
  (navigator as Navigator & {connection?: EventTarget}).connection?.addEventListener?.('change',resize,options);
  window.addEventListener('pagehide',()=>stop(),options);

  async function enable() {
    if (storm) return true;
    if (run || !eligible()) return false;
    clearTimeout(timer);
    const session=run=new AbortController();
    const current=()=>session===run && eligible() && host.isConnected;
    const fail=()=>{ if (run===session) stop(true); };
    tools.setAttribute('aria-busy','true');
    label.textContent='正在准备粒子…';
    try {
      const adapter=await gpu.requestAdapter({powerPreference:'high-performance'});
      if (!adapter || adapter.info?.isFallbackAdapter || (adapter as GPUAdapter & {isFallbackAdapter?:boolean}).isFallbackAdapter)
        throw new Error('No hardware adapter');
      if (!current()) return false;
      prepareBatches();
      const {createStorm}=await import('../engine/WebGpuMythicStorm');
      if (!current()) return false;
      const value=await createStorm(gpu,adapter,surface,camera,sim,BANK,BRIDGE_X,session.signal,fail,fps);
      if (!current()) { value.dispose(); return false; }
      storm=value;
      tools.removeAttribute('aria-busy');
      toggle.setAttribute('aria-pressed','true');
      fps();
      return true;
    } catch (e) {
      if (!session.signal.aborted) console.warn('Storm disabled', e);
      fail();
      return false;
    } finally {
      if (session===run && !storm) stop();
    }
  }
  tools.onclick=e=>e.stopPropagation();
  toggle.onclick=()=>{ if(run) stop(); else void enable(); };
  if(test) test.onclick=async()=>{
    if (!await enable() || !storm) return;
    host.dispatchEvent(new Event('storm-replay'));
    const from=sim.units.find(a=>!a.side && a.hp>0 && a.unit?.id===hero && !a.summonName);
    const to=sim.units.find(a=>a.side && a.hp>0);
    storm.cast(hero,from??{x:-2.6,z:3.38},to??{x:.85,z:3.44});
  };
  return {
    cast(e:Effect) {
      if(storm && e.signature && [136,144,145,244,151,251].includes(e.signature))
        storm.cast(e.signature,e.from,e.to??e.from);
    },
    water(kind: 'heavy' | 'arrow', p: Point) {
      storm?.cast(kind === 'arrow' ? 2 : 1, p, p);
    },
    frame(dt:number) { storm?.frame(dt); },
    dispose() {
      events.abort();
      stop();
      tools.onclick = toggle.onclick = null;
      if (test) test.onclick = null;
      tools.remove();
    }
  };
}

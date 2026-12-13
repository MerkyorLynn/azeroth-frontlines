import * as T from 'three';
import type { PlayerStore } from '../state/PlayerStore';

export const myths = [136, 244, 144, 145];
const epithets: Record<number, string> = { 136: '银月游侠', 244: '魔法学徒', 144: '圣骑王子', 145: '上古猎魔' };
const legends: Record<number, string> = {
  136: '银月城游侠将军',
  244: '达拉然魔法学徒',
  144: '洛丹伦圣骑王子',
  145: '上古猎魔者',
};
export function art(id: number, origin: boolean, small = false) {
  if (small) return (origin ? './assets/epochs/' : './assets/ui/retina/') + id + '-card.webp';
  return (origin ? './assets/epochs/' : './assets/ui/portraits/') + id + '.webp';
}
export const skinLabel = (id: number, origin: boolean) => (origin ? legends[id] : '现世');
export function skinButton(id: number, origin: boolean) {
  return (
    '<button class="epoch-switch" type="button" data-action="epoch" data-value="' +
    id +
    '" aria-pressed="' +
    origin +
    '" aria-label="切换' +
    legends[id] +
    '皮肤">✦ ' +
    (origin ? epithets[id] + ' ⇄ 现世' : '起源 · ' + epithets[id]) +
    '</button>'
  );
}
// Normalized anchors in each illustration. Eye pairs and the light source are independent.
const rig: Record<number, number[]> = {
  136: [0.55, 0.196, 0.645, 0.201, 0.72, 0.63, 0xae69fa],
  244: [0.396, 0.18, 0.488, 0.16, 0.957, 0.274, 0x74dcff],
  144: [0.479, 0.204, 0.564, 0.195, 0.39, 0.69, 0x63deff],
  145: [0, 0, 0, 0, 0.49, 0.225, 0x8cf959],
  1136: [0.55, 0.193, 0.647, 0.194, 0.918, 0.542, 0x9de987],
  1244: [0.384, 0.18, 0.482, 0.161, 0.925, 0.208, 0xd288ff],
  1144: [0.527, 0.151, 0, 0, 0.633, 0.884, 0xffd783],
  1145: [0, 0, 0, 0, 0.493, 0.225, 0x7eff29],
};
const vert = `
uniform vec2 pointer;
uniform vec2 crop;
uniform float clock;
varying vec2 p;
varying vec2 panel;
void main(){
 panel=vec2(uv.x,1.-uv.y); p=(panel-vec2(.5,.23))*crop+vec2(.5,.23);
 vec3 q=position;
 float torso=smoothstep(.27,.48,p.y)*(1.-smoothstep(.64,.92,p.y));
 float hair=smoothstep(.115,.35,abs(p.x-.5))*smoothstep(.09,.37,p.y);
 float cloth=smoothstep(.45,.92,p.y);
 float pulse=sin(clock*1.72);
 float weight=1.-smoothstep(.13,.55,length((p-vec2(.5,.42))*vec2(1.,.65)));
 q.z+=weight*.026+torso*.004*pulse;
 q.xy+=vec2(.014,.009)*pointer*(.15+.85*weight);
 q.y+=pulse*(.0017+torso*.0042);
 q.x+=(p.x-.5)*pulse*torso*.009;
 q.x+=hair*.006*sin(3.21*clock+12.*p.y)+cloth*.004*sin(clock*2.+p.x*9.);
 q.y+=hair*.002*sin(2.3*clock+17.*p.x)+cloth*.004*sin(clock*2.1+p.x*10.);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);
}`;
const frag = `
uniform sampler2D paper;
uniform vec4 eyes;
uniform vec3 tint;
uniform vec2 magic;
uniform float clock, feather, eyelid;
varying vec2 p;
varying vec2 panel;
vec3 sampleAt(vec2 q){return texture2D(paper,vec2(q.x,1.-q.y)).rgb;}
vec3 blink(vec3 rgb,vec2 c){
 if(c.x<.01)return rgb;
 vec2 d=(p-c)*vec2(43.,138.);
 float area=1.-smoothstep(.77,1.1,length(d));
 float lid=eyelid*area;
 vec3 skin=sampleAt(vec2(p.x,c.y-.009));
 float line=(1.-smoothstep(.08,.27,abs(d.y-.12+.14*d.x*d.x)));
 vec3 closed=mix(skin,skin*.28,line);
 return mix(rgb,closed,lid)+.042*tint*(1.-eyelid)*area*pow(max(0.,1.-length(d)),3.);
}
void main(){
 vec3 rgb=sampleAt(p);
 rgb=blink(blink(rgb,eyes.xy),eyes.zw);
 vec2 v=(p-magic)*vec2(1.,1.4);
 float flash=.57+.43*sin(clock*2.3);
 rgb+=tint*flash*(.32*exp(-length(v)*14.)+.4*exp(-length(v*vec2(5.,1.))*54.));
 float rim=smoothstep(.0,.235,min(panel.x,1.-panel.x));
 float hem=feather>1.5 ? 1.-smoothstep(.28,.69,panel.y) : 1.-smoothstep(.6,1.,panel.y);
 float alpha=mix(1.,rim*smoothstep(.0,.115,panel.y)*hem,min(1.,feather));
 gl_FragColor=vec4(rgb,alpha);
 #include <colorspace_fragment>
}`;
const still = typeof window === 'undefined' ? null : matchMedia('(prefers-reduced-motion:reduce)');
let end: (() => void) | undefined;
let active: HTMLElement | null = null;
export function stopArt() {
  end?.();
  end = undefined;
  active = null;
}
export function epochStyle(s: PlayerStore) {
  document.documentElement.classList.toggle('prince-era', s.data.origins.includes(144));
  for (const id of myths) {
    const on = s.data.origins.includes(id);
    document.documentElement.style.setProperty(
      '--skin-' + id,
      'url("' + new URL(art(id, on, true), document.baseURI).href + '")',
    );
  }
}
export function mountArt(container: HTMLElement, s: PlayerStore) {
  const host = container.querySelector<HTMLElement>('[data-epoch-stage]');
  if (host === active) return;
  stopArt();
  if (!host || still?.matches) return;
  let renderer: T.WebGLRenderer;
  try {
    renderer = new T.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'low-power' });
  } catch {
    return;
  }
  active = host;
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.01, 10);
  camera.position.z = 2;
  const ids = host.dataset.epochStage!.split(',').map(Number);
  const layers = ids.map((id, i) => {
    const origin = s.data.origins.includes(id),
      a = rig[id + (origin ? 1000 : 0)];
    const tex = new T.Texture();
    tex.colorSpace = T.SRGBColorSpace;
    const material = new T.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      uniforms: {
        paper: { value: tex },
        clock: { value: 0 },
        eyes: { value: new T.Vector4(...a.slice(0, 4)) },
        magic: { value: new T.Vector2(a[4], a[5]) },
        tint: { value: new T.Color(a[6]) },
        pointer: { value: new T.Vector2() },
        crop: { value: new T.Vector2(1, 1) },
        feather: { value: ids.length > 1 ? 1 : 0 },
        eyelid: { value: 0 },
      },
    });
    const mesh = new T.Mesh(new T.PlaneGeometry(1, 1, 42, 58), material);
    mesh.visible = false;
    mesh.renderOrder = i;
    scene.add(mesh);
    return { id, origin, tex, material, mesh, aspect: 2 / 3 };
  });
  const canvas = renderer.domElement;
  canvas.className = 'epoch-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);
  const abort = new AbortController();
  const target = new T.Vector2(),
    scroll = new T.Vector2();
  const point = (e: PointerEvent) => {
    target.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  };
  window.addEventListener('pointermove', point, { passive: true, signal: abort.signal });
  const resize = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(1.65, devicePixelRatio, 1600 / Math.max(w, h)));
    renderer.setSize(w, h, false);
    for (const [i, l] of layers.entries()) {
      if (ids.length === 1) {
        const height = Math.max(1, w / h / l.aspect);
        l.mesh.scale.set((height * l.aspect * h) / w, height, 1);
        l.mesh.position.y = (1 - height) * 0.27;
      } else {
        const outer = i < 2,
          wide = w / h > 1.05;
        const height = outer ? (wide ? 0.82 : 0.45) : wide ? 1.12 : 0.73;
        // In portrait, stagger the second rank below the commanders instead of clipping it.
        l.mesh.renderOrder = outer && !wide ? i + 4 : i;
        l.material.uniforms.feather.value = outer && !wide ? 2 : 1;
        const width = outer ? (wide ? 0.275 : 0.56) : wide ? 0.36 : 0.66;
        l.mesh.scale.set(l.id === 144 && l.origin ? -width : width, height, 1);
        const ratio = (width * w) / (height * h * l.aspect);
        l.material.uniforms.crop.value.set(Math.min(1, ratio), Math.min(1, 1 / ratio));
        l.mesh.position.set(
          (i % 2 ? 1 : -1) * (outer ? (wide ? 0.441 : 0.301) : wide ? 0.218 : 0.241),
          (outer ? (wide ? 0.327 : 0.092) : wide ? 0.376 : 0.333) - height * 0.5,
          0,
        );
      }
    }
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();
  const positions = new Float32Array(84 * 3);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = Math.random() - 0.5;
    positions[i + 1] = Math.random() - 0.5;
    positions[i + 2] = Math.random() * 0.1 + 0.16;
  }
  const dust = new T.Points(
    new T.BufferGeometry(),
    new T.ShaderMaterial({
      uniforms: { clock: { value: 0 }, hue: { value: new T.Color(rig[ids[0] + (layers[0].origin ? 1000 : 0)][6]) } },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `uniform float clock;varying float opacity;void main(){
     vec3 pos=position;float seed=pos.z*500.;
     pos.x+=sin(clock*.45+seed)*.045;pos.y=fract(pos.y+clock*(.012+pos.z*.07))-.5;
     opacity=.34+.32*sin(seed+clock*1.65);
     gl_PointSize=1.5+5.*fract(seed);gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
   }`,
      fragmentShader: `uniform vec3 hue;varying float opacity;void main(){
     vec2 d=gl_PointCoord-.5;float a=1.-smoothstep(0.,.5,length(d));
     gl_FragColor=vec4(mix(hue,vec3(1.,.86,.52),gl_PointCoord.y),a*a*opacity);
   }`,
    }),
  );
  dust.geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
  dust.renderOrder = 6;
  scene.add(dust);
  let raf = 0;
  const frame = (ms: number) => {
    if (!host.isConnected || abort.signal.aborted) return;
    const t = ms * 0.001;
    scroll.lerp(target, 0.065);
    layers.forEach(({ material }, i) => {
      const u = material.uniforms;
      u.clock.value = t + i * 0.7;
      u.pointer.value.copy(scroll);
      const pulse = (t + i * 1.55) % (4.6 + i * 0.33);
      u.eyelid.value = Math.max(0, 1 - Math.abs(pulse - 0.11) / 0.11);
    });
    dust.material.uniforms.clock.value = t;
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  const resume = () => {
    cancelAnimationFrame(raf);
    if (!document.hidden && layers.some((l) => l.mesh.visible)) raf = requestAnimationFrame(frame);
  };
  document.addEventListener('visibilitychange', resume, { signal: abort.signal });
  const off = () => {
    host.classList.remove('painted-ready');
    abort.abort();
    ro.disconnect();
    cancelAnimationFrame(raf);
    canvas.remove();
    for (const l of layers) {
      l.mesh.geometry.dispose();
      l.material.dispose();
      l.tex.dispose();
      l.tex.image?.close?.();
    }
    dust.material.dispose();
    dust.geometry.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };
  end = off;
  for (const l of layers)
    void (async () => {
      try {
        const res = await fetch(art(l.id, l.origin), { signal: abort.signal });
        if (!res.ok) throw Error('portrait');
        const img = await createImageBitmap(await res.blob(), {
          imageOrientation: 'flipY',
          resizeWidth: ids.length > 1 ? 640 : 900,
          resizeQuality: 'high',
        });
        if (abort.signal.aborted) {
          img.close();
          return;
        }
        l.aspect = img.width / img.height;
        l.tex.image = img;
        l.tex.flipY = false;
        l.tex.needsUpdate = true;
        l.mesh.visible = true;
        if (layers.every((o) => o.mesh.visible)) host.classList.add('painted-ready');
        resize();
        resume();
      } catch {
        /* The static painting remains visible on low memory devices. */
      }
    })();
}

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
// Normalized in the original painting, independent of the viewport crop.
// Eyes, primary light source, tint. A zero eye disables the eyelid, not the light.
const rig: Record<number, number[]> = {
  136: [0.554, 0.193, 0.65, 0.195, 0.79, 0.625, 0xb769fa],
  244: [0.382, 0.181, 0.482, 0.159, 0.956, 0.169, 0x74dcff],
  144: [0.513, 0.199, 0.597, 0.211, 0.656, 0.724, 0x63deff],
  145: [0, 0, 0, 0, 0.492, 0.226, 0x8cf959],
  1136: [0.552, 0.193, 0.65, 0.194, 0.921, 0.544, 0x9de987],
  1244: [0.382, 0.181, 0.482, 0.159, 0.925, 0.208, 0xd288ff],
  1144: [0.526, 0.151, 0, 0, 0.581, 0.86, 0xffd783],
  1145: [0, 0, 0, 0, 0.49, 0.228, 0x7eff29],
};
const vert = `
uniform vec2 pointer, crop;
uniform float clock;
varying vec2 p, panel;
void main(){
 panel=vec2(uv.x,1.-uv.y);
 p=(panel-vec2(.5,.23))*crop+vec2(.5,.23);
 // One plane, one projective transform. All lines stay straight at every pose.
 float breath=.5-.5*cos(clock*1.37);
 vec2 tilt=pointer*vec2(.034,.026);
 vec3 q=position;
 q.xy*=1.+.012*breath;
 q.xz=mat2(cos(tilt.x),-sin(tilt.x),sin(tilt.x),cos(tilt.x))*q.xz;
 q.yz=mat2(cos(tilt.y),-sin(tilt.y),sin(tilt.y),cos(tilt.y))*q.yz;
 float depth=1.-q.z*.42;
 // Constant overscan covers the edges, including at full pointer deflection.
 q.xy=q.xy*1.032+pointer*vec2(.006,.004)+vec2(0.,.0025*(breath-.5));
 vec4 clip=projectionMatrix*modelViewMatrix*vec4(q,1.);
 vec4 pivot=projectionMatrix*modelViewMatrix*vec4(0.,0.,0.,1.);
 clip.xy+=pivot.xy*(depth-1.);
 clip.w=depth;
 gl_Position=clip;
}`;
const frag = `
uniform sampler2D paper;
uniform vec4 eyes;
uniform vec3 tint;
uniform vec2 magic, pointer;
uniform float clock, feather, eyelid, living;
varying vec2 p, panel;
vec3 eyeLight(vec3 rgb,vec2 c){
 if(c.x<.01)return rgb;
 vec2 d=(p-c)*vec2(43.,138.);
 if(dot(d,d)>1.44)return rgb;
 float area=1.-smoothstep(.67,1.12,length(d));
 float lid=eyelid*living;
 // Lay a curved lash and eyelid over the eye only. Never displace UVs.
 float lash=1.-smoothstep(.04,.31,abs(d.y-.18+.22*d.x*d.x));
 vec3 closed=mix(rgb*.42+vec3(.13,.061,.045),vec3(.023,.01,.012),lash);
 vec2 glint=d-vec2(-.10,-.12);
 float speck=exp(-dot(glint,glint)*23.);
 float shine=(.78+.22*sin(clock*1.8))*(1.-lid)*area;
 return mix(rgb,closed,lid*area)+shine*(tint*.081+vec3(.37)*speck);
}
void main(){
 vec3 rgb=texture2D(paper,vec2(p.x,1.-p.y)).rgb;
 float luma=dot(rgb,vec3(.2126,.7152,.0722));
 float bright=smoothstep(.075,.64,luma);
 vec2 v=(p-magic)*vec2(1.,1.45);
 float pulse=.56+.44*sin(clock*1.92);
 float core=exp(-dot(v,v)*108.);
 float ray=exp(-dot(v*vec2(12.,65.),v*vec2(12.,65.)));
 float face=1.-smoothstep(.08,.195,length((p-vec2(.513,.195))*vec2(.9,1.45)));
 float axis=p.x+.42*p.y-.088*pointer.x+.037*pointer.y;
 float band=axis+1.-3.45*fract(clock*.139);
 float sheen=exp(-band*band*43.)*(1.-face)*bright;
 vec3 light=tint*pulse*(core*(.046+.19*bright)+ray*.26);
 light+=mix(tint,vec3(1.,.86,.65),.65)*sheen*.28;
 rgb+=light*(1.-rgb);
 rgb=eyeLight(eyeLight(rgb,eyes.xy),eyes.zw);
 float rim=smoothstep(.0,.235,min(panel.x,1.-panel.x));
 float hem=feather>1.5 ? 1.-smoothstep(.28,.69,panel.y) : 1.-smoothstep(.6,1.,panel.y);
 float alpha=mix(1.,rim*smoothstep(.0,.115,panel.y)*hem,min(1.,feather));
 gl_FragColor=vec4(rgb,alpha);
 #include <colorspace_fragment>
}`;

// A quicker close and slower open, with one soft double blink per long cycle.
function blinkAt(t: number) {
  const peak = (x: number) => {
    const a = Math.max(0, 1 - Math.abs(x) / (x < 0 ? 0.078 : 0.138));
    return a * a * (3 - 2 * a);
  };
  const u = t % 15.4;
  return Math.max(peak(u - 2.25), peak(u - 7.43), 0.86 * peak(u - 7.77), peak(u - 11.97));
}
const still = typeof window === 'undefined' ? null : matchMedia('(prefers-reduced-motion:reduce)');
let end: (() => void) | undefined;
let active: HTMLElement | null = null;
export function stopArt() {
  end?.();
  end = undefined;
  active = null;
}
export function epochStyle(s: PlayerStore) {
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
        living: { value: id === 145 || (id === 144 && !origin) ? 0 : 1 },
      },
    });
    const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), material);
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
    renderer.setPixelRatio(Math.min(1.65, devicePixelRatio, 1920 / Math.max(w, h)));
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
  // Fine motes and defocused foreground sparks share one point buffer and draw.
  const positions = new Float32Array(112 * 3);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = Math.random() - 0.5;
    positions[i + 1] = Math.random() - 0.5;
    positions[i + 2] = i < 84 * 3 ? 0.1 + Math.random() * 0.12 : 0.3 + Math.random() * 0.12;
  }
  const dust = new T.Points(
    new T.BufferGeometry(),
    new T.ShaderMaterial({
      uniforms: {
        clock: { value: 0 },
        pointer: { value: scroll },
        density: { value: renderer.getPixelRatio() },
        hue: { value: layers[0].material.uniforms.tint.value },
      },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
        uniform float clock, density;
        uniform vec2 pointer;
        varying float opacity, nearLayer, seed;
        void main(){
          vec3 pos=position;
          seed=fract(pos.z*523.);
          nearLayer=step(.28,pos.z);
          float phase=seed*6.283+clock*(.34+.22*seed);
          pos.x+=sin(phase)*(.019+nearLayer*.036)+pointer.x*.09*pos.z;
          pos.y=fract(pos.y+clock*(.009+pos.z*.079)+pointer.y*.08*pos.z)-.5;
          float edge=1.-smoothstep(.40,.5,max(abs(pos.x),abs(pos.y)));
          float quiet=smoothstep(.085,.25,length((pos.xy-vec2(0.,.29))*vec2(.86,1.)));
          opacity=(.57+.37*sin(phase*3.1))*edge*(.2+.8*quiet);
          gl_PointSize=density*mix(2.2+4.2*seed,14.+24.*seed,nearLayer);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
        }`,
      fragmentShader: `
        uniform vec3 hue;
        varying float opacity, nearLayer, seed;
        void main(){
          vec2 d=gl_PointCoord-.5;
          float r=length(d);
          float disc=1.-smoothstep(.21,.5,r);
          float fine=exp(-r*r*23.)+.16*exp(-abs(d.x*d.y)*180.)*disc;
          float bokeh=(.085+.055*smoothstep(.24,.36,r))*disc;
          gl_FragColor=vec4(mix(hue,vec3(1.,.81,.43),seed*.58),mix(fine,bokeh,nearLayer)*opacity);
          #include <colorspace_fragment>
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
      u.eyelid.value = blinkAt(t + i * 1.55);
    });
    dust.material.uniforms.density.value = renderer.getPixelRatio();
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
          resizeWidth: ids.length > 1 ? 768 : 1024,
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

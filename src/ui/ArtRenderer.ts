import * as T from 'three';
import { painting, rigFor, type ArtStage, type Form, type Rig } from './Epoch';

// Work in image widths on both axes, before gallery fitting or pointer tilt.
function eyeFrame(a: Rig, aspectY: number) {
  const [lx, ly, rx, ry, , , , scale = 1, ratioR = 1, details] = a;
  const ratioL = details?.leftWidth ?? 1;
  const angle = rx ? Math.atan2((ry - ly) * aspectY, rx - lx) : (details?.roll ?? 0) * Math.PI / 180;
  const tilt = Math.max(-Math.PI / 6, Math.min(Math.PI / 6, angle));
  return {
    tilt, ratioR, ratioL,
    width: 24 / scale / 1024,
    height: (details?.height ?? 11 / scale) / 1024,
    skinX: details?.skinX ?? [0, 0],
  };
}

// A single rigid plane. Overscan keeps the edges covered at full pointer tilt.
const vert = `uniform vec2 pointer;
uniform float clock;
varying vec2 p;
void main(){
p=vec2(uv.x,1.-uv.y);
float breath=.5-.5*cos(clock*1.37);
vec2 tilt=pointer*vec2(.034,.026);
vec3 q=position;
q.xy*=1.+.012*breath;
q.xz=mat2(cos(tilt.x),-sin(tilt.x),sin(tilt.x),cos(tilt.x))*q.xz;
q.yz=mat2(cos(tilt.y),-sin(tilt.y),sin(tilt.y),cos(tilt.y))*q.yz;
float depth=1.-q.z*.42;
q.xy=q.xy*1.032+pointer*vec2(.006,.004)+vec2(0.,.0025*(breath-.5));
vec4 clip=projectionMatrix*modelViewMatrix*vec4(q,1.);
vec4 pivot=projectionMatrix*modelViewMatrix*vec4(0.,0.,0.,1.);
clip.xy+=pivot.xy*(depth-1.);
clip.w=depth;
gl_Position=clip;
}`;
// The lash and eyelid overlay never displace the original UVs.
const frag = `uniform sampler2D paper;
uniform vec4 eyes;
uniform vec3 tint;
uniform vec2 magic, pointer, eyeBasis, eyeRadius, eyeRatio, skinX;
uniform float clock, eyelid, aspectY;
varying vec2 p;
vec3 eyeLight(vec3 rgb,vec2 c,float ratio,float offsetX){
if(c.x<.01)return rgb;
vec2 down=vec2(-eyeBasis.y,eyeBasis.x);
vec2 delta=(p-c)*vec2(1.,aspectY);
vec2 radius=eyeRadius*vec2(ratio,mix(.78,1.,ratio));
vec2 d=vec2(dot(delta,eyeBasis),dot(delta,down))/radius;
float arch=d.x*d.x;
float r2=dot(d,d)+.52*arch*d.y*d.y;
if(r2>=1.12)return rgb;
float area=1.-smoothstep(.58,1.12,r2);
float lid=eyelid;
// Modulate only the painted highlights. No new white point or iris tint.
vec3 openEye=rgb*(1.+(.016+.012*sin(clock*1.8))*area*(1.-lid));
if(lid<=0.)return openEye;

// The upper arch flattens and then settles against the curved lower rim.
float drop=mix(-1.05+.55*arch,.76-.52*arch,lid)+.72*arch*lid*(1.-lid);
float edge=d.y-drop;
float curtain=1.-smoothstep(-.06,.17,edge);
float lash=1.-smoothstep(.03,.235-.055*arch,abs(edge));
if(edge>=.235)return openEye;

// Only the covered aperture reads the two skin strips. Explicit LOD keeps
// sampling independent of derivatives at the divergent edge of the lid.
vec2 toUV=vec2(1.,-1./aspectY);
vec2 base=vec2(c.x,1.-c.y)+toUV*eyeBasis*radius.x*(offsetX+.42*d.x);
vec2 stepV=toUV*down*eyeRadius.y;
vec3 upper=textureLod(paper,base-stepV*(1.72-.18*d.y),1.).rgb;
vec3 cheek=textureLod(paper,base+stepV*(1.55+.16*d.y),1.).rgb;
float fold=1.-smoothstep(.0,.32,abs(d.y+.58-.34*arch));
float shade=.95-.34*fold-.30*arch-.20*smoothstep(.16,.78,d.y);
vec3 skin=mix(upper,cheek,.50+.17*d.y)*shade;
vec3 closed=skin*(1.-.93*lash);
return mix(openEye,closed,area*max(curtain,lash));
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
rgb=eyeLight(rgb,eyes.xy,eyeRatio.x,skinX.x);
rgb=eyeLight(rgb,eyes.zw,eyeRatio.y,skinX.y);
gl_FragColor=vec4(rgb,1.);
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

export function createStage(host: HTMLElement, fallback: () => void): ArtStage {
  const gallery = host.classList.contains('masterwork');
  const viewport = host.querySelector<HTMLElement>('.art-window') ?? host;
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'low-power' });
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.01, 10);
  camera.position.z = 2;
  const uniforms = {
    paper: { value: null as T.Texture | null },
    clock: { value: 0 },
    eyes: { value: new T.Vector4() },
    magic: { value: new T.Vector2() },
    tint: { value: new T.Color() },
    pointer: { value: new T.Vector2() },
    aspectY: { value: 1 },
    eyeBasis: { value: new T.Vector2() },
    eyeRadius: { value: new T.Vector2() },
    eyeRatio: { value: new T.Vector2() },
    skinX: { value: new T.Vector2() },
    eyelid: { value: 0 },
  };
  const layer = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, depthWrite: false }),
  );
  scene.add(layer);
  const canvas = renderer.domElement;
  canvas.className = 'epoch-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  viewport.append(canvas);
  const abort = new AbortController();
  let pending: AbortController | undefined;
  let aspect = 2 / 3;
  const target = new T.Vector2(),
    scroll = new T.Vector2();
  window.addEventListener(
    'pointermove',
    (e) => {
      target.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    },
    { passive: true, signal: abort.signal },
  );
  const resize = () => {
    const w = viewport.clientWidth,
      h = viewport.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(2, devicePixelRatio, 2048 / Math.max(w, h));
    const scale = gallery ? Math.min(1, w / h / aspect) : Math.max(1, w / h / aspect);
    layer.scale.set((scale * aspect * h) / w, scale, 1);
    layer.position.y = gallery ? 0 : (1 - scale) * 0.27;
    if (gallery) layer.scale.multiplyScalar(0.958);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio))
      renderer.setSize(w, h, false);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(viewport);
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
        hue: { value: uniforms.tint.value },
      },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `uniform float clock, density;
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
      fragmentShader: `uniform vec3 hue;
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
  function frame(ms: number) {
    if (!host.isConnected || abort.signal.aborted || !uniforms.paper.value) return;
    // Pin camera and light phase together for paired gallery QA captures.
    const override = gallery && (window as Window & { __AZEROTH_ART_BLINK__?: number }).__AZEROTH_ART_BLINK__;
    const inspect = typeof override === 'number' && override >= 0 && override <= 1;
    const t = inspect ? 0 : ms * 0.001;
    if (inspect) scroll.set(0, 0);
    else scroll.lerp(target, 0.065);
    uniforms.clock.value = dust.material.uniforms.clock.value = t;
    uniforms.pointer.value.copy(scroll);
    uniforms.eyelid.value = inspect ? override : blinkAt(t);
    dust.material.uniforms.density.value = renderer.getPixelRatio();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  const resume = () => {
    cancelAnimationFrame(raf);
    if (!document.hidden && uniforms.paper.value) raf = requestAnimationFrame(frame);
  };
  document.addEventListener('visibilitychange', resume, { signal: abort.signal });
  canvas.addEventListener('webglcontextlost', fallback, { signal: abort.signal });
  function release(tex: T.Texture | null) {
    tex?.dispose();
    tex?.image?.close?.();
  }
  async function load(id: number, form: Form, image?: HTMLImageElement) {
    pending?.abort();
    pending = new AbortController();
    const { signal } = pending;
    let bitmap: ImageBitmap | undefined;
    try {
      // Use the same image resource as the static CSS fallback, even on a cold cache.
      const pixels = image ?? new Image();
      if (!image) {
        const cancel = () => pixels.removeAttribute('src');
        signal.addEventListener('abort', cancel, { once: true });
        pixels.src = painting(id, form);
        try {
          await pixels.decode();
        } finally {
          signal.removeEventListener('abort', cancel);
        }
        if (signal.aborted) return;
      }
      bitmap = await createImageBitmap(pixels, { imageOrientation: 'flipY' });
      if (signal.aborted) return;
      const a = rigFor(id, form);
      const aspectY = bitmap.height / bitmap.width;
      const eye = eyeFrame(a, aspectY);
      if (id === 144 && form !== 'origin' && form !== 'winter') uniforms.eyes.value.set(0, 0, 0, 0);
      else uniforms.eyes.value.set(a[0], a[1], a[2], a[3]);
      uniforms.aspectY.value = aspectY;
      uniforms.eyeBasis.value.set(Math.cos(eye.tilt), Math.sin(eye.tilt));
      uniforms.eyeRadius.value.set(eye.width, eye.height);
      uniforms.eyeRatio.value.set(eye.ratioL, eye.ratioR);
      uniforms.skinX.value.set(eye.skinX[0], eye.skinX[1]);
      uniforms.magic.value.set(a[4], a[5]);
      uniforms.tint.value.setHex(a[6]);
      aspect = bitmap.width / bitmap.height;
      const tex = new T.Texture(bitmap);
      tex.colorSpace = T.SRGBColorSpace;
      tex.flipY = false;
      tex.needsUpdate = true;
      const old = uniforms.paper.value;
      uniforms.paper.value = tex;
      bitmap = undefined;
      resize();
      cancelAnimationFrame(raf);
      frame(performance.now());
      release(old);
      canvas.dataset.source = painting(id, form);
      host.classList.add('painted-ready');
    } catch {
      if (!signal.aborted) fallback();
    } finally {
      bitmap?.close();
    }
  }
  function dispose() {
    abort.abort();
    pending?.abort();
    cancelAnimationFrame(raf);
    ro.disconnect();
    host.classList.remove('painted-ready');
    canvas.remove();
    release(uniforms.paper.value);
    uniforms.paper.value = null;
    layer.geometry.dispose();
    layer.material.dispose();
    dust.material.dispose();
    dust.geometry.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return { load, dispose };
}

/// <reference types="@webgpu/types" />
import type { OrthographicCamera } from 'three';
import type { Actor, CombatSim } from './CombatSim';
import type { Point } from './geometry';

// The WebGL surface is the authoritative camera. Only this 656-byte block crosses
// the CPU/GPU boundary. Both pipelines use the same 32-byte particle records.
const shader = (BANK:number, BRIDGE_X:number) => /* wgsl */ `
struct Scene {
  pv: mat4x4f, right: vec4f, up: vec4f,
  path: vec4f, frame: vec4f, burst: vec4f,
  cylinders: array<vec4f,32>,
}
struct Grain { p: vec3f, axes: u32, v: vec3f, style: u32 }
@group(0) @binding(0) var<uniform> s: Scene;
@group(0) @binding(1) var<storage,read_write> state: array<Grain>;
@group(0) @binding(2) var<storage,read> sprites: array<Grain>;

fn rand(k:u32)->f32 {
  var a = (k ^ (k>>16u))*0x7feb352du;
  a = (a ^ (a>>15u))*0x846ca68bu;
  return f32(a ^ (a>>16u)) * 2.3283064e-10;
}
fn ring(a:f32)->vec2f { return vec2f(cos(a),sin(a)); }
fn xyz(q:vec2f,y:f32)->vec3f { return vec3f(q.x,y,q.y); }
// Curl of a periodic vector potential. No texture samples or CPU noise field.
fn curl(p:vec3f)->vec3f {
  return sin(p.yzx*2.1) - cos(p.zxy*2.1);
}
@compute @workgroup_size(256)
fn solve(@builtin(global_invocation_id) gid:vec3u) {
  let i = gid.x;
  if(i>=50000u){return;}
  let id = u32(s.frame.z);
  let dt = s.frame.y;
  let t = s.frame.x;
  let src = s.path.xy;
  let dst = s.path.zw;
  let span = dst-src;
  let axis = select(vec2f(0.,-1.), span / max(length(span),0.001),length(span)>0.01);
  let side = vec2f(-axis.y,axis.x);
  let key = i + u32(s.burst.x)*50001u;
  let u = rand(key);
  let a = rand(key+78341u);
  let b = rand(key+145307u);
  let phase = select(-1.,1.,(i&1u)!=0u);
  var g = state[i];
  var p = g.p.xyz;
  var v = g.v.xyz;
  if(s.burst.y>0.) {
    let radial = ring(a*6.283185);
    let tangent = vec2f(-radial.y,radial.x);
    if(id==244u){
      let angle = u*14. + phase*1.57 + b*1.35;
      let r = ring(angle);
      p = xyz(dst + r*(0.24 + 3.1*u + .85*a), .45 + 5.4*u + .7*b);
      v = xyz(vec2f(-r.y,r.x)*5.3 - r*1.35,-1.1-3.*a);
    }else if(id==136u){
      let roll = ring(13.*u+b*1.1)*phase*(.08+.38*a);
      p = xyz(src + span*u*.82 + side*roll.x,1.26+roll.y);
      v = xyz(axis*(5.5+6.*a)+side*(b-.5),b-.4);
    }else if(id==144u){
      p = xyz(dst + radial*(.18+.65*b),.08+.38*u);
      v = xyz(radial*(2.+6.7*sqrt(u)) + tangent*(b-.5),.4+2.8*b);
    }else{
      let angle = (u-.5)*3.75;
      let blade = ring(angle)*(1.85+.44*a);
      let start = mix(src,dst,.54);
      p = xyz(start + side*phase*(blade.x-.84)+axis*blade.y,.55+.86*b);
      v = xyz(side*phase*(.8+2.*a-3.1*blade.y)+axis*(blade.x*3.1-1.4),1.+4.*b);
    }
  }
  let d = p.xz-dst;
  if(id==244u){
    let wind = vec2f(-d.y,d.x)*3.2 -d*(3.2+u*1.5);
    v += xyz(wind-v.xz*1.15,-7.5)*dt;
  }else if(id==136u){
    let w = ring(t*5.8+u*11.+b*.8)*phase;
    let along = (u-.5)*5.8 + (b-.5)*1.1;
    let center = xyz(dst+side*w.x*(.6+a*1.05)+axis*along,1.55+w.y*(.75+.55*b));
    let flow = curl(p+vec3f(.5*t,-t,.6*t));
    v += ((center-p)*17.+flow*6.2-v*3.55)*dt;
  }else if(id==144u){
    v += xyz(-v.xz*.34,-8.5)*dt;
  }else{
    v += xyz(vec2f(-d.y,d.x)*phase*1.4-v.xz*1.35,-10.)*dt;
  }
  let old = p;
  p += v*dt;
  var impact = select(unpack4x8unorm(g.style).y,0.,s.burst.y>0.)*max(0.,1.-dt*4.6);
  let river = abs(p.z) <= ${BANK};
  let offset = abs(p.x)-${BRIDGE_X};

  if(river && p.y < .48 && abs(abs(offset)-1.2)<.46){
    let rail = sign(p.x)*(${BRIDGE_X}+sign(offset)*1.2);
    let face = select(-1.,1.,old.x>rail);
    if((p.x-rail)*face < .045 && v.x*face < 0.){
      p.x=rail+.045*face;
      v.x *= -.69;
      v.y=max(v.y,1.+a);
      impact=1.;
    }
  }
  let floorY = select(.06,select(0.,.18,abs(abs(p.x)-${BRIDGE_X})<=1.2),river);
  if(p.y<=floorY && v.y<0.){
    p.y=floorY;
    let bounce = select(select(.36,.58,id==145u),.24,river&&floorY==0.&&id!=145u);
    v=xyz(v.xz*select(.99,.91,id==244u),-v.y*bounce);
    impact=max(impact,min(1.,v.y*.45));
  }
  for(var n=0u; n<u32(s.frame.w); n++){
    let c = s.cylinders[n];
    let r = c.z;
    let rel = p.xz - c.xy;
    if(p.y>c.w || dot(rel,rel)>r*r){continue;}
    if(old.y>=c.w && v.y<0.){
      p.y=c.w;
      v.y *= -.58;
    }else{
      let len = length(rel);
      let normal = select(axis,rel/max(.0001,len),len>.0001);
      let into = min(dot(v.xz,normal),0.);
      let along = vec2f(-normal.y,normal.x);
      let slip = select(0.,phase*(-into)*.62,id==136u);
      let elasticity = select(.6,.14,id==136u);
      p = xyz(c.xy+normal*(r+.003),p.y);
      v = xyz(v.xz-normal*(1.+elasticity)*into+along*slip,
              max(v.y,select(.24,1.6+b*3.,id==144u)-.14*into));
    }
    impact=1.;
  }
  // Two camera-plane axes calculated once per grain, not once per corner.
  // Preserve position and velocity at full precision across frames.
  let view = vec2f(dot(v,s.right.xyz),dot(v,s.up.xyz));
  let speed = length(view);
  let axis2 = select(vec2f(0.,1.),view/max(.001,speed),speed>.001);
  let size = (.008+.027*b*b+.010*impact)*select(1.,.82,id==136u);
  let major = axis2*size*(1.+min(speed*.15,2.));
  let minor = vec2f(-axis2.y,axis2.x)*size;
  let axes = pack4x8snorm(vec4f(major*7.,minor*21.));
  let style = pack4x8unorm(vec4f(smoothstep(.52,1.,b),impact,.10+.53*b*b*b+.28*impact,0.));
  state[i]=Grain(p,axes,v,style);
}

struct Pixel {
  @builtin(position) clip:vec4f,
  @location(0) uv:vec2f,
  @location(1) @interpolate(flat) tint:vec4f,
}
@vertex fn vert(@builtin(instance_index) i:u32,@builtin(vertex_index) j:u32)->Pixel {
  let q = sprites[i];
  let info = unpack4x8unorm(q.style);
  let axes = unpack4x8snorm(q.axes);
  let hero = u32(s.frame.z);
  let uv = vec2f(f32(j&1u),f32(j>>1u))*2.-1.;
  let d = axes.xy*(uv.x/7.) + axes.zw*(uv.y/21.);
  var clip = s.pv*vec4f(q.p+s.right.xyz*d.x+s.up.xyz*d.y,1.);
  clip.z=(clip.z+clip.w)*.5;
  var cold=vec3f(.09,.53,1.);
  var hot=vec3f(.76,1.,1.);
  if(hero==136u){
    cold=vec3f(.25,.015,.55);
    hot=vec3f(1.,.12,.38);
  }else if(hero==144u){
    cold=vec3f(.035,.16,.76);
    hot=vec3f(.32,.92,1.);
  }else if(hero==145u){
    cold=vec3f(.09,.85,.04);
    hot=vec3f(1.,.8,.074);
  }
  let color=mix(cold,hot,info.x);
  let alpha=info.z*s.burst.z;
  return Pixel(clip,uv,vec4f(mix(color,vec3f(1.),.44*info.y),alpha));
}
@fragment fn frag(p:Pixel)->@location(0) vec4f {
  let a=abs(p.uv);
  var radius=dot(a,a);
  if(s.frame.z==244.){radius=max(a.y,dot(a,vec2f(.866,.5)));}
  if(s.frame.z==144.){radius=a.x+.82*a.y;}
  let core=saturate(1.11-1.24*radius);
  let alpha=p.tint.w*core;
  return vec4f(min(vec3f(1.),p.tint.xyz+vec3f(.16)*core*core)*alpha,alpha);
}
`;

class FrameWatchdog {
  private slow = 0;
  sample(ms: number) {
    this.slow = ms > 19 ? this.slow + 1 : 0;
    return this.slow >= 10;
  }
}

export type Storm = Awaited<ReturnType<typeof createStorm>>;
export async function createStorm(
  gpu: GPU, adapter: GPUAdapter, surface: HTMLCanvasElement, camera: OrthographicCamera,
  sim: CombatSim, bank: number, bridgeX: number, signal: AbortSignal, failed: () => void, fps: (value?: number) => void,
) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('WebGPU canvas unavailable');
  const device = await adapter.requestDevice();
  let disposed = false;
  let uniforms: GPUBuffer | undefined, storage: GPUBuffer | undefined;
  function dispose() {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener('abort', dispose);
    device.removeEventListener('uncapturederror', trip);
    canvas.remove();
    context?.unconfigure();
    storage?.destroy();
    uniforms?.destroy();
    device.destroy();
  }
  function trip() {
    if (disposed) return;
    dispose();
    failed();
  }
  signal.addEventListener('abort', dispose, { once: true });
  device.lost.then(trip);
  device.addEventListener('uncapturederror', trip);
  try {
    signal.throwIfAborted();
    const format = gpu.getPreferredCanvasFormat();
    device.pushErrorScope('validation');
    const module = device.createShaderModule({ code: shader(bank,bridgeX) });
    const blend = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } as const;
    const [compute, render] = await Promise.all([
      device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'solve' } }),
      device.createRenderPipelineAsync({
        layout: 'auto', vertex: { module, entryPoint: 'vert' }, primitive: { topology: 'triangle-strip' },
        fragment: { module, entryPoint: 'frag', targets: [{ format, blend: { color: blend, alpha: blend } }] },
      }),
    ]);
    signal.throwIfAborted();
    const params = new Float32Array(164);
    const uniform = uniforms = device.createBuffer({ size: params.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const particles = storage = device.createBuffer({ size: 50000 * 32, usage: GPUBufferUsage.STORAGE });
    function group(layout: GPUBindGroupLayout, binding: number) {
      return device.createBindGroup({ layout, entries: [
        { binding: 0, resource: { buffer: uniform } }, { binding, resource: { buffer: particles } }
      ] });
    }
    const solve = group(compute.getBindGroupLayout(0), 1), paint = group(render.getBindGroupLayout(0), 2);
    context.configure({ device, format, alphaMode: 'premultiplied' });
    const error = await device.popErrorScope();
    if (error) throw error;
    signal.throwIfAborted();
    canvas.className = 'webgpu-storm';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.hidden = true;
    surface.after(canvas);
    const pv = camera.projectionMatrix.clone(), watch = new FrameWatchdog();
    const candidates: Actor[] = [];
    function priority(a: Actor) {
      const dx=params[26]-params[24], dz=params[27]-params[25];
      const x=a.x-params[24], z=a.z-params[25];
      const u=Math.min(1,Math.max(0,(x*dx+z*dz)/(dx*dx+dz*dz+.0001)));
      return (x-u*dx)**2 + (z-u*dz)**2;
    }
    function pack() {
      pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).toArray(params, 0);
      const basis = camera.matrixWorld.elements;
      for (let i=0;i<3;i++) {
        params[16+i] = basis[i];
        params[20+i] = basis[4+i];
      }
      candidates.length=0;
      for (const a of sim.units) if (a.hp>0) candidates.push(a);
      let n=0;
      function put(a: Actor, r: number, h: number) {
        const j=36+4*n++;
        params[j]=a.x; params[j+1]=a.z; params[j+2]=r; params[j+3]=h;
      }
      for (const a of sim.towers) if (a.hp>0) {
        if (a.type==='king') put(a,1.42,3.9); else put(a,1.1,2.8);
      }
      if (n+candidates.length>32) candidates.sort((a,b)=>priority(a)-priority(b));
      for (const a of candidates) {
        if(n===32) break;
        const scale = a.boss ? 1.6 : a.unit?.roleClass==='tank' ? 1.3 : 1;
        put(a,.41*scale,1.65*scale+(a.unit?.isFlying ? 1.2 : 0));
      }
      params[31]=n;
    }
    let active=false, elapsed=0, last=0, lastFrame=0, sample=0, frames=0;
    function cast(id:number, from:Point, to:Point) {
      if (disposed) return;
      if (!active) {
        last=sample=frames=0;
        watch.sample(0);
      }
      active=true;
      elapsed=0;
      params[24]=from.x; params[25]=from.z; params[26]=to.x; params[27]=to.z;
      params[30]=id;
      params[32]=(params[32]+1)%65536;
      params[33]=1;
      canvas.dataset.hero=String(id);
    }
    function frame(dt:number) {
      if (!active || disposed || !context) return;
      if (document.hidden || dt<=0) { last=0; return; }
      const now=performance.now();
      const stamp=Number(document.timeline.currentTime ?? now);
      if (last) {
        const ms=now-last;
        if (watch.sample(ms)) return trip();
        sample+=stamp-lastFrame;
        frames++;
        if (sample>=200) {
          fps(Math.round(frames*1000/sample));
          frames=sample=0;
        }
      }
      last=now;
      lastFrame=stamp;
      const step=Math.min(dt,1/30);
      elapsed+=step;
      if (elapsed>=2.35) {
        active=false;
        canvas.hidden=true;
        canvas.dataset.active='0';
        fps();
        return;
      }
      try {
        if (canvas.width!==surface.width) canvas.width=surface.width;
        if (canvas.height!==surface.height) canvas.height=surface.height;
        pack();
        params[28]=elapsed;
        params[29]=step;
        params[34]=Math.min(1,(2.35-elapsed)/1.15);
        device.queue.writeBuffer(uniform, 0, params);
        params[33]=0;
        const encoder=device.createCommandEncoder();
        const kernel=encoder.beginComputePass();
        kernel.setPipeline(compute);
        kernel.setBindGroup(0,solve);
        kernel.dispatchWorkgroups(196);
        kernel.end();
        const pass=encoder.beginRenderPass({colorAttachments:[{
          view:context.getCurrentTexture().createView(), loadOp:'clear', storeOp:'store', clearValue:[0,0,0,0]
        }]});
        pass.setPipeline(render);
        pass.setBindGroup(0,paint);
        pass.draw(4, 50000);
        pass.end();
        device.queue.submit([encoder.finish()]);
        if (canvas.hidden) {
          canvas.hidden=false;
          canvas.dataset.active='1';
        }
      } catch { trip(); }
    }
    return { cast, frame, dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}

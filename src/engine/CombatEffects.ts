import { SKILLS } from '../data/skills';
import { airbornePose } from './motion';
import * as T from 'three';
import { Actor, type Effect, type CombatSim } from './CombatSim';
import type { Architecture } from './Architecture';
import { BANK, BRIDGE_X, clamp, type Point } from './geometry';

const height = (p: Point) => (p instanceof Actor ? (!p.unit ? 1.85 : p.isFlying ? 1.93 : 0.78) : 0);
const capacity = 768,
  tau = 2 * Math.PI;
const pool = <V>(n: number, fn: () => V) => Array.from({ length: n }, fn);

// One submission for tracers, rings, debris, bridge signals and footprint dust.
// World-space arc height is projected along the camera's up vector.
export class CombatEffects {
  private props = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  private mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      vertexShader: `
      attribute vec3 shape;
      varying vec3 vShape;
      varying vec2 xy;
      varying vec3 ink;
      void main(){
        vShape=shape;
        xy=uv*2.-1.;
        ink=instanceColor;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec3 vShape;
      varying vec2 xy;
      varying vec3 ink;
      void main(){
        float r=length(xy);
        float alpha=0.;
        vec3 col=ink;
        if(vShape.x<.5) {
          alpha=pow(max(0.,1.-r*r),2.);
          col=mix(ink,vec3(1.),.65*pow(alpha,4.));
        } else if(vShape.x<1.5) {
          float a=atan(xy.y,xy.x);
          float rim=1.-smoothstep(.018,.067,abs(r-.89));
          float inner=(1.-smoothstep(.01,.04,abs(r-.71)))*smoothstep(-.1,.35,sin(a*8.+vShape.z));
          alpha=rim+.64*inner+.19*max(0.,1.-r);
        } else if(vShape.x<2.5) {
          alpha=1.-smoothstep(.73,.98,abs(xy.x)+abs(xy.y));
          col=mix(ink,vec3(1.),max(0.,1.-r));
        } else if(vShape.x<3.5) {
          alpha=1.-smoothstep(.09,.19,abs(xy.y-.52+abs(xy.x)*.91));
          alpha*=1.-smoothstep(.65,.98,abs(xy.x));
        } else if(vShape.x<4.5) {
          alpha=pow(max(0.,1.-r*r),1.7);
        } else if(vShape.x<5.5) {
          float theta=fract(atan(xy.x,xy.y)/6.2831853+1.);
          float ring=1.-smoothstep(.04,.10,abs(r-.80));
          alpha=ring*(.18+.82*step(theta,vShape.z));
          alpha+=.48*step(.89,cos(75.39822*theta))*(1.-smoothstep(.02,.07,abs(r-.59)));
        } else if(vShape.x<6.5) {
          // Six-fold polar symmetry, bifurcating crystal branches and a broken rim.
          float a=atan(xy.y,xy.x)+vShape.z;
          float d=abs(mod(a+.5235988,1.0471976)-.5235988);
          vec2 q=vec2(cos(d),sin(d))*r;
          float vein=min(q.y,abs(q.y-(q.x-.38)*.86)+max(0.,q.x-.66));
          float rim=abs(r-.92)+.028*step(.64,cos(a*18.));
          float line=min(abs(q.x-.71),min(vein,rim));
          alpha=(1.-smoothstep(.004,.024,line))*(1.-smoothstep(.91,.99,r));
          alpha+=.42*(1.-smoothstep(.03,.09,line))*(1.-r);
          col=mix(ink,vec3(1.),.58*max(0.,1.-r));
        } else if(vShape.x<7.5) {
          float t=clamp(1.-xy.x*xy.x,0.,1.);
          float line=abs(xy.y-.94*t+.47);
          alpha=(1.-smoothstep(.005,.04+.195*t,line))*smoothstep(.0,.18,t);
          alpha+=.25*(1.-smoothstep(.0,.41,line))*t;
          col=mix(ink,vec3(1.),.84*(1.-smoothstep(.01,.079,line)));
        } else if(vShape.x<8.5){
          vec2 q=abs(xy);
          alpha=1.-smoothstep(.032,.088,min(q.x,q.y)*max(.3,r)+.08*r*r);
          col=mix(ink,vec3(1.),1.-smoothstep(.04,.4,r));
        } else if(vShape.x<9.5){
          // Layered, scalloped membranes. Mirror the two sides around the caster.
          float u=abs(xy.x), crest=1.-(u-.72)*(u-.72)*2.;
          float hook=crest-.3*pow(u,8.);
          float rib=abs(fract(3.6*u)-.5);
          float hem=-.62+u*u+.45*(.25-rib*rib)*4.;
          float d=min(hook-xy.y,xy.y-hem);
          float edge=max(1.-smoothstep(.0,.09,d),smoothstep(.41,.5,rib));
          alpha=smoothstep(-.03,.01,d)*smoothstep(.06,.35,u)*(1.-smoothstep(.95,1.,u))*(.61+.37*edge);
          col=mix(ink*.084,ink,edge);
        } else if(vShape.x>14.5) {
          // Column, rim and arcing motes in one billboard; xy.y runs from base to sky.
          float y=xy.y*.5+.5;
          float u=abs(xy.x);
          float core=1.-smoothstep(.014,.075,u);
          float edge=1.-smoothstep(.006,.025,abs(u-.14-y*y*.45));
          float rays=pow(max(0.,cos(xy.x*55.+y*2.+vShape.z)),12.);
          float beam=core+edge*.61+(.68+.19*rays)*(1.-smoothstep(0.,.53,u));
          alpha=beam*smoothstep(0.,.04,y)*(1.-smoothstep(.24,1.,y));
          col=mix(ink,vec3(1.,1.,.93),core);
        } else if(vShape.x>13.5) {
          // Dark feathered contrail edged with violet fire. Tip at +X.
          float k=xy.x*.5+.5;
          float v=abs(xy.y-.12*sin(10.*k+vShape.z)*(1.-k));
          float barb=fract(k*7.+v*.82-vShape.z*.2);
          float band=.28+.35*barb*(1.-k);
          float silhouette=max(band,.92*smoothstep(.67,.69,k))*(1.-smoothstep(.66,1.,k));
          float edge=1.-smoothstep(.015,.12,abs(v-silhouette));
          alpha=((1.-smoothstep(silhouette,silhouette+.07,v))+.55*edge)*smoothstep(.0,.47,k);
          col=mix(vec3(.012,.002,.035),ink,edge);
          col+=vec3(.64,.18,.74)*(1.-smoothstep(.005,.055,v))*k;
        } else if(vShape.x>12.5) {
          // Two discrete hot cores, with a shared translucent plasma corona.
          float u=xy.x*.5+.5;
          float d=abs(abs(xy.y)-(.13+.23*u));
          float core=1.-smoothstep(.027,.102,d);
          float halo=1.-smoothstep(.015,.48,d);
          float ripple=.86+.14*cos(41.*u-vShape.z);
          alpha=(core+.87*halo*ripple)*smoothstep(.0,.05,u)*(1.-smoothstep(.91,1.,u));
          col=mix(ink,vec3(.94,1.,.87),core);
        } else if(vShape.x>11.5) {
          // Broken radial fissures on the floor, with tapered, offset forks.
          float a=atan(xy.y,xy.x);
          float u=fract(a*1.7507044+.5+.045*sin(a*9.)+.054*sin(27.*r+vShape.z))-.5;
          float fissure=min(abs(u),abs(abs(u)-.31*abs(r-.57))+.009);
          float cut=(1.-smoothstep(.003,.052-.036*min(1.,r),fissure))*smoothstep(.12,.36,r);
          float runes=(1.-smoothstep(.0,.025,abs(r-.735-.043*sin(a*11.))))*step(.27,cos(33.*a));
          alpha=(cut+.81*runes+.34*max(0.,1.-r))*(1.-smoothstep(.62,1.,r));
          col=mix(ink,vec3(1.),.63*cut);
        } else if(vShape.x>=10.5) {
          float a=atan(xy.y,xy.x)+vShape.z;
          float theta=abs(mod(a+.392699, .785398)-.392699);
          vec2 q=r*vec2(cos(theta),sin(theta));
          float ray=abs(q.y)+.42*abs(q.x-.65);
          float mark=min(abs(ray-.078),abs(r-.78));
          float ticks=abs(r-.92)+.065*step(.0,sin(24.*a));
          float edge=min(min(mark,ticks),abs(r-.54-.045*cos(8.*a)));
          alpha=(1.-smoothstep(.006,.028,edge))+.24*max(0.,1.-edge*9.);
          col=mix(ink,vec3(1.,.96,.82),.45*alpha);
        } else {
          float cut=min(abs(xy.x-xy.y),abs(xy.x+xy.y));
          alpha=max(.8*(1.-smoothstep(.58,.79,r)),
            1.-smoothstep(.03,.15,min(abs(r-.78),cut+max(0.,r-.86))));
          col=mix(vec3(.061,.004,.11),ink,1.-smoothstep(.055,.145,min(abs(r-.78),cut)));
        }
        gl_FragColor=vec4(col,alpha*vShape.y);
        #include <colorspace_fragment>
      }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
    capacity,
  );
  // Put persistent fields and wings under the cast, leaving actors and impacts legible.
  private floor = new T.InstancedMesh(new T.PlaneGeometry(), this.mesh.material, 128);
  private floorShapes = new T.InstancedBufferAttribute(new Float32Array(128 * 3), 3);
  private stamp = new T.Object3D();
  private color = new T.Color();
  private rings = pool(40, () => ({ x: 0, z: 0, age: 1, r: 0, ink: 0 }));
  private bolts = pool(52, () => ({
    x: 0,
    z: 0,
    dx: 0,
    dz: 0,
    h: 0,
    dh: 0,
    age: 3,
    life: 0,
    size: 0,
    ink: 0,
    flare: false,
    ice: false,
    zap: false,
  }));
  private bursts = pool(24, () => ({ id: 0, age: 2, x: 0, z: 0, dx: 0, dz: 0, h: 0, dh: 0, caster: null as Actor | null }));
  private cursor = 0;
  private shake = 0;
  private footprints = new WeakMap<Actor, number>();
  private sparks = pool(48, () => ({ x: 0, z: 0, h: 0, age: 1, color: 0 }));
  private si = 0;
  get trauma() {
    return this.shake;
  }
  private ri = 0;
  private bi = 0;
  private motion = matchMedia('(prefers-reduced-motion:no-preference)');
  constructor(
    scene: T.Scene,
    private tilt: number,
    private C: number,
    private light: Architecture,
    private origins:readonly number[]=[],
  ) {
    this.mesh.geometry.setAttribute('shape', this.props);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.props.setUsage(T.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.color);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5.4;
    this.floor.geometry.setAttribute('shape', this.floorShapes);
    this.floor.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.floor.setColorAt(0, this.color);
    this.floor.renderOrder = 3.6;
    this.floor.frustumCulled = false;
    this.floor.count = 0;
    scene.add(this.mesh, this.floor);
  }
  private accent(id:number) {
    if(!this.origins.includes(id))return 0;
    return id===244?0xc58aff:id===136?0x74f0a2:id===144?0xffcd58:0x80ff32;
  }
  emit(e: Effect) {
    const a = e.from,
      b = e.to ?? a;
    if (e.kind === 'hit') {
      if (e.signature) {
        const color =
          this.accent(e.signature)|| (e.signature === 244 || e.signature === 144
            ? 0x70dfff
            : e.signature === 136
              ? 0xc06eff
              : e.signature === 145
                ? 0x7fff42
                : 0xffcc77);
        this.light.ripple(b.x, b.z, color, 1.32);
        this.light.flash(b, '#' + color.toString(16).padStart(6, '0'), 4, 0.78);
      } else {
        if (/^\d/.test(e.text ?? '')) {
          const spark = this.sparks[this.si++ % this.sparks.length];
          spark.x = b.x;
          spark.z = b.z;
          spark.h = height(b);
          spark.age = 0;
          spark.color = this.color.set(e.color).getHex();
          this.light.ripple(b.x, b.z, 0xaff1ff, 0.41);
        }
        return;
      }
    }
    const collapse = e.kind === 'ring' && a instanceof Actor && !a.unit && a.hp <= 0;
    if (collapse || e.signature) {
      if (this.motion.matches) {
        const q = this.bursts[this.cursor++ % this.bursts.length];
        q.id = e.signature ?? 0;
        q.caster = q.id === 144 && a instanceof Actor ? a : null;
        q.age = 0;
        q.x = a.x;
        q.z = a.z;
        q.dx = b.x - a.x;
        q.dz = b.z - a.z;
        q.h = height(a);
        q.dh = height(b) - q.h;
        if (collapse) this.shake = 0.14;
      }
      if (e.signature) return;
    }
    if (e.kind === 'ring') {
      const r = this.rings[this.ri++ % this.rings.length];
      r.x = a.x;
      r.z = a.z;
      r.age = 0;
      r.r = e.size ?? 1;
      r.ink = this.color.set(e.color).getHex();
      if (r.r > 1.25) this.light.ripple(a.x, a.z, r.ink, 0.78);
      if (r.r > 1.25) this.light.flash(a, e.color, 1.6 * r.r);
      return;
    }
    const u = a instanceof Actor ? a.unit : undefined;
    const p = this.bolts[this.bi++ % this.bolts.length];
    p.flare = e.kind === 'flare';
    p.ice = e.kind === 'shot' && !e.chain && !!u?.frost;
    p.zap = e.kind === 'shot' && (e.chain || !!u?.zap);
    p.size = (e.size ?? 5) * 0.069;
    p.x = a.x;
    p.z = a.z;
    p.dx = b.x - a.x;
    p.dz = p.flare ? (a.z > 0 ? -16 : 16) : b.z - a.z;
    p.h = height(a);
    p.dh = p.flare ? 0 : height(b) - p.h;
    p.life = p.flare ? 0.88 : p.zap ? 0.12 : p.size > 0.6 ? 0.32 : 0.21;
    p.ink = p.flare ? 0xffcf59 : p.ice ? 0x6adeff : p.zap ? 0xbc9aff : this.color.set(e.color).getHex();
    p.age = 0;
    this.light.flash(b, e.color, p.flare ? 6 : 2.7, p.flare ? 1.6 : 0.7);
  }
  private draw(
    x: number,
    z: number,
    w: number,
    h: number,
    color: number,
    opacity: number,
    shape = 0,
    angle = 0,
    phase = 0,
    alt = 0,
  ) {
    const behind = shape === 9 || shape === 12 || (shape === 11 && alt === 0) || (alt === 0 && w > 1.85 && (shape === 6 || shape === 4 || shape === 1));
    const target = behind ? this.floor : this.mesh;
    if (target.count >= target.instanceMatrix.count || opacity <= 0) return;
    const slot = target.count++,
      o = this.stamp;
    o.position.set(x, alt * this.C, z - alt * Math.sin(this.tilt));
    o.rotation.set(-Math.PI / 2 + this.tilt, 0, angle);
    o.scale.set(w, h, 1);
    o.updateMatrix();
    target.setMatrixAt(slot, o.matrix);
    target.setColorAt(slot, this.color.setHex(color));
    (behind ? this.floorShapes : this.props).setXYZ(slot, shape, opacity, phase);
  }
  private projectiles(dt: number) {
    for (const p of this.bolts) {
      if (p.age >= p.life + 0.24) continue;
      if (p.age < p.life && p.age + dt >= p.life) {
        this.light.ripple(p.x + p.dx, p.z + p.dz, p.ink, p.ice || p.zap ? 1 : 0.62);
      }
      p.age += dt;
      const t = clamp(p.age / p.life, 0, 1),
        x = p.x + p.dx * t,
        z = p.z + p.dz * t;
      const arc = p.zap ? 0 : p.size > 0.6 ? 2.15 : p.flare ? 0.4 : 0.59;
      const h = p.h + p.dh * t + 4 * arc * t * (1 - t);
      const heading = Math.atan2(p.dh - p.dz * this.C + 4 * arc * (1 - 2 * t), p.dx);
      if (p.flare && this.motion.matches && t < 1) {
        const strength = Math.min(1, t * 13, (1 - t) * 2);
        this.draw(p.x, p.z, 3.1, 7.6, 0xffbc36, strength, 15, 0, t * 9, 3.78);
        this.draw(p.x, p.z, 3.8, 1.7, 0xffde67, strength, 8, 0, 0, 2.26);
      }
      if (t < 1) {
        if (p.zap) {
          let x0 = p.x,
            z0 = p.z - p.h / this.C;
          for (let n = 1; n <= 7; n++) {
            const x1 = p.x + (n / 7) * p.dx + (n === 7 ? 0 : 0.24 * Math.sin(n * 21 + t * 9));
            const z1 = p.z + (n / 7) * p.dz - (p.h + (n / 7) * p.dh) / this.C;
            this.draw(
              (x0 + x1) * 0.5,
              (z0 + z1) * 0.5,
              Math.hypot(x1 - x0, z1 - z0) * 1.6,
              0.19,
              p.ink,
              1,
              0,
              Math.atan2((z0 - z1) * this.C, x1 - x0),
            );
            x0 = x1;
            z0 = z1;
          }
        } else {
          for (let i = 1; i <= 5; i++) {
            const k = Math.max(0, t - 0.032 * i);
            this.draw(
              p.x + p.dx * k,
              p.z + p.dz * k,
              p.flare ? 3 : 1.16,
              p.size * (1.14 - i * 0.135),
              p.ink,
              0.85 - i * 0.135,
              0,
              heading,
              0,
              p.h + p.dh * k + 4 * arc * k * (1 - k),
            );
          }
          this.draw(x, z, p.flare ? 3 : 1.05, p.flare ? 0.33 : p.size * 0.61, 0xfff5da, 1, 2, heading, 0, h);
        }
      } else {
        const q = (p.age - p.life) / 0.24;
        const radius = p.flare ? 4.2 : p.size * 1.66;
        this.draw(x, z, radius * 2, radius * 2, p.ink, 1 - q, 0, 0, 0, h);
        for (let i = 0; i < (p.ice ? 12 : 7); i++) {
          const angle = i * 2.4;
          this.draw(
            x + Math.cos(angle) * q * radius,
            z,
            0.11,
            p.ice ? 0.58 : 0.26,
            p.ink,
            1 - q,
            2,
            angle,
            0,
            h + Math.sin(angle) * q * radius - 0.4 * q * q,
          );
        }
      }
    }
  }
  // Palette variants use the same geometry, material, pools and hit timing.
  private originCast(id:number,t:number,x:number,z:number,sx:number,sz:number,h:number,ink:number){
    const k=t/(id===244?1.46:1.1);
    if(k>=1)return;
    const light=Math.min(1,k*8,(1-k)*4);
    if(id===145){
      const a=Math.atan2((sz-z)*this.C,x-sx);
      for(let i=0;i<4;i++){
        const u=clamp(k*1.9-i*.1,0,1);
        if(u<=0||u>=1)continue;
        this.draw(sx+(x-sx)*u,sz+(z-sz)*u,3.6,1.5, i%2?ink:0xbafb82,Math.sin(u*Math.PI),7,
          a+(i%2?-1:1)*(.42+u*2.1),0,h+.38*i);
      }
      this.draw(x,z,3.2,3.2*this.C,ink,light*.76,11,-k*2);
      return;
    }
    const diameter=id===144?4.6:id===244?6:4.8;
    this.draw(x,z,diameter,diameter*this.C,ink,light*.84,11,0,k*1.25);
    if(id===144){
      const rise=Math.min(1,k*6);
      this.draw(x,z,.68*light,6*rise,0xffeb94,light,2,0,0,2.63*rise);
      this.draw(x,z,2.5*light,5*rise,ink,light*.48,0,0,0,2.28*rise);
      this.draw(x,z,1.25,1.85,0xffffff,light,8,0,0,1.09);
      this.draw(x,z,7*k,7*k*this.C,ink,light,1,0,k*13);
    }
    for(let i=0;i<16;i++){
      const a=i*2.4, r=diameter*.46*Math.sqrt((i+.5)/16);
      const u=(k*(id===144?1:2)+i*.087)%1;
      const up=id===144, arrow=id===136;
      const px=x+Math.sin(a)*r+(up?0:(1-u)*(arrow?1.8:-.8)),pz=z+Math.cos(a)*r;
      const alt=up?.15+2.2*u:4*(1-u*u)+.12, opacity=Math.sin(u*Math.PI)*light;
      this.draw(px,pz,up?.1:arrow?.135:.24,up?.36:1.44,i%3?ink:0xffdf79,opacity,2,up?0:arrow?-.42:.2,0,alt);
      if(!up)this.draw(px,pz,.42,.59,i%2?0xfff3b7:0xffffff,opacity,arrow?3:8,arrow?2.72:t*3,0,alt-.43);
    }
  }
  private spells(dt: number) {
    this.shake = Math.max(0, this.shake - dt * 0.52);
    for (const q of this.bursts) {
      if (q.age > (q.id === 244 ? 1.47 : 1.12)) {
        q.caster = null;
        continue;
      }
      q.age += dt;
      const t = q.age,
        x = q.x + q.dx,
        z = q.z + q.dz;
      if (q.id && q.id !== 244 && q.id !== 144 && q.id !== 136 && q.id !== 145) {
        if (t > 0.58) continue;
        const spec = SKILLS[q.id],
          kind = spec.action,
          k = t / 0.58,
          intensity = Math.sin(k * Math.PI);
        const hue = spec.color
          ? this.color.set(spec.color).getHex()
          : kind === 'heal_wave'
            ? 0x65ffbb
            : kind === 'chain'
              ? 0xb58aff
              : 0xffc87b;
        if (q.id === 240) {
          // A low halo marks the caster, a short gold star rises above his blade.
          const width = 2.45 + 1.55 * k;
          this.draw(q.x, q.z, width, width * 0.55, 0xffce55, 0.84 * intensity, 1);
          this.draw(q.x, q.z, width * 0.87, width * 0.47, 0xfff5c4, 0.6 * intensity, 1);
          this.draw(q.x, q.z, 0.92, 1.62, 0xffe795, intensity, 8, 0, 0, q.h + 0.25 + 0.92 * k);
          for (let j = 0; j < 6; j++) {
            const angle = (tau * j) / 6 + k * 0.6;
            this.draw(q.x + Math.cos(angle) * 1.11, q.z + Math.sin(angle) * 0.83,
              0.25, 0.44, 0xffdb79, intensity, 8, k, 0, 0.15 + k * (0.9 + 0.45 * (j % 2)));
          }
        } else if (kind === 'heal_wave') {
          for (let j = 0; j < 5; j++)
            this.draw(
              q.x + Math.sin(j * 2.4) * 1.5,
              q.z + Math.cos(j * 2.4),
              0.57,
              0.84,
              hue,
              intensity,
              8,
              0.16,
              0,
              k * 1.8,
            );
        } else if (kind === 'whirlwind' || kind === 'cleave_wave') {
          const a = kind === 'whirlwind' ? k * tau : Math.atan2(q.dh - q.dz * this.C, q.dx) + Math.PI * (k - 0.5);
          this.draw(q.x, q.z, 3.6, 1.89, hue, intensity, 7, a, 0, q.h);
        } else if (kind === 'stomp') {
          this.draw(q.x, q.z, 4 * k, 2.1 * k, hue, 1 - k, 5, 0.13, 1);
        } else if (kind === 'chain') {
          this.draw(x, z, 1.33, 1.52, hue, intensity, 8, k * 3.15, 0, q.h + q.dh);
        } else {
          for (let i = 0; i < 4; i++)
            this.draw(
              x + Math.cos(i * 2) * k,
              z,
              0.15,
              0.65,
              hue,
              intensity,
              2,
              (i - 2) * 0.5,
              0,
              2.7 * k * (1 - k) + 0.35,
            );
        }
        continue;
      }
      const tint=this.accent(q.id);
      if (q.id === 144 && q.caster && q.caster.hp > 0) {
        const strength = Math.min(1, t * 12, (1.1 - t) * 2.8);
        const u = q.caster.x, v = q.caster.z;
        this.draw(u,v,5.4,5.4*this.C,tint || 0x45bfff,.92*strength,12,0,.4);
        this.draw(u,v,4.76,4.76*this.C,tint || 0x70dfff,.83*strength,11,0,-t*.85);
        if (t < .7) {
          const wind = Math.atan2(-q.dz*this.C,q.dx) - 1.71 + t * 3.85;
          const flash = Math.sin(t * Math.PI/.7);
          this.draw(u,v,5.75,2.46,tint || 0x238aff,.78*flash,7,wind-.21,0,q.h);
          this.draw(u,v,5.48,2.21,tint || 0xb5faff,flash,7,wind,0,q.h);
        }
      }
      if (q.id === 244) {
        const e = Math.min(1, t*8, (1.46-t)*2.5);
        this.draw(x,z,6.82,6.82*this.C,tint || 0x48acff,.8*e,11,0,-t*.93);
      }
      if (tint) this.originCast(q.id,t,x,z,q.x,q.z,q.h,tint);
      if (tint && q.id !== 145 && q.id !== 136) continue;
      if(!q.id && t<.74){
        const r=1+t*9;
        this.draw(x,z,r,r*this.C,0xffc17a,(1-t/.74)*.95,1,0,t*7);
        this.draw(x,z,r*1.14,r*.55,0xf7ac51,(1-t/.74)*.38,4);
      }
      if (q.id === 244 || q.id === 144) {
        const rain = q.id === 244,
          radius = rain ? 3 : 1.48;
        const opacity = Math.min(1, t * 8, Math.max(0, ((rain ? 1.46 : 1.08) - t) * 2.2));
        if (rain) this.draw(x, z, 6.25, 6.25 * this.C, 0x96eaff, opacity * 0.8, 6, 0, t * 0.66);

        this.draw(x, z, radius * 2, radius * 1.66, 0x65e6ff, opacity * 0.3, 4);
        this.draw(x, z, radius * 2, radius * 1.64, 0x7dfaff, opacity * 0.63, 1, 0, t * 3);
        for (let i = 0; i < 18; i++) {
          const wave = rain ? Math.min(2, Math.floor(t / 0.46)) : 0;
          const a = i * 2.39 + wave * 1.17,
            r = radius * Math.sqrt((i + 0.5) / 18);
          const h = rain ? (t - 0.46 * wave - 0.006 * i) * 3.65 : (t - 0.025 * i) * 2.35;
          if (h < 0 || h > 1.42) continue;
          const k = Math.min(h, 1),
            fade = Math.min(k * 5, 1, (1.42 - h) * 2.3);
          const top = rain ? 4.7 * (1 - k * k) : Math.sin(Math.PI * k) * 1.35;
          const px = x + r * Math.cos(a) + (rain ? 0.92 * (1 - k * k) : 0);
          const pz = z + r * Math.sin(a);
          if (rain && k < 1) {
            this.draw(px+.24,pz,.19,2.32,0x65cdff,fade*.62,2,-.21,0,top+1.49);
          } else if (h > 1 && i%2 === 0) {
            this.draw(px,pz,.84,.76,0xc4fbff,fade,8,a,0,.19);
          }
          this.draw(px, pz, 0.36, 1.24, 0x47acff, fade, 2, rain ? -0.21 : -0.36 * Math.cos(a), 0, top + 0.42);
          this.draw(px, pz, 0.13, 0.93, 0xe5fcff, fade, 2, rain ? -0.21 : -0.36 * Math.cos(a), 0, top + 0.42);
        }
      } else if (q.id === 136 || q.id === 145) {
        const volley = q.id === 136,
          h = q.dh - q.dz * this.C,
          angle = Math.atan2(h, q.dx);
        const length = Math.hypot(h, q.dx);
        const hue = tint || (volley ? 0xbe48ff : 0x83ff1c);
        if (volley) {
          if (t > .21) {
            const k = clamp((t-.21)/.87,0,1);
            const d = 1.32 + 4.39 * Math.sqrt(k);
            this.draw(x,z,d,d*this.C,hue,1-k,1,0,t*12);
            this.draw(x,z,d*.74,d*.74*this.C,hue,.8*(1-k),11,0,-t*2);
            if (!tint) this.draw(x,z,1.95,1.95,0xf996ff,Math.sin(Math.PI*k),10,0,0,q.h+q.dh+.26);
          }
          const k = clamp(t/.56,0,1);
          const tip = Math.min(1.18,t*4.35);
          const tail = Math.max(0,(k-.46)*2.1);
          const f = (tip+tail)*.5;
          const strength = Math.min(1,t*19,(1-k)*2.5);
          this.draw(q.x+q.dx*f,q.z+q.dz*f,(tip-tail)*length+.45,.94,hue,strength,14,angle,t*14,q.h+q.dh*f);
          for (let j=-1;j<=1;j+=2) {
            const offset = j*.6*Math.sin(k*Math.PI);
            this.draw(q.x+q.dx*f-Math.sin(angle)*offset,q.z+q.dz*f,2.22,.27,hue,strength*.83,2,angle,0,
              q.h+q.dh*f+Math.cos(angle)*offset);
          }
        } else {
          const fade = Math.min(1,t*10,(1.1-t)*2.4);
          this.draw(x,z,4.26,4.26*this.C,hue,.86*fade,12,0,.16);
          if (t >= .82) continue;
          const power = Math.min(1,t*15,(.82-t)*4);
          const reach = Math.max(length+.6,2.84)*Math.min(1,t*8);
          const ax = Math.cos(angle), ay = Math.sin(angle);
          const mid = reach*.5;
          this.draw(q.x+ax*mid,q.z,reach,.82,hue,power,13,angle,t*20,q.h+.14+ay*mid);
          this.draw(q.x+ax*reach,q.z,1.5,1.12,hue,power,8,angle,0,q.h+.14+ay*reach);
          for (let j=0;j<3;j++) {
            const step = (t*1.75-j*.094);
            if (step < 0 || step >= 1) continue;
            this.draw(q.x+q.dx*step,q.z+q.dz*step,2.9-j*.48,1.24,hue,power*(.88-.24*j),
              7,angle-1.57,0,q.h+q.dh*step);
          }
        }
      } else {
        for (let i = 0; i < 25; i++) {
          const a = i * 2.4,
            r = (1 + (i % 6) * 0.47) * t;
          const alt = 1.3 + t * (1 + (i % 7)) - 12 * t * t;
          if (alt < 0) continue;
          this.draw(
            x + r * Math.cos(a),
            z + r * Math.sin(a),
            0.24 + (i % 4) * 0.08,
            0.35,
            i % 3 === 0 ? 0xffac4e : 0x8d6d56,
            1 - t,
            2,
            a + 7 * t,
            0,
            alt,
          );
        }
      }
    }
  }
  render(s: CombatSim, t: number, dt: number) {
    this.floor.count = this.mesh.count = 0;
    for (const b of s.banners) {
      if (b.until <= s.elapsed) continue;
      const foe = b === s.banners[1];
      for (let j = 0; j < 3; j++) {
        const progress = (t * 1.16 + j / 3) % 1;
        this.draw(
          b.lane * BRIDGE_X,
          (foe ? 1 : -1) * (progress - 0.5) * BANK * 2.6,
          1.94,
          0.77,
          foe ? 0xff9157 : 0x7cffe4,
          0.93 * Math.sin(progress * Math.PI),
          3,
          foe ? Math.PI : 0,
        );
      }
    }
    for (const r of this.rings)
      if (r.age < 0.48) {
        r.age += dt;
        const k = r.age / 0.48,
          d = r.r * 2 * (1 - (1 - k) ** 3);
        this.draw(r.x, r.z, d, d * 0.66, r.ink, 0.94 * (1 - k), 1, 0, k * 7);
      }
    this.projectiles(dt);
    this.spells(dt);
    if (this.motion.matches) {
      for (const p of this.sparks) {
        if (p.age > 0.19) continue;
        p.age += dt;
        const progress = p.age / 0.19;
        if(progress<.65)this.draw(p.x,p.z,.62,.92,0xffe7ae,.8-progress,8,p.x,0,p.h);
        for (let i = 0; i < 4; i++) {
          const angle = i * 1.571 + p.z;
          this.draw(
            p.x + Math.cos(angle) * 0.64 * progress,
            p.z,
            0.43,
            0.088,
            p.color,
            1 - progress,
            2,
            angle,
            0,
            p.h + Math.sin(angle) * 0.64 * progress,
          );
        }
      }
      for (const a of s.units) {
        if (a.tempest > 0) {
          const k = Math.min(1, a.tempest * 3);
          this.draw(a.x, a.z, 5.6, 5.6 * this.C, 0x42dfff, k * 0.76, 6, 0, -t * 0.75);
          const d = (1 - a.frostTick * 2) * 5.45;
          this.draw(a.x, a.z, d, d * this.C, 0x88faff, k * a.frostTick, 1, 0, t * 6);
          for (let j = 0; j < 9; j++) {
            const angle = t * 2 + (j * tau) / 9;
            this.draw(
              a.x + 2.35 * Math.cos(angle),
              a.z + 2.35 * Math.sin(angle),
              0.17,
              0.86,
              0x91eaff,
              k,
              2,
              0.48,
              0,
              0.48 + 0.27 * Math.sin(3 * t + 2 * j),
            );
          }
        }
        if (a.demonTime > 0) {
          const k = Math.min(1, a.demonTime * 4),
            beat = Math.sin(t * 6);
          this.draw(a.x, a.z, 4.9, 2.16 + beat * 0.3, 0x8bff49, k * 0.88, 9, 0, 0, 1.95 + 0.18 * beat);
          this.draw(a.x, a.z, 3.72, 1.94, 0x97ff47, k * 0.88, 1, 0, t * 7);
          for (let dir = -1; dir <= 1; dir += 2)
            this.draw(a.x + dir * 1.25, a.z, 1.86, 0.78, 0xc4ff60, k * 0.88, 7, dir * (1.02 + beat * 0.4), 0, 1.21);
        }
        if (a.summonName && a.age < 0.95) {
          const k = a.age / 0.95,
            water = a.summonName === '水元素';
          if (water || a.summonName === '亡灵军团' || a.summonName === '冰霜死灵') {
            const color = water ? 0x68eaff : a.summonName === '冰霜死灵' ? 0x86cfff : 0xe168ff;
            for (let i = 0; i < 3; i++) {
              const m = (k + i / 3) % 1;
              this.draw(
                a.x,
                a.z,
                (water ? 2.67 : 1.83) * (1 - 0.34 * m),
                0.56,
                color,
                Math.min(1, (1 - k) * 3) * Math.sin(m * 3.14),
                1,
                0,
                8 * m,
                1.76 * m,
              );
            }
          }
        }
        if (a.arrowGuard && !a.summonName && a.age >= .26 && a.age < 1.04) {
          const k = (a.age - .26) / .78, fade = 1 - k;
          const d = 1 + 3.72 * (1 - fade * fade);
          this.draw(a.x, a.z, d, d*this.C, 0xffb72d, fade, 1, 0, k*9);
          this.draw(a.x, a.z, d*.83, d*this.C*.83, 0xffefaf, fade, 11, 0, -k);
          this.draw(a.x, a.z, 1.34, 3.8, 0xffc444, fade*fade, 15, 0, k*13, 1.88);
        }
        if (a.age < 0.8) {
          const major = a.unit!.rarity >= 4,
            radius = major ? 3.38 : 2;
          const id = a.unit!.id;
          const accent=this.accent(id);
          if(major && this.motion.matches) this.draw(a.x,a.z,radius,radius*this.C,accent||0xffcd71,
            .62*Math.sin(a.age/.8*Math.PI),11,0,a.age*2);
          const color = accent?accent:
            id === 244 || id === 144
              ? 0x72dbff
              : id === 145
                ? 0x8cfe56
                : id === 136
                  ? 0xda86ff
                  : major
                    ? a.unit!.faction === 'horde'
                      ? 0xff9753
                      : 0xffdc76
                    : a.side
                      ? 0xff8956
                      : 0x8bf4ff;
          this.draw(a.x, a.z, radius * 0.87, radius * 0.55, color, Math.min(1, (0.8 - a.age) * 6), 5, 0, a.age / 0.8);
          this.draw(a.x, a.z, radius, radius * 0.51, color, (1 - a.age / 0.8) * 0.96, 1, 0, t * 8);
          if (major)
            for (let j = 0; j < 10; j++) {
              const angle = (j * tau) / 10 + a.age * 0.73;
              this.draw(
                a.x + Math.cos(angle) * 1.28,
                a.z + Math.sin(angle) * 0.68,
                0.16,
                0.52,
                color,
                0.92 - a.age,
                2,
                0,
                0,
                1.8 * a.age,
              );
            }
        }
        if (a.moving && !airbornePose(a)) {
          const k = (a.stride * 0.5) % 1;
          const bridge = Math.abs(a.z) < BANK + 0.1;
          if (bridge) {
            const foot = Math.floor(a.stride * 0.5);
            if (this.footprints.get(a) !== foot) {
              this.footprints.set(a, foot);
              const bank = Math.sign(a.x) * BRIDGE_X;
              const edge = bank + (foot % 2 ? 1.53 : -1.53);
              const tint = s.arena.mode === 1 ? 0xff6a22 : s.arena.mode === 2 ? 0x99aaff : 0x93edff;
              this.light.ripple(edge, a.z, tint, a.unit!.roleClass === 'tank' ? 0.68 : 0.42);
            }
          }
          this.draw(
            a.x - a.vx * 0.23 * k,
            a.z - a.vz * 0.23 * k,
            0.49 + k * 0.56,
            0.23 + k * 0.33,
            bridge ? 0xb8deff : 0xe3c699,
            (1 - k) * 0.58,
            4,
          );
        }
      }
      if (s.sigils)
        for (const tower of s.towers)
          if (tower.hp > 0 && tower.sealedUntil > s.elapsed) {
            this.draw(tower.x, tower.z, 3.32, 1.69, 0xd8aeff, 0.98, 1, 0, t * 6);
            this.draw(tower.x, tower.z, 0.97, 0.97, 0xedaaff, 0.92, 10, 0, 0, 1.48);
          }
      for (const a of s.towers)
        if (a.hp > 0 && a.hp < a.maxHp * 0.5) {
          for (let i = 0; i < (a.hp < a.maxHp * 0.25 ? 8 : 4); i++) {
            const k = (t * 0.54 + i * 0.237) % 1;
            this.draw(
              a.x + 0.65 * k + 0.17 * Math.sin(t * 3 + i),
              a.z,
              1 + k,
              1.2 + k,
              0x232431,
              0.63 * (1 - k),
              4,
              0,
              0,
              1.9 + k * 1.88,
            );
          }
        }
    }
    // Status markers stay readable with particle motion disabled.
    for (const a of s.units)
      if (a.silence > 0 || a.stun > 0) {
        const silenced = a.silence > 0;
        this.draw(
          a.x,
          a.z,
          0.78,
          0.78,
          silenced ? 0xf2bbff : 0x7cdeff,
          0.97,
          silenced ? 10 : 6,
          0,
          0,
          height(a) + 1.59,
        );
      }
    this.floor.visible = !!this.floor.count;
    if (this.floor.visible) {
      this.floorShapes.needsUpdate = true;
      this.floor.instanceMatrix.needsUpdate = true;
      this.floor.instanceColor!.needsUpdate = true;
    }
    this.mesh.visible = !!this.mesh.count;
    if (this.mesh.count) {
      this.props.needsUpdate = true;
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }
  dispose() {
    this.floor.geometry.dispose();
    this.floor.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}

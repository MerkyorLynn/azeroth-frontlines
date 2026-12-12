import * as T from 'three';
import { Architecture } from './Architecture';
import { Atlas, type Frame } from './Atlas';
import { UNITS } from '../data/units';
import { type Actor, type CombatSim, type Effect, tint } from './CombatSim';
import { WIDTH, DEPTH, BRIDGE_X, BANK, ground, screenX, screenZ, type Point } from './geometry';
import type { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';

const H = WIDTH * 1.5,
  tilt = Math.acos(H / DEPTH),
  C = Math.cos(tilt),
  S = Math.sin(tilt);
const pool = <A>(n: number, fn: () => A) => Array.from({ length: n }, fn);
const altitude = (p: Point) => ('type' in p && p.type !== 'unit' ? 1.86 : 'isFlying' in p && p.isFlying ? 1.9 : 0.74);
function gradient() {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const ctx = c.getContext('2d')!,
    g = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.55, '#ffffffb5');
  g.addColorStop(1, '#ffffff00');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 96, 96);
  return new T.CanvasTexture(c);
}

export class Battlefield3D {
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.OrthographicCamera(-WIDTH / 2, WIDTH / 2, H / 2, -H / 2, 0.1, 100);
  private architecture: Architecture;
  private atlas = new Atlas();
  private plane = new T.PlaneGeometry();
  private ring = new T.RingGeometry(0.89, 1, 40);
  private soft = gradient();
  private observer: ResizeObserver;
  private quad(order: number, map: T.Texture | null = null, geo: T.BufferGeometry = this.plane) {
    const mat = new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: false });
    const m = new T.Mesh(geo, mat);
    m.renderOrder = order;
    m.visible = false;
    this.scene.add(m);
    return m;
  }
  private batch(order: number, map: T.Texture | null = null) {
    const m = new T.InstancedMesh(
      this.plane,
      new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: false }),
      256,
    );
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.renderOrder = order;
    m.count = 0;
    m.frustumCulled = false;
    this.scene.add(m);
    return m;
  }
  private shadows = this.batch(1, this.soft);
  private glows = this.batch(2, this.soft);
  private tracks = this.batch(6);
  private bars = this.batch(7);
  private batches = [this.shadows, this.glows, this.tracks, this.bars];
  private bodies = pool(48, () => this.quad(4, this.soft));
  private rings = pool(24, () => ({ mesh: this.quad(8, null, this.ring), life: 0, radius: 0 }));
  private bolts = pool(40, () => ({
    mesh: this.quad(9, this.soft),
    life: 0,
    x: 0,
    z: 0,
    dx: 0,
    dz: 0,
    w: 0,
    flare: false,
  }));
  private pointer = this.quad(3, null, this.ring);
  private cue = this.quad(2);
  private stamp = new T.Object3D();
  private color = new T.Color();
  private ringIndex = 0;
  private boltIndex = 0;
  private textIndex = 0;
  private floats = pool(32, () => document.createElement('span'));
  private towerHp = pool(6, () => document.createElement('b'));
  selected = false;
  constructor(
    private host: HTMLElement,
    private sim: CombatSim,
    audio: SymphonicAudioEngine,
    announce: (text: string, color: string) => void,
  ) {
    this.renderer = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
    this.atlas.warm(this.renderer, new Set(sim.queues.flat().map((id) => UNITS[id].kit)));
    this.camera.position.set(0, 40 * C, 40 * S);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.architecture = new Architecture(this.scene, sim);
    this.host.append(this.renderer.domElement, ...this.towerHp, ...this.floats);
    for (const el of this.floats) el.className = 'floating';
    this.towerHp.forEach((el, i) => {
      const tower = sim.towers[i];
      el.className = 'tower-life ' + (tower.side ? 'foe' : '');
      el.style.left = screenX(tower.x) * 100 + '%';
      el.style.top = (screenZ(tower.z) - (tower.type === 'king' ? 0.101 : 0.083)) * 100 + '%';
    });
    this.shadows.material.opacity = 0.71;
    this.glows.material.blending = T.AdditiveBlending;
    this.cue.position.set(0, 0, -(DEPTH * 0.5 - BANK) / 2);
    this.cue.scale.set(WIDTH, DEPTH * 0.5 + BANK, 1);
    this.cue.rotation.x = -Math.PI / 2;
    this.cue.material.opacity = 0.24;
    this.cue.material.color.set('#500423');
    this.pointer.rotation.x = -Math.PI / 2;
    const resize = () => {
      const w = host.clientWidth,
        h = host.clientHeight;
      const dpr = Math.min(window.devicePixelRatio, 1024 / Math.max(1, w), 2);
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      this.architecture.scale((dpr * w) / 470);
    };
    this.observer = new ResizeObserver(resize);
    this.observer.observe(host);
    resize();
    sim.onWeapon = (u) => audio.weapon(u);
    sim.onFx = (e) => {
      if (e.kind === 'banner' || e.kind === 'flare') announce(e.text!, e.color);
      if (e.kind === 'flare') {
        audio.duckBgm(0.14, 2100);
        audio.play('xiu2.mp3');
        audio.play('gu.mp3');
      }
      this.fx(e);
    };
  }
  ground(x: number, y: number) {
    const box = this.host.getBoundingClientRect();
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)
      return ground((x - box.left) / box.width, (y - box.top) / box.height);
  }
  hover(x?: number, y?: number) {
    const p = x == null ? undefined : this.ground(x, y!);
    this.pointer.visible = !!p;
    if (p) {
      this.pointer.position.set(p.x, 0, p.z);
      this.pointer.material.color.set(this.sim.canDeploy(0, p.x, p.z) ? '#6cffb0' : '#ff7056');
    }
  }
  private fx(e: Effect) {
    const a = e.from,
      b = e.to ?? a;
    if (e.kind === 'banner') return;
    if (e.kind === 'hit' || e.kind === 'heal') {
      const el = this.floats[this.textIndex++ % this.floats.length];
      el.textContent = e.text!;
      el.style.color = e.color;
      el.style.left = screenX(b.x) * 100 + '%';
      el.style.top = (screenZ(b.z) - altitude(b) / H - 0.03) * 100 + '%';
      for (const anim of el.getAnimations()) anim.cancel();
      el.animate(
        [
          { transform: 'translate(-50%,-30%)', opacity: 1 },
          { transform: 'translate(-50%,-185%)', opacity: 0 },
        ],
        680,
      );
      if (e.kind === 'hit') return;
    }
    if (e.kind === 'ring') {
      const r = this.rings[this.ringIndex++ % this.rings.length];
      r.life = 0.44;
      r.radius = e.size ?? 1;
      r.mesh.visible = true;
      r.mesh.material.color.set(e.color);
      r.mesh.rotation.x = -Math.PI / 2;
      r.mesh.position.set(a.x, 0.08, a.z);
      if (r.radius > 1.25) this.architecture.flash(a, e.color, 1.6 * r.radius);
      return;
    }
    const bolt = this.bolts[this.boltIndex++ % this.bolts.length];
    bolt.flare = e.kind === 'flare';
    bolt.life = bolt.flare ? 1.35 : 0.24;
    bolt.x = a.x;
    bolt.z = a.z - altitude(a) / C;
    bolt.dx = b.x - a.x;
    bolt.dz = bolt.flare ? -16 : b.z - altitude(b) / C - bolt.z;
    bolt.w = bolt.flare ? 0.72 : (e.size ?? 5) * 0.065;
    bolt.mesh.visible = true;
    bolt.mesh.material.color.set(e.color).multiplyScalar(2);
    bolt.mesh.material.blending = T.AdditiveBlending;
    this.architecture.flash(b, e.color, bolt.flare ? 6 : 2.7, bolt.flare ? 1.6 : 0.72);
  }
  private imprint(m: T.InstancedMesh, x: number, z: number, w: number, h: number, ink: number, angle = 0) {
    if (m.count >= m.instanceMatrix.count) return;
    const obj = this.stamp;
    obj.rotation.set(-Math.PI / 2 + tilt, 0, angle);
    obj.position.set(x, 0, z);
    obj.scale.set(w, h, 1);
    obj.updateMatrix();
    m.setMatrixAt(m.count, obj.matrix);
    m.setColorAt(m.count++, this.color.setHex(ink));
  }
  private body(a: Actor, i: number, t: number) {
    if (!this.bodies[i]) this.bodies.push(this.quad(4, this.soft));
    const m = this.bodies[i],
      u = a.unit,
      king = a.type === 'king';
    let cell: Frame | undefined,
      w = 0,
      alt = 0,
      mirror = false;
    if (u) {
      const { sheet, row } = this.atlas.cell(u.kit, a.right);
      const frame =
        a.swing > 0
          ? Math.min(sheet.cols - 1, Math.floor((1 - a.swing / 0.45) * sheet.cols))
          : a.moving && sheet.cols !== 6
            ? Math.floor(t * 7) % 2
            : 0;
      cell = this.atlas.get(sheet.name, row * sheet.cols + frame);
      mirror = sheet.facesRight !== a.right;
      w = (a.boss ? 3.05 : u.isApex ? 2.73 : u.roleClass === 'tank' ? 2.47 : 2.23) * (a.summonName ? 0.79 : 1);
      const fly = a.isFlying,
        bridge = Math.abs(a.z) < BANK + 0.35 && Math.abs(Math.abs(a.x) - BRIDGE_X) < 1.35;
      alt = fly
        ? 1.22 + 0.11 * Math.sin(5.6 * t + i)
        : (bridge ? 0.13 : 0) + (a.moving ? 0.08 * Math.abs(Math.sin(t * 9)) : 0.02);
      const top = a.z - (alt + 0.9 * w) / C;
      this.imprint(this.tracks, a.x, top, 1.52, 0.16, 0x230f16);
      const fill = (1.42 * a.hp) / a.maxHp;
      this.imprint(this.bars, a.x + (fill - 1.42) / 2, top, fill, 0.092, a.side ? 0xff624d : 0x74ff97);
      if (a.shield > 0 || a.invulnerable > 0) this.imprint(this.bars, a.x, top - 0.135, 1.42, 0.065, 0x92ebff);
      if (fly || a.invulnerable > 0) this.imprint(this.glows, a.x, top + 1.14, w * 1.14, w, fly ? 0x3f98be : 0xffc84d);
      if (a.charged && a.moving) {
        for (let j = -1; j <= 1; j++)
          this.imprint(this.glows, a.x + j * 0.29, a.z + (a.side ? -1 : 1) * 0.69, 0.14, 2.85, 0xffd986);
      }
    } else {
      const row = this.sim.factions[a.side] === 'horde' ? 0 : 1;
      cell =
        a.side === 0 && a.hp > 0
          ? (this.atlas.get('towersNorth', row * 2 + (king ? 0 : 1)) ?? this.atlas.get('towers', row * 3 + (king ? 0 : 1)))
          : this.atlas.get('towers', row * 3 + (!a.hp ? 2 : king ? 0 : 1));
      w = !a.hp ? 3 : king ? 3.66 : 3.24;
      const life = this.towerHp[i],
        label = (king && !a.active ? '♛ ' : '') + Math.ceil(a.hp);
      if (life.textContent !== label) {
        life.hidden = !a.hp;
        life.textContent = label;
      }
      if (a.swing > 0 && a.hp > 0) {
        const pulse = Math.sin((Math.PI * a.swing) / 0.2);
        alt = -0.19 * pulse;
        this.imprint(this.glows, a.x, a.z - 2.14, 1.18 * pulse, 1.18 * pulse, 0xffb743);
      }
    }
    this.imprint(this.shadows, a.x, a.z + 0.06, w * (a.isFlying ? 0.81 : 0.96), u ? 0.78 : 1.41, 0x08091a);
    m.visible = true;
    m.material.map = cell?.texture ?? this.soft;
    m.geometry = cell?.geometry ?? this.plane;
    if (!cell) m.material.color.set(tint(this.sim.factions[a.side]));
    else m.material.color.setRGB(a.flash > 0 ? 2.5 : 1, a.flash > 0 ? 2 : 1, a.flash > 0 ? 1.65 : 1);
    m.material.opacity = a.stealth > 0 ? 0.3 : a.summonName === '镜像' ? 0.58 : a.summonName ? 0.82 : 1;
    m.quaternion.copy(this.camera.quaternion);
    m.scale.set(mirror ? -w : w, w, 1);
    m.position.set(a.x, 0, a.z);
    m.translateY(alt + w * (u ? 0.38 : a.hp ? 0.255 : 0.18));
    m.renderOrder = 4 + a.z * 0.02 + (a.isFlying ? 0.67 : 0);
  }
  render(t: number, dt: number) {
    this.architecture.animate(t, dt);
    this.cue.visible = this.selected;
    for (const batch of this.batches) batch.count = 0;
    let index = 0;
    for (const a of this.sim.towers) this.body(a, index++, t);
    for (const a of this.sim.units) if (a.hp > 0) this.body(a, index++, t);
    for (; index < this.bodies.length; index++) this.bodies[index].visible = false;
    for (const r of this.rings)
      if (r.life > 0) {
        r.life -= dt;
        r.mesh.visible = r.life > 0;
        r.mesh.material.opacity = Math.max(0, r.life * 1.85);
        r.mesh.scale.setScalar(r.radius * (1 - r.life * 1.9));
      }
    for (const b of this.bolts)
      if (b.life > 0) {
        b.life -= dt;
        b.mesh.visible = b.life > 0;
        const progress = 1 - b.life / (b.flare ? 1.35 : 0.24);
        const k = b.flare ? Math.min(1, progress * 1.7) : progress;
        b.mesh.position.set(b.x + b.dx * k, 0, b.z + b.dz * k - 0.32 * Math.sin(Math.PI * k));
        b.mesh.rotation.set(-Math.PI / 2 + tilt, 0, Math.atan2(-C * b.dz, b.dx));
        b.mesh.scale.set(b.flare ? 6 : 1.55, b.w, 1);
        b.mesh.material.opacity = Math.min(1, b.life * 8);
        if (b.flare) {
          this.imprint(this.glows, b.mesh.position.x, b.mesh.position.z, 1.4, 1.4, 0xffeda4);
          if (k === 1 && progress - dt / 1.35 < 1 / 1.7) {
            const from = { x: b.x, z: b.z + b.dz };
            this.fx({ kind: 'ring', from, color: '#ffce4d', size: 5.4 });
            this.fx({ kind: 'ring', from, color: '#fff6ba', size: 3.4 });
          }
        }
      }
    for (const batch of this.batches)
      if (batch.count) {
        batch.instanceMatrix.needsUpdate = true;
        if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
      }
    this.renderer.render(this.scene, this.camera);
  }
  sync() {
    this.architecture.sync();
  }
  snapshot() {
    const gl = this.renderer.getContext();
    return {
      ...this.architecture.snapshot(),
      webgl2: gl instanceof WebGL2RenderingContext,
      drawCalls: this.renderer.info.render.calls,
      points: this.renderer.info.render.points,
      towerCells: this.sim.towers.map(
        (a) => (this.sim.factions[a.side] === 'horde' ? 0 : 3) + (!a.hp ? 2 : a.type === 'king' ? 0 : 1),
      ),
    };
  }
  dispose() {
    this.sim.onFx = undefined;
    this.sim.onWeapon = undefined;
    this.observer.disconnect();
    this.architecture.dispose();
    this.atlas.dispose();
    for (const o of this.scene.children)
      if (o instanceof T.Mesh && o.material instanceof T.MeshBasicMaterial) {
        o.material.dispose();
        if (o instanceof T.InstancedMesh) o.dispose();
      }
    this.soft.dispose();
    this.plane.dispose();
    this.ring.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    for (const el of [...this.towerHp, ...this.floats]) el.remove();
  }
}

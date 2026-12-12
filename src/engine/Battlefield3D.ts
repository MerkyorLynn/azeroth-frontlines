import * as T from 'three';
import { Architecture } from './Architecture';
import { Atlas, type Frame } from './Atlas';
import { UNITS } from '../data/units';
import { type Actor, type CombatSim, type Effect, tint } from './CombatSim';
import { WIDTH, DEPTH, BRIDGE_X, BANK, clamp, ground, screenX, screenZ, type Point } from './geometry';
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
        audio.play('zhong.mp3');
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
      sx = 1,
      sy = 1,
      rollZ = 0,
      offX = 0,
      offZ = 0,
      flip = 1;
    if (u) {
      const { sheet, row } = this.atlas.cell(u.kit, a.right);
      const walkCols = sheet.walkCols ?? 0;
      let frame = 0;
      if (a.swing > 0) {
        const sp = clamp(1 - a.swing / 0.45, 0, 0.999);
        if (walkCols > 0) {
          const atkCols = sheet.cols - walkCols;
          frame = walkCols + Math.min(atkCols - 1, Math.floor(sp * atkCols));
        } else if (sheet.cols === 9) {
          frame = 3 + Math.min(5, Math.floor(sp * 6));
        } else if (sheet.cols === 6) {
          frame = 1 + Math.min(4, Math.floor(sp * 5));
        } else {
          frame = 1 + Math.min(sheet.cols - 2, Math.floor(sp * (sheet.cols - 0.8)));
        }
      } else if (a.moving) {
        const stepIdx = Math.floor(a.stride);
        if (walkCols === 4) frame = stepIdx % 4;
        else if (walkCols === 3) frame = [0, 1, 2, 1][stepIdx % 4];
        else if (sheet.cols === 9) frame = [0, 3, 0, 8][stepIdx % 4];
        else if (sheet.cols === 6) frame = [0, 1, 0, 5][stepIdx % 4];
        else frame = stepIdx % 2;
      }
      cell = this.atlas.get(sheet.name, row * sheet.cols + frame);
      const rawFlip = sheet.facesRight ? a.turn : -a.turn;
      flip = (rawFlip >= 0 ? 1 : -1) * Math.max(0.24, Math.abs(rawFlip));
      w = (a.boss ? 3.05 : u.isApex ? 2.73 : u.roleClass === 'tank' ? 2.47 : 2.23) * (a.summonName ? 0.79 : 1);
      const fly = a.isFlying,
        heavy = u.roleClass === 'tank' || u.archetype === 'siege',
        bridge = Math.abs(a.z) < BANK + 0.35 && Math.abs(Math.abs(a.x) - BRIDGE_X) < 1.35;
      // 1) Clash Royale parabolic deployment drop-in & landing squash-rebound
      let dropAlt = 0;
      if (a.age < 0.26) {
        if (a.age < 0.14) {
          const k = 1 - a.age / 0.14;
          dropAlt = 0.95 * k * k;
          sx *= 0.91;
          sy *= 1.1;
        } else {
          const q = (a.age - 0.14) / 0.12,
            sq = Math.sin(q * Math.PI) * (1 - 0.3 * q);
          sx *= 1 + 0.18 * sq;
          sy *= 1 - 0.15 * sq;
        }
      }
      // 2) Distance-driven Clash Royale walk bounce, squash-stretch & miniature waddle tilt
      if (fly) {
        alt = 1.22 + 0.13 * Math.sin(5.6 * t + i) + dropAlt;
        rollZ = clamp(-a.vx * 0.045, -0.11, 0.11) + 0.03 * Math.sin(4.2 * t + i);
      } else if (a.moving) {
        const phase = a.stride * Math.PI,
          hop = Math.abs(Math.sin(phase)),
          gait = hop * 2 - 1;
        alt = (bridge ? 0.13 : 0) + (heavy ? 0.088 : 0.138) * hop + dropAlt;
        sy *= 1 + (heavy ? 0.042 : 0.058) * gait;
        sx *= 1 - (heavy ? 0.032 : 0.044) * gait;
        rollZ = Math.sin(phase) * (heavy ? 0.052 : 0.08) + clamp(-a.vx * 0.03, -0.075, 0.075);
      } else {
        const breath = Math.sin(t * 3.4 + i * 1.7);
        alt = (bridge ? 0.13 : 0) + 0.02 + dropAlt;
        sy *= 1 + 0.02 * breath;
        sx *= 1 - 0.014 * breath;
      }
      // 3) Attack wind-up, physical melee lunge, ranged/magic cast recoil
      if (a.swing > 0) {
        const sp = clamp(1 - a.swing / 0.45, 0, 1);
        if (u.attackRange < 2.2) {
          const thrust =
            sp < 0.22
              ? -0.11 * (sp / 0.22)
              : sp < 0.62
                ? 0.34 * Math.sin(((sp - 0.22) / 0.4) * Math.PI)
                : 0;
          offX += a.lungeX * thrust;
          offZ += a.lungeZ * thrust;
          if (sp >= 0.2 && sp < 0.58) {
            sx *= 1.09;
            sy *= 0.94;
            rollZ += (a.right ? -1 : 1) * 0.085 * Math.sin(((sp - 0.2) / 0.38) * Math.PI);
          }
        } else {
          if (sp < 0.3) {
            sy *= 1 + 0.065 * Math.sin((sp / 0.3) * Math.PI * 0.5);
            alt += 0.05 * (sp / 0.3);
          } else {
            const kick = -0.15 * Math.sin(((sp - 0.3) / 0.7) * Math.PI);
            offX += a.lungeX * kick;
            offZ += a.lungeZ * kick;
          }
        }
      }
      // 4) Hit impact squash & shudder
      if (a.flash > 0) {
        const fn = clamp(a.flash / 0.14, 0, 1);
        sx *= 1 + 0.1 * fn;
        sy *= 1 - 0.075 * fn;
        offX += Math.sin(fn * Math.PI * 3) * 0.055;
      }
      const px = a.x + offX,
        pz = a.z + offZ;
      const top = pz - (alt + 0.9 * w * sy) / C;
      this.imprint(this.tracks, px, top, 1.52, 0.16, 0x230f16);
      const fill = (1.42 * a.hp) / a.maxHp;
      this.imprint(this.bars, px + (fill - 1.42) / 2, top, fill, 0.092, a.side ? 0xff624d : 0x74ff97);
      if (a.shield > 0 || a.invulnerable > 0) this.imprint(this.bars, px, top - 0.135, 1.42, 0.065, 0x92ebff);
      if (fly || a.invulnerable > 0) this.imprint(this.glows, px, top + 1.14, w * 1.14, w, fly ? 0x3f98be : 0xffc84d);
      if (a.charged && a.moving) {
        for (let j = -1; j <= 1; j++)
          this.imprint(this.glows, px + j * 0.29, pz + (a.side ? -1 : 1) * 0.69, 0.14, 2.85, 0xffd986);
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
    const shadowShrink = u ? 1 / (1 + 0.26 * Math.max(0, alt)) : 1;
    this.imprint(
      this.shadows,
      a.x + offX * 0.6,
      a.z + offZ * 0.6 + 0.06,
      w * (a.isFlying ? 0.78 : 0.96) * shadowShrink,
      (u ? 0.78 : 1.41) * shadowShrink,
      0x08091a,
    );
    m.visible = true;
    m.material.map = cell?.texture ?? this.soft;
    m.geometry = cell?.geometry ?? this.plane;
    if (!cell) m.material.color.set(tint(this.sim.factions[a.side]));
    else m.material.color.setRGB(a.flash > 0 ? 2.5 : 1, a.flash > 0 ? 2 : 1, a.flash > 0 ? 1.65 : 1);
    m.material.opacity = a.stealth > 0 ? 0.3 : a.summonName === '镜像' ? 0.58 : a.summonName ? 0.82 : 1;
    m.quaternion.copy(this.camera.quaternion);
    if (rollZ) m.rotateZ(rollZ);
    m.scale.set(flip * w * sx, w * sy, 1);
    m.position.set(a.x + offX, 0, a.z + offZ);
    m.translateY(alt + w * sy * (u ? 0.38 : a.hp ? 0.255 : 0.18));
    m.renderOrder = 4 + (a.z + offZ) * 0.02 + (a.isFlying ? 0.67 : 0);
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

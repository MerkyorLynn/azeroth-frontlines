import { drawOrder } from './DrawOrder';
import { motionVersion } from '../data/motionLayout';
import { CombatReadouts } from './CombatReadouts';
import { artId, airbornePose, wingPhase, recovery, riderOffset, motionSample } from './motion';
import * as T from 'three';
import { CombatEffects } from './CombatEffects';
import { Troops } from './Troops';
import { Architecture } from './Architecture';
import { Atlas, type Frame } from './Atlas';
import { Actor, type CombatSim, type Effect, tint } from './CombatSim';
import { WIDTH, DEPTH, BRIDGE_X, BANK, clamp, ground, screenX, screenZ } from './geometry';
import type { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';

const H = WIDTH * 1.5,
  tilt = Math.acos(H / DEPTH),
  C = Math.cos(tilt),
  S = Math.sin(tilt);
const gait3 = [0, 1, 2, 1], gait9 = [0, 3, 0, 8], gait6 = [0, 1, 0, 5];
const pool = <A>(n: number, fn: () => A) => Array.from({ length: n }, fn);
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
  private troops: Troops;
  private sorted: Actor[] = [];
  private readonly tails = pool(24, () => ({ unit: undefined as Actor | undefined, age: 0 }));
  private tailCursor = 0;
  private tailCount = 0;
  private motionEnabled = matchMedia('(prefers-reduced-motion:no-preference)');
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
  private batch(order: number, map: T.Texture | null = null, capacity = 256) {
    const m = new T.InstancedMesh(
      this.plane,
      new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: false }),
      capacity,
    );
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.renderOrder = order;
    m.count = 0;
    m.frustumCulled = false;
    this.scene.add(m);
    return m;
  }
  // One batch per facing plus an independent row for friendly ruins, which
  // use the south-facing sheet. Reuse Atlas's half-texel inset at every size.
  private towerBatch(order: number) {
    const mesh = this.batch(order);
    const rect = new T.InstancedBufferAttribute(new Float32Array(3 * 4), 4);
    mesh.geometry = new T.PlaneGeometry();
    mesh.geometry.setAttribute('tile', rect);
    mesh.material.onBeforeCompile = (shader) => {
      shader.vertexShader = 'attribute vec4 tile;\n' + shader.vertexShader.replace(
        '#include <uv_vertex>', '#include <uv_vertex>\n vMapUv = mix(tile.xy,tile.zw,uv);',
      );
    };
    return { mesh, rect };
  }
  private readonly forts = [this.towerBatch(4.2), this.towerBatch(3.8), this.towerBatch(4.19)];
  private shadows = this.batch(1, this.soft);
  private glows = this.batch(2, this.soft);
  // Identical material and blend state. Reserve a prefix for all tracks,
  // so interleaving unit updates never puts a track above another HP fill.
  private readonly barUnits = 256;
  private bars = this.batch(7, null, this.barUnits * 3);
  private batches = [this.shadows, this.glows, this.bars, ...this.forts.map(f => f.mesh)];
  private bodies = pool(48, () => this.quad(4, this.soft));
  private effects: CombatEffects;
  private pointer = this.quad(3, null, this.ring);
  private cue = this.quad(2);
  private stamp = new T.Object3D();
  private color = new T.Color();
  private labels = new CombatReadouts();
  private readonly towerState = pool(6, () => ({ hp: -1, seal: 0, dormant: false }));
  private towerHp = pool(6, () => document.createElement('b'));
  private storm?: ReturnType<typeof import('../ui/StormControls').controls>;
  private disposed = false;
  private cancelMount?: () => void;
  selected = false;
  constructor(
    private host: HTMLElement,
    private sim: CombatSim,
    audio: SymphonicAudioEngine,
    announce: (text: string, color: string) => void,
    preload = sim.queues.flat(),
  ) {
    this.renderer = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
    this.troops = new Troops(this.scene, preload, sim.motionRoster, sim.store.data.origins);
    this.camera.position.set(0, 40 * C, 40 * S);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.architecture = new Architecture(this.scene, sim);
    this.effects = new CombatEffects(this.scene, tilt, C, this.architecture,sim.store.data.origins,audio,this.troops.lights);
    this.host.append(this.renderer.domElement, ...this.towerHp, ...this.labels.elements);
    this.towerHp.forEach((el, i) => {
      const tower = sim.towers[i];
      el.className = 'tower-life' + (tower.side ? ' foe' : '') + (tower.type === 'king' ? ' keep' : '');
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
      if (this.disposed) return;
      const w = host.clientWidth,
        h = host.clientHeight;
      this.labels.resize(w, h);
      const dpr = Math.min(window.devicePixelRatio, 1024 / Math.max(1, w), 2);
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      this.architecture.scale((dpr * w) / 470);
    };
    this.observer = new ResizeObserver(resize);
    this.observer.observe(host);
    resize();
    // Never even read the WebGPU getter on touch devices or embedded browsers.
    const eligible = () => isSecureContext && innerWidth >= 900 && !navigator.maxTouchPoints
      && !matchMedia('(pointer: coarse), (any-pointer: coarse)').matches
      && !/Android|iPhone|iPad|iPod|Mobile|MicroMessenger/i.test(navigator.userAgent)
      && !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (host.id === 'field' || [136,144,145,244,151,251].includes(Number(host.closest<HTMLElement>('.showcase-body')?.dataset.hero))) {
      const mount = () => {
        if (this.disposed || !eligible()) return;
        window.removeEventListener('resize',mount);
        const gpu=navigator.gpu;
        if (gpu) void import('../ui/StormControls').then(({controls}) => {
          if (!this.disposed && eligible()) this.storm=controls(
            host,gpu,this.renderer.domElement,this.camera,sim,eligible,
            () => this.troops.stageReady && this.architecture.textureReady,
            () => {
              // A flare can deploy the very first units. Compile the instanced
              // sprite and impact programs before that draw, without a dummy frame.
              for (const batch of this.scene.children) {
                if (batch instanceof T.InstancedMesh && batch.material instanceof T.ShaderMaterial)
                  this.renderer.compile(batch, this.camera, this.scene);
              }
            },
          );
        }).catch(()=>{}); // Optional enhancement. A chunk failure must not interrupt combat.
      };
      if (innerWidth<900 && !navigator.maxTouchPoints && !/Mobile|MicroMessenger|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
        window.addEventListener('resize',mount);
        this.cancelMount=()=>window.removeEventListener('resize',mount);
      } else mount();
    }
    sim.onRiverImpact = (kind, source) => {
      if (this.architecture.impact(kind, source)) this.storm?.water(kind, source);
    };
    sim.onFx = (e) => {
      if (e.kind === 'banner' || e.kind === 'flare') announce(e.text!, e.color);
      if (e.kind === 'flare') {
        audio.duckBgm(0.14, 2100);
      }
      this.fx(e);
      if (e.signature) this.storm?.cast(e);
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
      b = e.signature ? a : (e.to ?? a);
    if (e.kind === 'banner') return;
    if (e.kind === 'ring' && a instanceof Actor && a.unit && a.hp <= 0 && this.motionEnabled.matches) {
      const dead = a;
      let tracked = false;
      for (const tail of this.tails) if (tail.unit === dead) { tracked = true; break; }
      if (!tracked) {
        const fx = this.tails[this.tailCursor++ % this.tails.length];
        fx.unit = dead;
        fx.age = 0;
      }
    }
    if (e.kind === 'hit') this.effects.emit(e);
    if (e.kind === 'hit' || e.kind === 'heal') {
      this.labels.show(this.sim, e, b, this.motionEnabled.matches);
      if (e.kind === 'hit') return;
    }
    this.effects.emit(e);
  }
  private imprint(m: T.InstancedMesh, x: number, z: number, w: number, h: number, ink: number, angle = 0, slot = m.count) {
    if (slot >= m.instanceMatrix.count) return;
    const obj = this.stamp;
    obj.rotation.set(-Math.PI / 2 + tilt, 0, angle);
    obj.position.set(x, 0, z);
    obj.scale.set(w, h, 1);
    obj.updateMatrix();
    m.setMatrixAt(slot, obj.matrix);
    m.setColorAt(slot, this.color.setHex(ink));
    if (slot === m.count) m.count++;
  }
  private body(a: Actor, i: number) {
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
    const animated = u && this.troops.has(artId(a));
    if (u) {
      const { sheet, row } = this.atlas.cell(u.kit, a.right);
      const walkCols = sheet.walkCols ?? 0;
      let frame = 0;
      if (a.swing > 0) {
        const sp = 0.48 + 0.519 * recovery(a);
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
        else if (walkCols === 3) frame = gait3[stepIdx % 4];
        else if (sheet.cols === 9) frame = gait9[stepIdx % 4];
        else if (sheet.cols === 6) frame = gait6[stepIdx % 4];
        else frame = 0;
      }
      if (!animated) cell = this.atlas.get(sheet.name, row * sheet.cols + frame);
      const rawFlip = animated || sheet.facesRight ? a.turn : -a.turn;
      // Briefly narrow the projected silhouette while the hips pivot through the turn.
      flip = (rawFlip >= 0 ? 1 : -1) * (0.43 + 0.57 * Math.abs(rawFlip));
      w =
        (a.boss ? 3.05 : u.isApex ? 2.73 : u.roleClass === 'tank' ? 2.47 : 2.23) *
        (a.summonName === '水元素' ? 1.06 : a.summonName ? 0.79 : a.demonTime > 0 ? 1.14 : 1);
      const fly = airbornePose(a),
        heavy = u.roleClass === 'tank' || u.archetype === 'siege',
        bridge =
          clamp((BANK + 0.55 - Math.abs(a.z)) * 2, 0, 1) * clamp((1.7 - Math.abs(Math.abs(a.x) - BRIDGE_X)) * 3, 0, 1);
      // 1) Clash Royale parabolic deployment drop-in & landing squash-rebound
      let dropAlt = 0;
      if (a.age < 0.26) {
        if (a.age < 0.14) {
          const k = 1 - a.age / 0.14;
          dropAlt = 0.95 * k * k;
          sx *= 1 - 0.072 * k;
          sy *= 1 + 0.09 * k;
        } else {
          const q = (a.age - 0.14) / 0.12,
            sq = Math.sin(q * Math.PI) * (1 - 0.3 * q);
          sx *= 1 + 0.1 * sq;
          sy *= 1 - 0.084 * sq;
        }
      }
      // 2) Distance-driven Clash Royale walk bounce, squash-stretch & miniature waddle tilt
      if (fly) {
        const wing = wingPhase(a);
        alt = (a.isFlying ? 1.22 : 0.31) + 0.1 * Math.sin(wing - 0.47) + dropAlt;
        if (animated) alt -= (w * sy * riderOffset(u.id, motionSample(a))) / 192;
        rollZ = clamp(-a.vx * 0.05, -0.13, 0.13) + 0.025 * Math.sin(wing * 0.5);
      } else if (animated && motionVersion(artId(a)) !== 'v18') {
        // Contact, weight transfer and counter-swing are painted into these
        // frames. Pin the feet and avoid applying a second whole-card tilt.
        alt = 0.13 * bridge + 0.02 + dropAlt;
      } else {
        // Two planted beats per stride. Ease out the lean on stopping, without
        // resetting the travelled distance or using array indices as clocks.
        const phase = a.stride * Math.PI * 0.5;
        const weight = a.gait * (1 - a.windup);
        const breath = Math.sin(a.age * 3.25 + a.gaitSeed) * (1 - weight);
        const impact = Math.cos(phase * 2) * weight;
        alt = 0.13 * bridge + 0.02 + dropAlt + weight * (heavy ? 0.024 : 0.038) * Math.abs(Math.sin(phase));
        sy *= 1 + 0.015 * breath - 0.019 * impact;
        sx *= 1 - 0.009 * breath + 0.013 * impact;
        rollZ =
          Math.sin(phase) * weight * (heavy ? 0.028 : 0.044) +
          clamp(-a.vx * 0.035, -0.085, 0.085) +
          (a.right ? -1 : 1) * (1 - Math.abs(a.turn)) * 0.09;
      }
      // Drive weight transfer and recoil from the same release clock as the artwork.
      const melee = !u.projectileKind && u.id !== 147;
      if (a.windup > 0) {
        const p = a.windup * a.windup;
        const draw = melee ? -0.12 : -0.045;
        offX += a.lungeX * draw * p;
        offZ += a.lungeZ * draw * p;
        rollZ += (a.right ? 1 : -1) * p * (melee ? 0.059 : 0.036);
        sy *= 1 + (melee ? -0.035 : 0.036) * p;
      } else if (a.swing > 0) {
        const sp = recovery(a);
        const crest = Math.cos(sp * Math.PI * 0.76) * (1 - sp) ** 2;
        const distance = melee ? (heavy ? 0.32 : 0.26) * crest : -0.17 * Math.sin(Math.PI * sp ** 0.63) * (1 - sp);
        offX += a.lungeX * distance;
        offZ += a.lungeZ * distance;
        sx *= 1 + 0.054 * crest;
        sy *= 1 - (melee ? 0.047 : 0.021) * crest;
        rollZ += (a.right ? -1 : 1) * (melee ? 0.083 : -0.047) * crest;
      }
      if (a.flash > 0) {
        const q = clamp(1 - a.flash / 0.14, 0, 1);
        const jolt = (heavy ? 0.095 : 0.17) * Math.sin(Math.PI * q ** 0.68) * (1 - q);
        const recoil = (1 - q) ** 2;
        sx *= 1 + 0.056 * recoil;
        sy *= 1 - 0.04 * recoil;
        offX += a.hitX * jolt;
        offZ += a.hitZ * jolt;
        rollZ -= a.hitX * jolt * 0.67;
      }
      const px = a.x + offX,
        pz = a.z + offZ;
      const top = a.z - ((fly ? 1.26 : 0.13 * bridge) + 0.91 * w) / C;
      const track = i - this.sim.towers.length;
      if (track < this.barUnits) {
        this.imprint(this.bars, px, top, 1.52, 0.16, 0x230f16, 0, track);
        const fill = (1.42 * a.hp) / a.maxHp;
        this.imprint(this.bars, px + (fill - 1.42) / 2, top, fill, 0.092, a.side ? 0xff624d : 0x74ff97);
        if (a.shield > 0 || a.invulnerable > 0) this.imprint(this.bars, px, top - 0.135, 1.42, 0.065, 0x92ebff);
      }
      if (fly || a.invulnerable > 0) this.imprint(this.glows, px, top + 1.14, w * 1.14, w, fly ? 0x3f98be : 0xffc84d);
      if (a.rushUntil > this.sim.elapsed) {
        this.imprint(this.glows, px, pz, w, 0.64, a.side ? 0xff592c : 0x4affd4);
      }
      if ((a.charged || a.rushUntil > this.sim.elapsed) && a.moving) {
        for (let j = -1; j <= 1; j++)
          this.imprint(this.glows, px + j * 0.29, pz + (a.side ? -1 : 1) * 0.69, 0.14, 2.85, 0xffd986);
      }
    } else {
      const row = this.sim.bannerFaction(a.side) === 'horde' ? 0 : 1;
      cell =
        a.side === 0 && a.hp > 0
          ? (this.atlas.get('towersNorth', row * 2 + (king ? 0 : 1)) ??
            this.atlas.get('towers', row * 3 + (king ? 0 : 1)))
          : this.atlas.get('towers', row * 3 + (!a.hp ? 2 : king ? 0 : 1));
      w = !a.hp ? 3 : king ? 3.66 : 3.24;
      const previous = this.towerState[i], hp = Math.ceil(a.hp);
      const seal = Math.max(0, Math.ceil(a.sealedUntil - this.sim.elapsed)), dormant = king && !a.active;
      if (previous.hp !== hp || previous.seal !== seal || previous.dormant !== dormant) {
        const life = this.towerHp[i];
        if (!!previous.seal !== !!seal) life.classList.toggle('sealed', seal > 0);
        if (life.hidden !== !a.hp) life.hidden = !a.hp;
        life.textContent = (seal > 0 ? '封 ' + seal + 's · ' : dormant ? '♛ ' : '') + hp;
        previous.hp = hp;
        previous.seal = seal;
        previous.dormant = dormant;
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
    if (!cell) m.material.color.set(tint(this.sim.bannerFaction(a.side)));
    else m.material.color.setRGB(a.flash > 0 ? 2.5 : 1, a.flash > 0 ? 2 : 1, a.flash > 0 ? 1.65 : 1);
    m.material.opacity = a.stealth > 0 ? 0.3 : a.summonName === '镜像' ? 0.58 : a.summonName ? 0.82 : 1;
    m.quaternion.copy(this.camera.quaternion);
    if (rollZ) m.rotateZ(rollZ);
    m.scale.set(flip * w * sx, w * sy, 1);
    m.position.set(a.x + offX, 0, a.z + offZ);
    m.translateY(alt + w * sy * (u ? (animated ? 78.5 / 192 : 0.38) : a.hp ? 0.255 : 0.18));
    if (!u && cell) {
      const { mesh, rect } = this.forts[a.side === 0 && a.hp <= 0 ? 2 : a.side];
      const slot = mesh.count++, uv = cell.geometry.attributes.uv;
      rect.setXYZW(slot,uv.getX(2),uv.getY(2),uv.getX(1),uv.getY(1));
      mesh.material.map = cell.texture;
      m.updateMatrix();
      mesh.setMatrixAt(slot,m.matrix);
      mesh.setColorAt(slot,m.material.color);
      m.visible = false;
    } else if (u && this.troops.append(a, m, m.material.opacity)) m.visible = false;
    m.renderOrder = 4 + (a.z + offZ) * 0.02 + (a.isFlying ? 0.67 : 0);
  }
  private departures(dt: number) {
    this.tailCount = 0;
    for (const fx of this.tails) {
      const a = fx.unit;
      if (!a) continue;
      const heavy = a.unit!.roleClass === 'tank';
      const q = (fx.age += dt) / (heavy ? 0.4 : 0.33);
      if (q >= 1 || a.hp > 0 || !this.motionEnabled.matches) {
        fx.unit = undefined;
        continue;
      }
      const fall = airbornePose(a) ? (a.isFlying ? 1.18 : 0.31) * (1 - q * q) : 0;
      const size =
        (a.boss ? 3.05 : a.unit!.isApex ? 2.73 : heavy ? 2.47 : 2.23) *
        (a.summonName === '水元素' ? 1.06 : a.summonName ? 0.79 : a.demonTime > 0 ? 1.14 : 1);
      const shift = (heavy ? 0.33 : 0.55) * (1 - (1 - q) ** 3);
      const lift = 0.18 * Math.sin(Math.PI * q);
      const o = this.stamp;
      o.position.set(a.x + a.hitX * shift, 0, a.z + a.hitZ * shift);
      o.quaternion.copy(this.camera.quaternion);
      o.rotateZ((a.right ? 1 : -1) * (heavy ? 0.32 : 0.55) * q);
      o.scale.set((a.right ? 1 : -1) * size * (1 - 0.2 * q), size * (1 - 0.45 * q * q), 1);
      o.translateY(0.41 * o.scale.y + fall + lift);
      this.troops.fade(artId(a), o, q);
      this.tailCount++;
    }
  }
  render(t: number, dt: number) {
    this.architecture.animate(dt);
    this.cue.visible = this.selected;
    for (const batch of this.batches) batch.count = 0;
    let index = 0;
    for (const a of this.sim.towers) this.body(a, index++);
    for (const fort of this.forts) {
      fort.mesh.visible = fort.mesh.count > 0;
      if (fort.mesh.visible) fort.rect.needsUpdate = true;
    }
    this.troops.begin();
    this.departures(dt);
    drawOrder(this.sim.units, this.sorted, true);
    this.bars.count = Math.min(this.sorted.length, this.barUnits);
    for (const a of this.sorted) this.body(a, index++);
    this.troops.flush(this.renderer);
    for (; index < this.bodies.length; index++) this.bodies[index].visible = false;
    this.effects.render(this.sim, t, dt);
    const trauma = this.effects.trauma;
    this.camera.position.x = trauma * Math.sin(92 * t);
    this.camera.position.z = 40 * S + trauma * 0.62 * Math.cos(71 * t);
    for (const batch of this.batches)
      if (batch.count) {
        batch.instanceMatrix.needsUpdate = true;
        if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
      }
    this.renderer.render(this.scene, this.camera);
    this.storm?.frame(dt);
  }
  sync() {
    this.architecture.sync();
  }
  get effectInstances() { return this.effects.activeInstances; }
  resetStage() {
    this.effects.resetStage();
    this.labels.dispose();
    for (const fx of this.tails) fx.unit = undefined;
  }
  snapshot() {
    const gl = this.renderer.getContext();
    return {
      ...this.architecture.snapshot(),
      webgl2: gl instanceof WebGL2RenderingContext,
      motion: this.troops.info,
      departures: this.tailCount,
      readouts: this.labels.stats,
      drawCalls: this.renderer.info.render.calls,
      points: this.renderer.info.render.points,
      towerCells: this.sim.towers.map(
        (a) => (this.sim.bannerFaction(a.side) === 'horde' ? 0 : 3) + (!a.hp ? 2 : a.type === 'king' ? 0 : 1),
      ),
    };
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelMount?.();
    this.storm?.dispose();
    this.storm = undefined;
    this.cancelMount = undefined;
    this.sorted.length = 0;
    for (const tail of this.tails) tail.unit = undefined;
    this.labels.dispose();
    this.sim.onRiverImpact = undefined;
    this.sim.onFx = undefined;
    this.sim.onWeapon = undefined;
    this.sim.onSound = undefined;
    this.sim.onFoot = undefined;
    this.observer.disconnect();
    this.architecture.dispose();
    this.troops.dispose();
    this.effects.dispose();
    this.atlas.dispose();
    for (const fort of this.forts) fort.mesh.geometry.dispose();
    for (const o of this.scene.children)
      if (o instanceof T.Mesh && o.material instanceof T.MeshBasicMaterial) {
        o.material.dispose();
        if (o instanceof T.InstancedMesh) o.dispose();
      }
    this.soft.dispose();
    this.plane.dispose();
    this.ring.dispose();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    for (const el of [...this.towerHp, ...this.labels.elements]) el.remove();
  }
}

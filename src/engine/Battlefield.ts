import { drawOrder } from './DrawOrder';
import { motionVersion } from '../data/motionLayout';
import { artId, paintingKey, motionSample, riderOffset, battleImage, TILE, airbornePose, wingPhase, recovery } from './motion';
import type { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';
import { BoardArt, boardKey, loaded, portraits, spriteFor } from '../data/sprites';
import { type Actor, type CombatSim, type Effect, tint } from './CombatSim';
import { ground, screenX, screenZ, type Point } from './geometry';

const W = 640,
  H = 960,
  X = (x: number) => W * screenX(x),
  Y = (z: number) => H * screenZ(z);
type Spark = Effect & { age: number; life: number; x: number; y: number; tx: number; ty: number };
const gold = '#ffe08d';
const air = (a: Point) => ('isFlying' in a && a.isFlying ? 1.18 : 0);
const launchHeight = (a: Point) => ('type' in a && a.type !== 'unit' ? 63 : 25 + air(a) * 35);
export class Battlefield {
  private c: CanvasRenderingContext2D;
  private disposed = false;
  private readonly sorted: Actor[] = [];
  private effects: Spark[] = [];
  private sheets = new Map<number, CanvasImageSource | null>();
  private prepare(id: number) {
    if (this.sheets.has(id)) return;
    this.sheets.set(id, null);
    void battleImage(id,paintingKey(id,this.sim.store.data.origins))
      .then((img) => { if (!this.disposed) this.sheets.set(id, img); })
      .catch(() => {});
  }
  private mouse?: Point;
  private readonly boardArt = new BoardArt();
  private scenery = document.createElement('canvas');
  selected = false;
  constructor(
    private host: HTMLCanvasElement,
    private sim: CombatSim,
    audio: SymphonicAudioEngine,
    announce: (text: string, color: string) => void,
  ) {
    host.width = 1024;
    host.height = 1536;
    this.c = host.getContext('2d', { alpha: false })!;
    this.c.scale(host.width / W, host.height / H);
    this.backdrop();
    sim.queues.flat().forEach((id) => this.prepare(id));
    sim.onFx = (e) => {
      if (e.kind === 'banner' || e.kind === 'flare') announce(e.text!, e.color);
      if (e.kind === 'banner') return;
      if (e.kind === 'flare') {
        audio.duckBgm(0.14, 2100);
      }
      const t = e.signature ? e.from : (e.to ?? e.from);
      this.effects.push({
        ...e,
        x: X(e.from.x),
        y: Y(e.from.z) - launchHeight(e.from),
        tx: X(t.x),
        ty: Y(t.z) - launchHeight(t),
        age: 0,
        life: { heal: 0.6, hit: 0.59, flare: 1.8, ring: 0.42, shot: 0.22 }[e.kind],
      });
    };
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.sorted.length = this.effects.length = 0;
    this.sheets.clear();
    this.scenery.width = this.scenery.height = 1;
    this.sim.onFx = undefined;
    this.sim.onWeapon = undefined;
    this.sim.onSound = undefined;
    this.sim.onFoot = undefined;
  }
  ground(x: number, y: number) {
    const rect = this.host.getBoundingClientRect();
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)
      return ground((x - rect.left) / rect.width, (y - rect.top) / rect.height);
  }
  hover(x?: number, y?: number) {
    this.mouse = x == null ? undefined : this.ground(x, y!);
  }
  private backdrop() {
    const s = this.scenery;
    s.width = W;
    s.height = H;
    const c = s.getContext('2d')!,
      g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, this.sim.arena.mode === 1 ? '#592e2b' : '#79513a');
    g.addColorStop(0.5, this.sim.arena.mode === 1 ? '#27293c' : '#958455');
    g.addColorStop(1, this.sim.arena.mode === 1 ? '#537896' : '#416840');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    for (let i = 0; i < 360; i++) {
      c.fillStyle = i % 3 ? '#ffffff09' : '#0d0c211b';
      c.beginPath();
      c.arc((i * 123) % W, (i * i * 79) % H, 2 + (i % 11), 0, Math.PI * 2);
      c.fill();
    }
    for (const x of [X(-4.2), X(4.2)]) {
      c.strokeStyle = '#f2d58b50';
      c.lineWidth = 78;
      c.beginPath();
      c.moveTo(320, 86);
      c.lineTo(x, 210);
      c.lineTo(x, 750);
      c.lineTo(320, 874);
      c.stroke();
    }
    c.fillStyle = this.sim.arena.mode === 1 ? '#e77739' : '#4dbebb';
    c.fillRect(0, 428, W, 104);
    c.fillStyle = this.sim.arena.mode === 1 ? '#712728' : '#1f6484';
    c.fillRect(0, 434, W, 92);
    for (const x of [X(-4.2), X(4.2)]) {
      c.fillStyle = '#321e17';
      c.fillRect(x - 55, 419, 110, 122);
      for (let j = 0; j < 10; j++) {
        c.fillStyle = j % 2 ? '#bc8b57' : '#c69e65';
        c.fillRect(x - 50, 422 + 12 * j, 100, 10);
      }
      c.fillStyle = '#684128';
      for (const dx of [-51, 45]) c.fillRect(x + dx, 414, 7, 130);
    }
  }
  private text(s: string, x: number, y: number, size = 18, fill: string = '#fff') {
    const c = this.c;
    c.font = 'bold ' + size + 'px system-ui, sans-serif';
    c.textAlign = 'center';
    c.lineJoin = 'round';
    c.lineWidth = 4;
    c.strokeStyle = '#130e18';
    c.strokeText(s, x, y);
    c.fillStyle = fill;
    c.fillText(s, x, y);
  }
  private oval(x: number, y: number, w: number, h: number, fill: string, line?: string) {
    const c = this.c;
    c.beginPath();
    c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    c.fillStyle = fill;
    c.fill();
    if (line) {
      c.strokeStyle = line;
      c.lineWidth = 2.5;
      c.stroke();
    }
  }
  private hp(a: Actor, x: number, y: number, w: number) {
    const c = this.c,
      th = a.unit ? 7 : 11;
    c.fillStyle = '#140f19';
    c.fillRect(x - w / 2 - 2, y - 2, w + 4, th + 4);
    c.fillStyle = '#402434';
    c.fillRect(x - w / 2, y, w, th);
    c.fillStyle = a.side ? '#ff5e50' : '#67ef9f';
    c.fillRect(x - w / 2, y, (w * a.hp) / a.maxHp, th);
    c.fillStyle = '#fff7';
    c.fillRect(x - w / 2, y, (w * a.hp) / a.maxHp, 2);
    if (a.shield) {
      c.fillStyle = '#77dfff';
      c.fillRect(x - w / 2, y - 4, w, 3);
    }
  }
  private tower(a: Actor) {
    const c = this.c,
      img = loaded.get('towers'),
      f = this.sim.bannerFaction(a.side),
      king = a.type === 'king';
    const size = !a.hp ? 103 : king ? 152 : 126,
      x = X(a.x),
      y = Y(a.z);
    this.oval(x, y + 30, size * 0.41, 15, '#0b0e1b76');
    c.save();
    if (a.flash > 0) c.filter = 'brightness(1.6)';
    const useNorth = a.side === 0 && a.hp > 0 && loaded.has('towersNorth');
    const towerImg = useNorth ? loaded.get('towersNorth') : img;
    if (towerImg)
      c.drawImage(
        towerImg,
        (useNorth ? (king ? 0 : 1) : !a.hp ? 2 : king ? 0 : 1) * 512,
        f === 'horde' ? 0 : 512,
        512,
        512,
        x - size / 2,
        y - size * 0.61,
        size,
        size,
      );
    else {
      this.oval(x, y, size * 0.34, size * 0.34, '#231d27', tint(f));
      this.text(!a.hp ? '⚒' : king ? '♚' : '♜', x, y + 21, 65, tint(f));
    }
    c.restore();
    if (!a.hp) return;
    const top = Math.max(13, y - size * 0.57);
    this.hp(a, x, top, king ? 110 : 86);
    this.text(String(Math.ceil(a.hp)), x, top + 12, 19);
    if (king && !a.active) this.text('💤 未激活', x, y + 61, 17, gold);
    if (a.shred > 0) this.text('破甲', x, y + 33, 17, gold);
  }
  private troop(a: Actor) {
    const c = this.c,
      u = a.unit!,
      x = X(a.x),
      y = Y(a.z);
    if (a.morph > 0) {
      this.oval(x, y, 16, 6, '#17192c80');
      this.oval(x, y - 12, 14, 10, '#fbf5dc');
      const face = x + (a.right ? 10 : -10);
      this.oval(face, y - 13, 6, 7, '#4e4147');
      this.oval(face + 1, y - 14, 1.7, 1.7, '#fff');
      return;
    }
    this.prepare(artId(a));
    const animation = this.sheets.get(artId(a));
    const phase = wingPhase(a);
    const height = airbornePose(a) ? (a.isFlying ? 1.18 : 0.31) + 0.11 * Math.sin(phase - 0.47) : 0;
    const authored = animation && motionVersion(artId(a)) !== 'v18';
    const z = y - height * 35 - (!authored && a.moving ? Math.abs(Math.sin((a.stride * Math.PI) / 2)) * 1.5 : 0);
    const tintColor = a.side ? '#ff7c63' : '#84eaff';
    this.oval(x, y, 24, 8, '#190f218c', a.isFlying ? undefined : tintColor);
    let { sheet, row } = spriteFor(u.kit, a.right);
    if (!loaded.has(sheet.name)) ({ sheet, row } = portraits[u.kit]);
    const img = loaded.get(sheet.name);
    const size = a.boss ? 100 : authored && u.isApex ? 92 : u.roleClass === 'tank' ? 82 : 72;
    const span = sheet.cols,
      walkCols = sheet.walkCols ?? 0;
    const progress = 0.48 + 0.519 * recovery(a);
    const stepIdx = Math.floor(a.stride);
    const frame =
      a.swing > 0
        ? walkCols > 0
          ? walkCols + Math.min(span - walkCols - 1, Math.floor(progress * (span - walkCols)))
          : Math.min(span - 1, Math.floor(progress * span))
        : a.moving
          ? walkCols === 4
            ? stepIdx % 4
            : walkCols === 3
              ? [0, 1, 2, 1][stepIdx % 4]
              : span === 9
                ? [0, 3, 0, 8][stepIdx % 4]
                : span === 6
                  ? [0, 1, 0, 5][stepIdx % 4]
                  : stepIdx % 2
          : 0;
    c.save();
    const p = a.swing > 0 ? 1 - recovery(a) : 0;
    const thrust = (u.projectileKind ? -3 : 8) * p * p - 3 * a.windup;
    const jolt = 3 * Math.sin((a.flash / 0.14) * Math.PI);
    c.translate(x + a.lungeX * thrust + a.hitX * jolt, z + 4 + a.lungeZ * thrust + a.hitZ * jolt);
    c.scale((animation || sheet.facesRight ? 1 : -1) * (a.turn >= 0 ? 1 : -1) * (0.43 + 0.57 * Math.abs(a.turn)), 1);
    if (!authored) c.rotate(a.gait * 0.038 * Math.sin((a.stride * Math.PI) / 2));
    if (a.shield > 0) this.oval(0, -31, size * 0.46, size * 0.46, '#87e9ff30', '#a6eeff');
    if (a.flash > 0) c.filter = 'brightness(1.75)';
    if (animation) {
      const tile = Math.floor(motionSample(a));
      c.drawImage(
        animation,
        (tile % 8) * TILE,
        Math.floor(tile / 8) * TILE,
        TILE,
        TILE,
        -size / 2,
        size * (riderOffset(u.id, tile) / 192 - 0.9),
        size,
        size,
      );
    } else if (img) c.drawImage(img, frame * 192, row * 192, 192, 192, -size / 2, -size * 0.9, size, size);
    else this.text(u.name.slice(0, 2), 0, -15, 20, tintColor);
    c.restore();
    const top = z - size * 0.79;
    this.hp(a, x, top, 49);
    if (a.isFlying) this.text('🪽', x - 34, top + 9, 20);
    if (a.boss) this.text('首领', x, top - 5, 18, gold);
    if (a.stun > 0 || a.charged || a.haste > 0 || a.slow > 0)
      this.text(a.stun > 0 ? '✦' : a.charged ? '⚡' : a.haste > 0 ? '»' : '❄', x + 33, top + 8, 21, gold);
  }
  private effect(e: Spark) {
    const c = this.c,
      t = e.age / e.life;
    c.save();
    c.globalAlpha = 1 - t * t;
    if (e.kind === 'hit' || e.kind === 'heal') {
      if (e.kind === 'heal') {
        c.beginPath();
        c.moveTo(e.x, e.y);
        c.lineTo(e.tx, e.ty);
        c.strokeStyle = e.color;
        c.lineWidth = 3;
        c.stroke();
      }
      this.text(e.text!, e.tx, e.ty - 24 - t * 38, 20, e.color);
    } else if (e.kind === 'ring') {
      this.oval(e.x, e.y + 20, 32 * t * e.size!, 20 * t * e.size!, e.color + '18', e.color);
    } else {
      c.globalCompositeOperation = 'lighter';
      c.shadowBlur = 12;
      c.shadowColor = e.color;
      if (e.kind === 'flare') {
        const endY = e.y > 400 ? 150 : 18;
        const h = Math.max(endY, e.y - (e.y - endY) * Math.min(1, t * 2.6));
        const g = c.createLinearGradient(e.x, h, e.x, e.y);
        g.addColorStop(0, gold);
        g.addColorStop(0.4, e.color);
        g.addColorStop(1, e.color + '00');
        c.fillStyle = g;
        c.fillRect(e.x - 6, h, 12, Math.max(0, e.y - h));
        this.oval(e.x, h, 12, 19, '#ffdfa2');
        for (let i = 0; i < 54; i++) {
          const r = (t - 0.38) * (230 + (i % 8) * 18),
            angle = i * 2.4;
          if (r > 0)
            this.oval(e.x + Math.cos(angle) * r, h + Math.sin(angle) * r + r * t * 0.35, 3, 5, i % 2 ? gold : e.color);
          else this.oval(e.x + Math.sin(angle) * i * 0.4, h + ((i * 11 + t * 540) % 160), 2, 4, gold);
        }
      } else {
        const x = e.x + (e.tx - e.x) * t,
          y = e.y + (e.ty - e.y) * t - Math.sin(Math.PI * t) * 28;
        c.beginPath();
        c.moveTo(x - (e.tx - e.x) * 0.14, y - (e.ty - e.y) * 0.14);
        c.lineTo(x, y);
        c.strokeStyle = e.color;
        c.lineWidth = e.size! * 0.8;
        c.stroke();
        this.oval(x, y, e.size!, e.size!, '#fff5d8', e.color);
      }
    }
    c.restore();
  }
  render(_now: number, dt: number) {
    const c = this.c,
      s = this.sim;
    const key = boardKey(s.arena.id, s.bannerFaction(0));
    c.drawImage(this.boardArt.image(key, s.factions[0], s.factions[1]) ?? this.scenery, 0, 0, W, H);
    if (this.selected) {
      c.fillStyle = '#360b1f72';
      c.fillRect(0, 0, W, Y(-4.2));
      for (const x of [-4, 4]) {
        const pocket = s.canDeploy(0, x, -3);
        c.fillStyle = pocket ? '#30eab744' : '#360b1f72';
        c.fillRect(x < 0 ? 0 : W / 2, Y(-4.2), W / 2, Y(-1.6) - Y(-4.2));
      }
      c.fillStyle = '#190d26a8';
      c.fillRect(0, Y(-1.6), W, Y(1.6) - Y(-1.6));
      c.strokeStyle = '#8fffdc';
      c.lineWidth = 3;
      c.setLineDash([10, 9]);
      c.beginPath();
      c.moveTo(0, Y(1.6));
      c.lineTo(W, Y(1.6));
      c.stroke();
      c.setLineDash([]);
      const p = this.mouse;
      if (p) this.oval(X(p.x), Y(p.z), 43, 28, '#fff3', s.canDeploy(0, p.x, p.z) ? '#8bffbd' : '#ff624a');
    }
    for (const t of s.towers) this.tower(t);
    drawOrder(s.units, this.sorted, false);
    for (const actor of this.sorted) this.troop(actor);
    let live = 0;
    for (const effect of this.effects) {
      if ((effect.age += dt) >= effect.life) continue;
      this.effects[live++] = effect;
      this.effect(effect);
    }
    this.effects.length = live;
  }
}

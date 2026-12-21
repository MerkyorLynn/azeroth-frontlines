import { Actor, type CombatSim, type Effect } from './CombatSim';
import { clamp, screenX, screenZ, type Point } from './geometry';
import { airbornePose } from './motion';

const ROWS = [0, -0.062, 0.045, -0.111, 0.097];
const NUMERIC = /^\+?\d+$/;
function slot() {
  const el = document.createElement('span');
  el.className = 'floating';
  el.setAttribute('aria-hidden', 'true');
  return { el, animation: undefined as Animation | undefined, until: 0, started: 0, x: 0, y: 0, r: 0, h: 0, priority: 0, sum: 0, target: null as Point | null };
}
const tower = (a: Point) => a instanceof Actor && !a.unit;
const lift = (a: Point) => (a instanceof Actor && a.unit && airbornePose(a) ? 0.043 : 0);

// Occupancy is in normalized battlefield coordinates. Never measure the DOM during a hit.
// Keep a short trail above each chosen position clear for the full animation.
export class CombatReadouts {
  private slots = Array.from({ length: 32 }, slot);
  readonly elements = this.slots.map((s) => s.el);
  private width = 400;
  private height = 600;
  private merged = 0;
  private limited = 0;
  private highWater = 0;
  resize(w: number, h: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
  }
  show(sim: CombatSim, e: Effect, b: Point, motion: boolean) {
    if (!e.text) return;
    const now = sim.elapsed,
      plain = NUMERIC.test(e.text),
      healing = e.kind === 'heal';
    const impact = e.text.startsWith('破阵');
    const priority = plain ? (tower(b) ? 2 : 1) : e.signature || impact ? 4 : 3;
    const x = screenX(b.x),
      y = screenZ(b.z) - lift(b);
    const tier = plain && !healing ? e.tier : undefined;
    const scale = tier === 'counter' ? 1.12 : tier === 'resist' ? .88 : 1;
    const size = plain ? clamp(this.width * 0.031, 10, 14) * scale : clamp(this.width * 0.035, 11, 14);
    const w = this.width,
      h = this.height;
    const signature = !!e.signature;
    const pad = plain ? 4 : signature ? 13 : 11;
    let sum = plain ? Number(e.text) * (healing ? -1 : 1) : 0;
    let dest: ReturnType<typeof slot> | undefined,
      weakest = this.slots[0];
    let nearby = 0,
      active = 0;
    for (const p of this.slots) {
      if (p.until <= now) {
        dest ??= p;
        continue;
      }
      active++;
      if (p.priority < weakest.priority || (p.priority === weakest.priority && p.until < weakest.until)) weakest = p;
      if (p.priority <= 1 && Math.abs(p.x - x) < 0.195 && Math.abs(p.y - y) < 0.15) nearby++;
      // Healing and damage always keep separate signs and colors.
      if (plain && p.target === b && p.sum * sum > 0 && now - p.started < 0.145) {
        sum += p.sum;
        dest = p;
        this.merged++;
        break;
      }
    }
    if (priority === 1 && nearby >= 4 && (!dest || dest.until <= now)) {
      this.limited++;
      return;
    }
    if (!dest) {
      if (weakest.priority > priority) return;
      dest = weakest;
    }
    const label = plain ? (sum < 0 ? '+' : '') + Math.abs(sum) : e.text;
    const half = Math.min(0.45, (label.length * size * (plain ? 0.35 : 0.525) + pad) / w);
    const trail = motion ? (plain ? size * 0.85 : size * 0.61) : 0;
    const radiusY = ((plain ? 0.69 : 0.91) * size + trail * 0.5 + 2) / h;
    const margin = half + 0.024;
    const inward = x > 0.5 ? 1 : -1;
    let score = Infinity,
      px = x,
      py = y;
    // Both columns belong to this fight. A crowded lane cannot push text into the next lane.
    for (let j = 0; j < 10; j++) {
      const above = !plain && j === 0;
      const row = plain ? j : j - 1;
      const dx = above ? 0 : (half + 0.046) * (row % 2 ? inward : -inward);
      const cy = above
        ? y - (impact ? 0.119 : 0.117)
        : y - (tower(b) ? 0.059 : 0.044) + ROWS[row >> 1];
      const cx = clamp(x + dx, margin, 1 - margin);
      const sy = clamp(cy, 0.036 + radiusY, 0.955 - radiusY);
      let cost = j * 0.48 + Math.abs(cx - (x + dx)) * 40;
      for (const p of this.slots) {
        if (p === dest || p.until <= now) continue;
        if (Math.abs(p.x - cx) < p.r + half + 0.005 && Math.abs(p.y - sy) < p.h + radiusY)
          cost += p.priority >= priority ? 180 : 44;
      }
      for (const a of sim.units) {
        if (a.hp <= 0) continue;
        const mx = Math.abs(screenX(a.x) - cx);
        if (mx >= half + 0.041) continue;
        const at = screenZ(a.z) - lift(a) - (a.unit?.isApex ? 0.086 : 0.073);
        if (Math.abs(at - sy) < radiusY + 0.008) cost += 7;
        else if (Math.abs(at + 0.03 - sy) < radiusY + 0.014) cost += 4;
      }
      for (const a of sim.towers) {
        if (!a.hp || Math.abs(screenX(a.x) - cx) > half + 0.055) continue;
        if (Math.abs(screenZ(a.z) - (a.type === 'king' ? 0.101 : 0.083) - sy) < radiusY + 0.022) cost += 32;
      }
      if (cost < score) {
        score = cost;
        px = cx;
        py = sy;
      }
      if (score <= j * 0.48) break;
    }
    if (priority === 1 && score >= 178 && dest.until <= now) {
      this.limited++;
      return;
    }

    const el = dest.el,
      duration = plain ? 440 : 850;
    this.highWater = Math.max(this.highWater, active + Number(dest.until <= now));
    dest.x = px;
    dest.y = py;
    dest.r = half;
    dest.h = radiusY;
    dest.target = b;
    dest.sum = sum;
    dest.started = now;
    dest.until = now + duration / 1000;
    dest.priority = priority;
    el.classList.toggle('number', plain);
    el.classList.toggle('counter', tier === 'counter');
    el.classList.toggle('resist', tier === 'resist');
    el.classList.toggle('signature', !!e.signature || impact);
    if (el.textContent !== label) el.textContent = label;
    // Keep the plaque in the existing label pool. Clear overrides on slot reuse.
    if (signature || el.style.background) {
      el.style.background = signature
        ? 'linear-gradient(96deg,#956128,#301c19 12%,#221828 50%,#301c19 88%,#956128)' : '';
      el.style.boxShadow = signature
        ? 'inset 0 1px #fff0ae,inset 0 -1px #e4a640,0 1px 4px #140d14aa' : '';
    }
    el.style.color = signature ? '#ffdf76' : e.color;
    el.style.fontSize = size + 'px';
    el.style.left = px * 100 + '%';
    el.style.top = (py + (trail * 0.5) / h) * 100 + '%';
    dest.animation?.cancel();
    const point = (t: number, scale = 1) => 'translate(-50%,calc(-50% - ' + t * trail + 'px)) scale(' + scale + ')';
    dest.animation = el.animate(
      [
        { transform: point(0, motion ? 1.1 : 1), opacity: 1, offset: 0 },
        { transform: point(0.3), opacity: 1, offset: 0.22 },
        { transform: point(0.68), opacity: 0.98, offset: 0.64 },
        { transform: point(1), opacity: 0, offset: 1 },
      ],
      duration,
    );
  }
  dispose() {
    for (const slot of this.slots) {
      slot.animation?.cancel();
      slot.animation = undefined;
      slot.target = null;
      slot.until = slot.started = slot.priority = slot.sum = 0;
    }
  }
  get stats() {
    return { merged: this.merged, limited: this.limited, maxVisible: this.highWater };
  }
}

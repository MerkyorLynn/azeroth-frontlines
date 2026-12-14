// Capture matched time steps without simulating a match or touching a save.
import { ARENAS } from '../data/arenas';
import { loaded, loadArt } from '../data/sprites';
import { CombatSim } from '../engine/CombatSim';
import { Battlefield3D } from '../engine/Battlefield3D';
import { memoryStore, PlayerStore } from '../state/PlayerStore';
import { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';
import { battleImage, velocityFor } from '../engine/motion';

loadArt();
const sim = new CombatSim(new PlayerStore(() => '2026-12-12', memoryStore(), true), { mode: 'practice', ai: false });
const host = document.querySelector<HTMLElement>('#field')!;
const ids = [136, 244, 144, 145, 104, 210];
const field = new Battlefield3D(host, sim, new SymphonicAudioEngine(true, 0), () => {}, ids);
const canvas = host.querySelector('canvas')!;
const buffer = document.createElement('canvas');
buffer.width = 480;
buffer.height = 720;
const ctx = buffer.getContext('2d', { willReadFrequently: true })!;
let time = 0;
function frame(dt: number) {
  time += dt;
  field.render(time, dt);
}
function sample() {
  frame(0.115);
  ctx.drawImage(canvas, 0, 0, 480, 720);
  return ctx.getImageData(0, 0, 480, 720).data;
}
// Minimize mean absolute error over downstream and upstream translations.
// Compare only within the central channel, excluding both bridge shadows.
function diff(a: Uint8ClampedArray, b: Uint8ClampedArray, dx: number, x0: number, x1: number, y0: number, y1: number) {
  let total = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const j = (y * 480 + x) * 4;
      for (let c = 0; c < 3; c++) total += Math.abs(a[j + c] - b[j + c + 4 * dx]);
    }
  return total / ((x1 - x0) * (y1 - y0) * 3);
}
function flow(i: number) {
  sim.arena = ARENAS[i];
  field.sync();
  let a = sample(),
    river = 0,
    bridge = 0,
    bank = 0;
  const offsets = [];
  for (let k = 0; k < 16; k++) {
    const b = sample();
    bridge += diff(a, b, 0, 115, 152, 343, 378);
    bank += diff(a, b, 0, 195, 282, 257, 276);
    river += diff(a, b, 0, 197, 280, 345, 374);
    let best = Infinity,
      shift = 0;
    for (let dx = -8; dx <= 8; dx++) {
      const error = diff(a, b, dx, 197, 280, 345, 374);
      if (error < best) {
        best = error;
        shift = dx;
      }
    }
    offsets.push(shift);
    a = b;
  }
  return { id: sim.arena.id, offsets, river: river / 16, bridge: bridge / 16, bank: bank / 16 };
}
async function cast(reverse = false, steps?: number) {
  sim.arena = ARENAS[0];
  field.sync();
  await Promise.all(ids.flatMap((id) => [battleImage(id), velocityFor(id)]));
  sim.units.length = 0;
  for (let i = 0; i < 32; i++) frame(0.1);
  for (const tower of sim.towers) {
    tower.hp = tower.maxHp;
    tower.cd = 0;
  }
  if (reverse) {
    sim.spawn(1, 244, -4.2, -2.06);
    sim.spawn(0, 136, -4.2, 2.06);
  } else {
    sim.spawn(0, 136, -4.2, 2.06);
    sim.spawn(1, 244, -4.2, -2.06);
  }
  sim.spawn(0, 144, 4.2, 2.1);
  sim.spawn(1, 145, 4.2, -2.1);
  // Stagger the two openers. Both heroes must use the real basic attack
  // and charge sequence before this fixture can observe a signature.
  const lead = reverse ? 244 : 136;
  for (const a of sim.units) a.cd = a.unit!.id === (reverse ? 136 : 244) ? 1.25 : 0.45;
  frame(0);
  const effects = sim.onFx!;
  const signatures: number[] = [];
  sim.onFx = (e) => {
    if (e.signature) signatures.push(e.signature);
    effects(e);
  };

  await new Promise((resolve) => requestAnimationFrame(resolve));
  for (let i = 0; i < 32; i++) frame(0);
  // The video exporter explicitly requests zero ticks for its opening frame.
  let firstCast = -1;
  for (let i = 0; i < (steps ?? 300); i++) {
    sim.tick(1 / 60);
    frame(1 / 60);
    if (steps === undefined && signatures.includes(lead)) {
      if (firstCast < 0) firstCast = i;
      if (i - firstCast >= 8 && (reverse || sim.units.some(a => a.unit!.id === 244 && a.silence > 0))) break;
    }
  }
  sim.onFx = effects;
  return {
    signatures,
    graphics: field.snapshot(),
    silenced: sim.units.filter((a) => a.silence > 0).map((a) => a.unit!.id),
  };
}
Object.assign(window, {
  riverReady: () => ARENAS.every((m) => loaded.has('map-' + m.id)) && loaded.has('towersNorth'),
  flow,
  cast,
  readoutTest: () => {
    sim.units.length = 0;
    sim.elapsed += 1;
    for (const el of host.querySelectorAll('.floating')) for (const a of el.getAnimations()) a.cancel();
    const a = sim.spawn(0, 136, -4.2, 2.5)!;
    const b = sim.spawn(1, 201, 4.2, -2.5)!;
    const hit = (from: typeof a, text: string, signature?: number) =>
      sim.onFx!({ kind: 'hit', from, text, color: '#ffdd81', signature });
    hit(a, '36');
    hit(a, '42');
    sim.onFx!({ kind: 'heal', from: b, to: a, text: '+17', color: '#62ffb8' });
    hit(a, '沉默射击', 136);
    hit(b, '暴风雪', 244);
    hit(b, '201');
    const labels = [...host.querySelectorAll<HTMLElement>('.floating')].filter((e) => e.getAnimations().length);
    const outer = host.getBoundingClientRect();
    const inside = labels.every((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= outer.left && r.right <= outer.right && r.top >= outer.top && r.bottom <= outer.bottom;
    });
    const positions = labels.map((el) => el.getBoundingClientRect());
    const collision = positions.some((r, i) =>
      positions.some((s, j) => i !== j && r.left < s.right && s.left < r.right && r.top < s.bottom && s.top < r.bottom),
    );
    return { labels: labels.map((e) => e.textContent), inside, collision, stats: field.snapshot().readouts };
  },
  depart: () => {
    sim.units.length = 0;
    for (let i = 0; i < 30; i++) frame(1 / 60);
    const a = sim.spawn(0, 136, -4.2, 2.5)!;
    a.age = 2;
    a.hp = 1;
    a.invulnerable = 0;
    frame(0);
    sim.damage(sim.towers[3], a, 10000);
    sim.tick(1 / 60);
    frame(0.09);
    const showing = field.snapshot().departures;
    const present = sim.units.includes(a);
    for (let i = 0; i < 30; i++) frame(1 / 60);
    return { showing, present, remaining: field.snapshot().departures };
  },
  still: (arena: number, step: boolean) => {
    sim.arena = ARENAS[arena];
    field.sync();
    if (step) sim.tick(1 / 60);
    frame(1 / 60);
    return canvas.toDataURL('image/jpeg', 0.97).split(',')[1];
  },
  advance: (n: number) => {
    for (let i = 0; i < n; i++) {
      sim.tick(1 / 60);
      frame(1 / 60);
    }
    return field.snapshot();
  },
});

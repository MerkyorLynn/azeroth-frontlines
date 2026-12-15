import { BattleCues } from '../ui/BattleCues';
import { ARENAS } from '../data/arenas';
import { loaded, loadArt } from '../data/sprites';
import { CombatSim } from '../engine/CombatSim';
import { Battlefield3D } from '../engine/Battlefield3D';
import { memoryStore, PlayerStore } from '../state/PlayerStore';
import { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';

loadArt();
const store = new PlayerStore(() => '2026-12-12', memoryStore(), true);
const sim = new CombatSim(store, { mode: 'practice', ai: false });
const myths = !!(window as Window & { redCrowd?: boolean }).redCrowd;
const originCrowd=!!(window as Window & {originCrowd?:boolean}).originCrowd;
if(originCrowd)store.data.origins=[136,144,145,244];
const squads = [
  [136, 144, 145, 103, 122, 108, 101, 107, 103, 101, 108],
  [244, 144, 145, 201, 204, 206, 207, 220, 206, 204, 201, 220, 207],
];
if ((window as Window & {sixCrowd?:boolean}).sixCrowd) {
  squads[0][3] = 151;
  squads[1][3] = 251;
}
if (originCrowd) {
  // Samuro brings a mirror. Give it the reserve shaman's place so the actual formation stays 15 vs 15.
  squads[0] = [136, 144, 145, 103, 122, 108, 133, 135, 103, 101];
  squads[1].splice(6, 2, 245, 243);
}
if (myths) for (const side of [0, 1] as const) sim.queues[side].splice(0, 8, ...squads[side].slice(0, 8));
const ids = [
  [101, 103, 107, 108, 122],
  [201, 204, 206, 207, 220],
];
const field = new Battlefield3D(document.querySelector('#field')!, sim, new SymphonicAudioEngine(true, 0), () => {}, (myths ? squads : ids).flat());
const stage = document.querySelector<HTMLElement>('.cast-title');
const cues = stage ? new BattleCues(sim, document.querySelector('#field')!, document.body) : null;
let warming = true;
const casts: Record<number, number> = {};
const original = sim.onFx;
sim.onFx = (e) => {
  if (e.signature) casts[e.signature] = (casts[e.signature] || 0) + 1;
  original?.(e);
};
// Keep both formations alive throughout all six maps. HP is extended in this
// fixture only. Targeting, collision, tick rate, particles and damage remain live.
for (const side of [0, 1] as const)
  for (let n = 0; n < (myths ? squads[side].length : 15); n++) {
    const lane = n % 2 ? 1 : -1;
    const a = sim.spawn(
      side,
      myths ? squads[side][n] : ids[side][n % 5],
      lane * 4.2 + ((n % 3) - 1) * 0.9,
      (side ? -1 : 1) * (1.9 + Math.floor(n / 3) * 1.25),
    )!;
    a.maxHp = a.hp = 100000;
  }
if (myths) {
  if (originCrowd) {
    for (const side of [0, 1]) {
      if (sim.units.filter((a) => a.side === side).length !== 15) throw Error('Uneven origin fixture');
    }
    if (sim.units.filter((a) => a.summonName === '镜像').length !== 1) throw Error('Missing Samuro mirror');
    for (const id of [133, 135, 245, 243]) {
      if (!sim.units.some((a) => a.unit?.id === id && !a.summonName)) throw Error('Missing gold hero ' + id);
    }
  }
  if (sim.units.length !== 30) throw new Error('Expected 30 including companions, saw ' + sim.units.length);
  for (const a of sim.units) a.hp = a.maxHp = 100000;
}
for (const a of sim.towers) a.hp = a.maxHp = 100000;
const stats = () => field.snapshot();
let last = 0;
function frame(now: number) {
  const dt = last ? Math.min(0.12, (now - last) / 1000) : 0;
  last = now;
  sim.tick(dt);
  field.render(now * 0.001, dt);
  if (warming) { cues?.afterFirstFrame(); warming = false; }
  cues?.update('');
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
Object.assign(window, {
  ready: () => loaded.size >= 33 && stats().motion.batched >= 30,
  select: (n: number) => {
    sim.arena = ARENAS[n];
    field.sync();
  },
  measure: (frames = 180) =>
    new Promise((resolve) => {
      const times: number[] = [];
      let cutinFrames = 0, prior = 0,
        maxCalls = 0,
        minUnits = Infinity,
        minBatched = Infinity;
      function read(now: number) {
        if (prior) {
          times.push(now - prior);
          if (stage?.childElementCount) cutinFrames++;
        }
        prior = now;
        const g = stats();
        maxCalls = Math.max(maxCalls, g.drawCalls);
        minUnits = Math.min(minUnits, sim.units.length);
        minBatched = Math.min(minBatched, g.motion.batched);
        if (times.length < frames) requestAnimationFrame(read);
        else {
          const ms = times.reduce((a, b) => a + b);
          times.sort((a, b) => a - b);
          resolve({
            id: g.id,
            frames: times.length,
            fps: +((times.length * 1000) / ms).toFixed(2),
            p99: +times[Math.ceil(.99 * frames) - 1].toFixed(2),
            maxMs: +times[frames-1].toFixed(2),
            cutinFrames,
            over25: times.filter((v) => v > 25).length,
            maxCalls,
            minUnits,
            minBatched,
            ...(myths ? { casts: { ...casts } } : {}),
          });
        }
      }
      requestAnimationFrame(read);
    }),
});

import type { Actor } from './CombatSim';
import { UNITS } from '../data/units';
import { layoutFor, motionVersion, poseRows, textureSample } from '../data/motionLayout';
import { clamp } from './geometry';

export const MOTION_W = 1536,
  MOTION_H = 8 * 192;
export const spiritId = (id: number) => (id === 151 ? 903 : id === 244 ? 901 : id === 136 || id === 144 ? 902 : 0);
export const artId = (a: Actor) =>
  a.summonName === '烈焰凤凰' ? 903 : a.summonName === '浴火金卵' ? 904 :
  a.summonName === '水元素' ? 901 : a.summonName === '亡灵军团' || a.summonName === '冰霜死灵' ? 902 : a.unit!.id;
export const rarityFor = (id: number) => (id >= 901 && id <= 904 ? 1 : UNITS[id % 1000].rarity);
export const sheetRows = (id: number) => poseRows(rarityFor(id));
export const paintingKey = (id: number, origins: readonly number[]) =>
  (id === 136 || id === 144 || id === 145 || id === 244) && origins.includes(id) ? 1000 + id : id;
export const motionPath = (key: number) => './assets/motion/' + motionVersion(key) + '/' + key;
export const motionTexture = (key: number, study = false) =>
  motionPath(key) + (study ? '.study.webp' : '.webp') + (key === 136 ? '?v=26' : '');
const TAU = Math.PI * 2;
const wings: Record<number, number> = {
  153: 1.03,
  251: 1.23,
  903: 1.82,
  119: 0.96,
  122: 2.17,
  129: 1.02,
  147: 0.9,
  149: 2.65,
  212: 2.8,
  220: 1.71,
  221: 1.14,
  224: 1.25,
  247: 1.92,
  248: 0.96,
};
export const isMounted = (id: number) => [110, 112, 148, 213, 218, 239, 249].includes(id);
// One gait cycle spans four stride units. Keep rehearsal and the actual
// distance travelled on the battlefield on the same authored clock.
export const strideRate = (u: (typeof UNITS)[number]) =>
  isMounted(u.id) ? 2.62 : u.roleClass === 'tank' || u.archetype === 'siege' ? 3.05 : u.assassinDash ? 3.7 : 3.4;
export const hasWingBeat = (id: number) => [122, 129, 149, 153, 220, 224, 247, 251, 903].includes(id);
// These four flight strips are registered by the lowest visible tip at y=174.
// Keep the saddle steady as the downstroke moves that tip below the rider.
const saddle: Record<number, readonly number[]> = {
  129: [-10, -16, 21, -15],
  149: [-10, -18, 21, -17],
  220: [-13, -17, 21, -17],
  224: [-13, -17, 21, -16],
};
export function riderOffset(id: number, sample: number) {
  const offsets = saddle[id];
  if (!offsets || sample >= 16) return 0;
  const k = Math.floor(sample / 4),
    t = sample / 4 - k;
  return offsets[k] + (offsets[(k + 1) % 4] - offsets[k]) * t;
}
export const airbornePose = (a: Actor) => a.isFlying || a.unit?.id === 248;
export const wingPhase = (a: Actor) => (a.age * (wings[artId(a)] ?? 1.38) + a.gaitSeed * 0.25) * TAU;
export const recovery = (a: Actor) => clamp(1 - a.swing / (a.swingTime || a.recoverTime), 0, 1);
const phase = (start: number, end: number, t: number) =>
  start + Math.min(end - start - 1, Math.max(0, t) * (end - start));
const timeline = (a: Actor) => {
  const id = artId(a),
    rarity = rarityFor(id),
    l = layoutFor(rarity);
  if (a.stun > 0) return l.count - 1;
  if (a.swing > 0 || (a.followThrough > 0 && a.windup <= 0)) {
    const cast = a.casting && !a.summonName;
    const start = cast ? l.release : l.strike, end = cast ? l.land : l.skill;
    const tail = a.tailTime ? (cast && rarity === 5 ? 4 : cast ? 3 : 2) : 0;
    if (a.swing > 0) {
      // At the end of the impact phase interpolate into the tail, never into another move.
      return Math.min(end - 1, start + (end - tail - start) * recovery(a));
    }
    if (tail) return phase(end - tail, end, 1 - a.followThrough / a.tailTime);
  }
  if (a.windup > 0) {
    const active = a.charging;
    return active ? phase(l.skill, l.release, a.windup) : phase(l.attack, l.strike, a.windup);
  }
  if (a.flash > 0) return Math.floor(phase(l.hit, l.count, 1 - a.flash / 0.14));
  if (a.age < 0.26) return phase(l.land, l.turn, a.age / 0.26);
  if (a.pivot > 0 && a.moving && !airbornePose(a)) return phase(l.turn, l.idle, 1 - a.pivot / 0.14);
  if (a.fixed) return ((a.age * 0.62 + a.gaitSeed * 0.25) % 1) * 16;
  if (airbornePose(a)) return ((wingPhase(a) * 16) / TAU) % 16;
  if (a.moving || a.gait > 0.22) return (a.stride * 4) % 16;
  const breath = a.unit?.roleClass === 'tank' ? 0.62 : 0.81;
  return l.idle + ((a.age * breath + a.gaitSeed * 0.25) % 1) * (l.hit - l.idle);
};
export const motionSample = (a: Actor) => textureSample(timeline(a), layoutFor(rarityFor(artId(a))));
export const motionCell = (a: Actor) => Math.floor(motionSample(a));
export const FLOW_SIDE = 17;
export const VECTOR_SIZE = FLOW_SIDE * FLOW_SIDE * 4;
const vectors = new Map<number, Promise<Uint8Array | null>>();
export function velocityFor(id: number, study = false, sheet = id) {
  const key = study ? -sheet : sheet;
  const cached = vectors.get(key);
  if (cached) { vectors.delete(key); vectors.set(key,cached); return cached; }
  const work = fetch(motionPath(sheet) + (study ? '.study.bin' : '.bin'))
    .then(async (response) => {
      if (!response.ok) return null;
      if (!response.body) return null;
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      return bytes.length === VECTOR_SIZE * sheetRows(sheet) * 8 ? bytes : null;
    })
    .catch(() => null)
    .then((data) => {
      if (!data) vectors.delete(key);
      return data;
    });
  if (vectors.size >= 32) vectors.delete(vectors.keys().next().value!);
  vectors.set(key, work);
  return work;
}
export const warmMotion = (deck: number[], origins: readonly number[] = [], eager=false) => {
  for (const id of deck) {
    if (id === 151) {
      void battleImage(904).catch(() => {});
      void velocityFor(904);
    }
    if (spiritId(id)) {
      void battleImage(spiritId(id)).catch(() => {});
      void velocityFor(spiritId(id));
    }
    const paint = paintingKey(id, origins);
    void battleImage(id, paint, eager).catch(() => {});
    void velocityFor(id, false, paint);
  }
};

// Battle sprites are generally 60–130 physical pixels. Prepare a filtered
// copy off the render path. The inspection viewer always uses the original.
export const TILE = 128;
export const GPU_W = TILE * 8;
const battleCache = new Map<number, Promise<CanvasImageSource>>();
const decodeQueue: (() => void)[] = [];
let decoding = 0;
function pump() {
  while (decoding < 3 && decodeQueue.length) decodeQueue.shift()!();
}
export function battleImage(id: number, key = id, eager = false) {
  const cached = battleCache.get(key);
  if (cached) { battleCache.delete(key); battleCache.set(key,cached); return cached; }
  // Overlap atlas transfers during a short online countdown. Bitmap decodes
  // remain bounded to three and share the same cache as the renderer.
  const early=eager && typeof createImageBitmap==='function'
    ? fetch(motionTexture(key)).catch(()=>null) : undefined;
  const job = new Promise<CanvasImageSource>((resolve, reject) => {
    decodeQueue.push(() => {
      decoding++;
      const url = motionTexture(key);
      const fallback = async () => {
        const image = new Image();
        image.decoding = 'async';
        image.src = url;
        await image.decode();
        return image;
      };
      const decode = async () => {
        if (typeof createImageBitmap !== 'function') return fallback();
        const response = early ? await early : await fetch(url);
        if (!response?.ok) throw Error('Atlas HTTP ' + response?.status);
        return createImageBitmap(await response.blob()).catch(fallback);
      };
      void decode()
        .then((image) => {
          if (image.width !== GPU_W || image.height !== sheetRows(id) * TILE) throw Error('Motion atlas ' + id);
          return image;
        })
        .then(resolve, reject)
        .finally(() => {
          decoding--;
          pump();
        });
    });
    pump();
  }).catch((error) => {
    battleCache.delete(key);
    throw error;
  });
  if (battleCache.size >= 28) battleCache.delete(battleCache.keys().next().value!);
  battleCache.set(key, job);
  return job;
}

import type { Actor } from './CombatSim';
import { UNITS } from '../data/units';
import { poseCount, poseRows, TURN, CAST, FLOURISH, ARRIVAL } from '../data/motionLayout';
import { clamp } from './geometry';

// Width stays fixed. The high tiers have four unused cells in the last row.
export const MOTION_W = 1536,
  MOTION_H = 13 * 192;
export const spiritId = (id: number) => (id === 244 ? 901 : id === 136 || id === 144 ? 902 : 0);
export const artId = (a: Actor) =>
  a.summonName === '水元素' ? 901 : a.summonName === '亡灵军团' || a.summonName === '冰霜死灵' ? 902 : a.unit!.id;
export const sheetRows = (id: number) => (id > 900 ? 1 : poseRows(UNITS[id].rarity));
const TAU = Math.PI * 2;
const wings: Record<number, number> = {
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
export const hasWingBeat = (id: number) => [122, 149, 220, 247].includes(id);
export const airbornePose = (a: Actor) => a.isFlying || a.unit?.id === 248;
export const wingPhase = (a: Actor) => (a.age * (wings[a.unit!.id] ?? 1.38) + a.gaitSeed * 0.25) * TAU;
export const recovery = (a: Actor) => clamp(1 - a.swing / a.recoverTime, 0, 1);
export const motionSample = (a: Actor) => {
  if (a.summonName && artId(a) > 900) {
    if (a.swing > 0) return recovery(a) < 0.46 ? 6 : 7;
    if (a.windup > 0) return a.windup < 0.53 ? 4 : 5;
    if (a.stun > 0) return 4;
    const phase = a.moving ? a.stride : a.age * 1.6 + a.gaitSeed;
    return Math.floor(phase * 2) % 4;
  }
  if (a.swing > 0) return (a.casting ? CAST + 6 : 22) + Math.min(9, recovery(a) * 10);
  if (a.stun > 0) return 41;
  if (a.windup > 0) {
    const active = !a.summonName && (a.unit!.rarity >= 2 || a.has(3)) && a.skillCD <= a.cd && a.silence <= a.cd;
    return (active ? CAST : 16) + Math.min(5, a.windup * 6);
  }
  if (a.flash > 0) return 40 + Math.min(3, Math.floor(clamp(1 - a.flash / 0.14, 0, 1) * 4));
  if (a.age < 0.26 && a.unit?.rarity === 5) return ARRIVAL + Math.min(15, (a.age / 0.26) * 16);
  if (a.age < 0.26) return a.age < 0.14 ? 44 : a.age < 0.184 ? 45 : a.age < 0.22 ? 46 : 47;
  if (a.pivot > 0 && a.moving && !airbornePose(a)) return TURN + Math.min(7, 8 * (1 - a.pivot / 0.14));
  if (a.followThrough > 0 && !a.moving) return FLOURISH + Math.min(11, 12 * clamp(1 - a.followThrough / 0.22, 0, 1));
  if (airbornePose(a)) return ((wingPhase(a) * 16) / TAU) % 16;
  if (a.moving || a.gait > 0.22) return (a.stride * 4) % 16;
  const breath = a.unit?.roleClass === 'tank' ? 0.62 : 0.81;
  return 32 + (((a.age * breath + a.gaitSeed * 0.25) * 8) % 8);
};
export const motionCell = (a: Actor) => Math.floor(motionSample(a));
export const FLOW_SIDE = 17;
export const VECTOR_SIZE = FLOW_SIDE * FLOW_SIDE * 4;
const vectors = new Map<number, Promise<Uint8Array | null>>();
export function velocityFor(id: number) {
  if (id > 900) return Promise.resolve(null);
  const cached = vectors.get(id);
  if (cached) return cached;
  const work = fetch('./assets/motion/' + id + '.bin')
    .then(async (response) => {
      if (!response.ok) return null;
      const bytes = new Uint8Array(await response.arrayBuffer());
      return bytes.length === VECTOR_SIZE * poseCount(UNITS[id].rarity) ? bytes : null;
    })
    .catch(() => null)
    .then((data) => {
      if (!data) vectors.delete(id);
      return data;
    });
  if (vectors.size >= 32) vectors.delete(vectors.keys().next().value!);
  vectors.set(id, work);
  return work;
}
const cache = new Map<number, Promise<HTMLImageElement>>();
export function motionImage(id: number) {
  const hit = cache.get(id);
  if (hit) return hit;
  const image = new Image();
  image.decoding = 'async';
  image.src = (id > 900 ? './assets/ui/spirits/' : './assets/motion/') + id + '.png';
  const task = image
    .decode()
    .then(() => {
      if (image.naturalWidth !== MOTION_W || image.naturalHeight !== sheetRows(id) * 192)
        throw Error('Motion atlas ' + id);
      return image;
    })
    .catch((error) => {
      cache.delete(id);
      throw error;
    });
  if (cache.size >= 5) cache.delete(cache.keys().next().value!);
  cache.set(id, task);
  return task;
}
export const warmMotion = (deck: number[]) => {
  for (const id of deck) {
    if (spiritId(id)) void battleImage(spiritId(id)).catch(() => {});
    void battleImage(id).catch(() => {});
    void velocityFor(id);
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
export function battleImage(id: number) {
  const cached = battleCache.get(id);
  if (cached) return cached;
  const job = new Promise<CanvasImageSource>((resolve, reject) => {
    decodeQueue.push(() => {
      decoding++;
      void motionImage(id)
        .then(async (image) => {
          if (typeof createImageBitmap === 'function') {
            try {
              return await createImageBitmap(image, {
                resizeWidth: GPU_W,
                resizeHeight: TILE * sheetRows(id),
                resizeQuality: 'high',
              });
            } catch {
              /* WebKit may reject the resize options. */
            }
          }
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
    battleCache.delete(id);
    throw error;
  });
  if (battleCache.size >= 22) battleCache.delete(battleCache.keys().next().value!);
  battleCache.set(id, job);
  return job;
}

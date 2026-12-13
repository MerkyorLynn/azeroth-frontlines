import type { Actor } from './CombatSim';
import { UNITS } from '../data/units';
import { poseCount, packedRows, packedCount, TURN, CAST, FLOURISH, ARRIVAL } from '../data/motionLayout';
import { clamp } from './geometry';

// Width stays fixed. The high tiers have four unused cells in the last row.
export const MOTION_W = 1536,
  MOTION_H = 13 * 192;
export const spiritId = (id: number) => (id === 244 ? 901 : id === 136 || id === 144 ? 902 : 0);
export const artId = (a: Actor) =>
  a.summonName === '水元素' ? 901 : a.summonName === '亡灵军团' || a.summonName === '冰霜死灵' ? 902 : a.unit!.id;
export const sheetRows = (id: number) => (id > 900 ? 1 : packedRows(UNITS[id].rarity));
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
const painted=new Set([101,103,104,114,118,119,120,122,124,147,149,150,201,203,204,206,217,218,219,220,221,222,246,247]);
export const paintingKey=(id:number,origins:readonly number[])=>painted.has(id)?id:
  ([136,144,145,244].includes(id)&&origins.includes(id)?1000+id:0);
export const strokeTime=(a:Actor)=>{
  if(a.swing>0)return 11+Math.min(4.99,5*recovery(a));
  if(a.windup>0)return 8+Math.min(2.99,a.windup*3);
  if(a.stun>0 || a.flash>0)return 14;
  if(airbornePose(a))return ((wingPhase(a)*8)/TAU)%8;
  if(a.moving||a.gait>.22)return (a.stride*2)%8;
  // A subtle weight shift between recovery and the planted idle.
  return 15.69+.3*Math.sin(a.age*2.45+a.gaitSeed);
};
const vectors = new Map<number, Promise<Uint8Array | null>>();
export function velocityFor(id: number, study = false, paint=0) {
  if (id > 900) return Promise.resolve(null);
  const key = study ? -id : paint ? paint+2000 : id;
  const cached = vectors.get(key);
  if (cached) return cached;
  const work = fetch(paint?'./assets/motion/era/'+paint+'.bin':'./assets/motion/' + id + (study ? '.study.bin' : '.bin?v=2'))
    .then(async (response) => {
      if (!response.ok) return null;
      if (!response.body) return null;
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      const n = poseCount(UNITS[id].rarity);
      return bytes.length === VECTOR_SIZE * (paint ? 16 : study ? n : packedCount(n)) ? bytes : null;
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
export const warmMotion = (deck: number[], origins:readonly number[]=[]) => {
  for (const id of deck) {
    if (spiritId(id)) void battleImage(spiritId(id)).catch(() => {});
    const paint=paintingKey(id,origins);
    void battleImage(id,paint).catch(() => {});
    void velocityFor(id,false,paint);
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
export function battleImage(id: number, paint=0) {
  const key=paint?paint+2000:id;
  const cached = battleCache.get(key);
  if (cached) return cached;
  const job = new Promise<CanvasImageSource>((resolve, reject) => {
    decodeQueue.push(() => {
      decoding++;
      const url=paint?'./assets/motion/era/'+paint+'.webp':
        id>900?'./assets/ui/spirits/'+id+'.webp':'./assets/motion/'+id+'.webp';
      const fallback=async()=>{const image=new Image();image.decoding='async';image.src=url;await image.decode();return image};
      const decode=async()=>{
        if(typeof createImageBitmap!=='function')return fallback();
        const response=await fetch(url);
        if(!response.ok)throw Error('Atlas HTTP '+response.status);
        return createImageBitmap(await response.blob()).catch(fallback);
      };
      void decode().then(image=>{
        if(image.width!==GPU_W||image.height!==(paint?2:sheetRows(id))*TILE)
          throw Error('Motion atlas '+id);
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
  if (battleCache.size >= 22) battleCache.delete(battleCache.keys().next().value!);
  battleCache.set(key, job);
  return job;
}

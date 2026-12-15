// The physical cells are the clock. The baker, battle, canvas fallback and
// rehearsal all use the same indices, including the four companion sheets.
// Immutable motion URLs. Only regenerated WebP / flow pairs move together.
export const V24_MOTION: ReadonlySet<number> = new Set([
  125, 126, 127, 133, 134, 135, 136, 138, 139, 140, 142, 143,
  226, 227, 229, 236, 237, 238, 240, 242, 243, 244, 245, 1136, 1244,
]);
export const V33_MOTION: ReadonlySet<number> = new Set([151,152,153,154,251,252,253,254,903,904]);
export const motionVersion = (key: number) =>
  key === 119 ? 'v35' : key === 151 || key === 253 ? 'v34' : V33_MOTION.has(key) ? 'v33' : V24_MOTION.has(key) ? 'v24' : 'v18';

function layout(mythic: boolean) {
  const skill = mythic ? 28 : 26,
    land = mythic ? 44 : 38,
    turn = mythic ? 50 : 41;
  const idle = mythic ? 54 : 43,
    hit = mythic ? 60 : 46,
    count = mythic ? 64 : 48;
  const attack = 16,
    strike = mythic ? 20 : 19,
    release = mythic ? 34 : 30;
  const cuts = new Set([
    strike - 1,
    strike,
    strike + 1,
    skill - 1,
    release - 1,
    release,
    release + 1,
    land - 1,
    turn - 1,
    idle - 1,
  ]);
  const next = Array.from({ length: count }, (_, k) =>
    k === 15 ? 0 : k === hit - 1 ? idle : k >= hit || cuts.has(k) ? k : k + 1,
  );
  return { attack, strike, skill, release, land, turn, idle, hit, count, next };
}
const common = layout(false),
  red = layout(true);
export const layoutFor = (rarity: number) => (rarity === 5 ? red : common);
export type MotionLayout = ReturnType<typeof layoutFor>;
export const poseCount = (rarity: number) => layoutFor(rarity).count;
export const poseRows = (rarity: number) => poseCount(rarity) / 8;

// One exact integer inside the instance attribute. The vertex shader
// unpacks the two addressing values before rasterization.
export function address(row: number, sample: number, layout: MotionLayout) {
  return row + 512 * layout.next[Math.floor(sample)];
}

// A double just below 16 can become the first attack cell when written
// to a Float32 instance attribute. Resolve the boundary before packing
// both attributes, including authored loops and hard holds.
export function textureSample(time: number, layout: MotionLayout) {
  const k = Math.floor(time);
  const packed = Math.fround(time);
  return packed >= k + 1 ? layout.next[k] : packed;
}

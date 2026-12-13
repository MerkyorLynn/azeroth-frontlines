// Inclusive starts. Windup ends before the hard contact key of each attack.
export const poseCount = (rarity: number) => (rarity === 5 ? 100 : rarity === 4 ? 84 : 72);
export const poseRows = (rarity: number) => Math.ceil(poseCount(rarity) / 8);
export const TURN = 48,
  CAST = 56,
  FLOURISH = 72,
  ARRIVAL = 84;

// Physical atlas order. The original playback clock never changes. Keep
// flinches, landings and both sides of the strike discontinuities intact.
export const keys = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 21, 22, 24, 27, 31, 32, 34, 36, 38, 40, 41, 42, 43,
  44, 45, 46, 47, 48, 50, 53, 55, 56, 58, 60, 61, 62, 64, 67, 71, 72, 74, 76, 78, 81, 83, 84, 86, 88, 90, 92, 93, 94,
  96, 98, 99,
];
export const packedCount = (frames: number) => keys.filter((k) => k < frames).length;
const clock = Array.from({ length: 100 }, (_, n) => keys.filter((k) => k <= n).length - 1);
export function packedSample(time: number) {
  const k = clock[Math.min(99, Math.max(0, Math.floor(time)))];
  const start = keys[k];
  if ([21, 31, 55, 61, 71, 83, 99].includes(start) || (start >= 40 && start < 48)) return k;
  return k + Math.min(0.99999, Math.max(0, (time - start) / (keys[k + 1] - start)));
}
export const packedRows = (rarity: number) => Math.ceil(packedCount(poseCount(rarity)) / 8);

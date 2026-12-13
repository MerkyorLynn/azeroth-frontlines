// Inclusive starts. Windup ends before the hard contact key of each attack.
export const poseCount = (rarity: number) => (rarity === 5 ? 100 : rarity === 4 ? 84 : 72);
export const poseRows = (rarity: number) => Math.ceil(poseCount(rarity) / 8);
export const TURN = 48,
  CAST = 56,
  FLOURISH = 72,
  ARRIVAL = 84;

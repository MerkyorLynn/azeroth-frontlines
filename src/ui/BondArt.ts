import { BONDS } from '../data/bonds';

// The roster follows the same pair and reinforcement definitions as combat.
const roster = new Set(BONDS.flatMap(({ ids, bonus }) => [...ids, ...bonus]));

export const isBondHero = (id: number) => roster.has(id);
export const bondPortrait = (id: number) => './assets/ui/retina/' + id + '.webp?v=29';

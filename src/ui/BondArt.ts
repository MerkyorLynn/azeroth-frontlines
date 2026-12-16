import { BONDS } from '../data/bonds';
import { isExpansion } from '../data/units';

// The roster follows the same pair and reinforcement definitions as combat.
const roster = new Set(BONDS.flatMap(({ ids, bonus }) => [...ids, ...bonus]));

export const isBondHero = (id: number) => roster.has(id);
export const bondArtVersion = (id: number) => id === 227 || id === 235 ? 37 : id === 151 || id === 253 ? 34 : isExpansion(id) ? 33 : 29;
export const bondPortrait = (id: number) => './assets/ui/retina/' + id +
  (id === 151 || id === 251 ? '-card' : '') + '.webp?v=' + bondArtVersion(id);

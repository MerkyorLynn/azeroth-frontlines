import type { Actor, Side } from './CombatSim';
import { BRIDGE_X, BRIDGE_SPAN } from './geometry';

export const SIGILS = {
  spring: { label: '灵泉', effect: '圣水 +2', color: '#df94ff' },
  rider: { label: '战鼓', effect: '骑兵支援', color: '#ffcb68' },
  frost: { label: '霜环', effect: '同路冰封', color: '#7df3ff' },
} as const;
export type Sigil = keyof typeof SIGILS;
const waves: { start: number; pair: [Sigil, Sigil] }[] = [
  { start: 22, pair: ['spring', 'rider'] },
  { start: 64, pair: ['rider', 'frost'] },
  { start: 100, pair: ['frost', 'spring'] },
];
export const windowSec = 16,
  sealSeconds = 7;
export class BridgeSigils {
  round = -1;
  readonly counts: [number, number] = [0, 0];
  readonly claimed: (Side | null)[] = [null, null];
  get pair() {
    return waves[this.round]?.pair;
  }
  get until() {
    return this.round < 0 ? 0 : waves[this.round].start + windowSec;
  }
  get next() {
    return waves[this.round + 1]?.start;
  }
  active(t: number) {
    return this.round >= 0 && t < this.until && this.claimed.includes(null);
  }
  update(t: number, units: Actor[], award: (side: Side, x: number, sigil: Sigil) => void) {
    if (this.next !== undefined && t >= this.next) {
      this.round++;
      this.claimed.fill(null);
    }
    if (!this.active(t)) return;
    // Resolve from a single snapshot. Equidistant enemies contest the seal
    // until one moves closer, independent of the order of the unit array.
    for (let lane = 0; lane < 2; lane++) {
      if (this.claimed[lane] !== null) continue;
      const x = lane ? BRIDGE_X : -BRIDGE_X;
      let best = Infinity,
        owner: Side | null = null,
        contested = false;
      for (const a of units) {
        if (
          a.hp <= 0 ||
          a.fixed ||
          a.isFlying ||
          a.age < 0.26 ||
          Math.abs(a.x - x) > BRIDGE_SPAN + 0.18 ||
          Math.abs(a.z) > 0.72 ||
          this.claimed.includes(a.side)
        )
          continue;
        const d = Math.abs(a.z);
        if (d < best - 0.0001) {
          best = d;
          owner = a.side;
          contested = false;
        } else if (Math.abs(d - best) <= 0.0001 && a.side !== owner) contested = true;
      }
      if (owner !== null && !contested) {
        this.claimed[lane] = owner;
        this.counts[owner]++;
        award(owner, x, this.pair[lane]);
      }
    }
  }
}

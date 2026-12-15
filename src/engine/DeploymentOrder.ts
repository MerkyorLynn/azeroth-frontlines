import { UNITS } from '../data/units';
import type { CombatSim } from './CombatSim';

export const MAX_RESERVE = 3.5;
export const canReserve = (gap: number) => gap > 0 && gap <= MAX_RESERVE;
type Position = Pick<CombatSim, 'canDeploy' | 'queue' | 'energy' | 'phase' | 'result'>;
export type OrderEnd = 'cancel' | 'replace' | 'expired' | 'deployed';

// An intent holds neither funds nor a live card reference. The authoritative
// deployment path will charge and rotate the hand only at the execution tick.
export class DeploymentOrder {
  slot = -1;
  id = 0;
  x = 0;
  z = 0;
  cost = 0;
  initialGap = 0;
  get active() { return this.slot !== -1; }

  reserve(s: Position, slot: number, x: number, z: number) {
    if (s.result || s.phase !== 'combat' || !Number.isInteger(slot) || slot < 0 || slot > 3 ||
        !Number.isFinite(x) || !Number.isFinite(z) || !s.canDeploy(0, x, z)) return false;
    const id = s.queue[slot], cost = UNITS[id]?.elixirCost;
    const gap = cost - s.energy;
    if (!canReserve(gap)) return false;
    if (slot !== this.slot || id !== this.id) this.initialGap = gap;
    this.slot = slot;
    this.id = id;
    this.cost = cost;
    this.x = x;
    this.z = z;
    return true;
  }

  check(s: Position) {
    if (!this.active) return 'idle';
    if (s.result || s.phase !== 'combat' || s.queue[this.slot] !== this.id ||
        UNITS[this.id].elixirCost !== this.cost || !s.canDeploy(0, this.x, this.z)) return 'expired';
    return s.energy < this.cost ? 'waiting' : 'ready';
  }

  clear() {
    this.slot = -1;
    this.id = this.cost = this.initialGap = this.x = this.z = 0;
  }
}

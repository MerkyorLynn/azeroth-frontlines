import type { CombatSim } from '../engine/CombatSim';
import { BANK, BRIDGE_X, EDGE_X, clamp, type Point } from '../engine/geometry';

// Only called after the normal projection (including any open pocket) failed.
export function earlyDropFallback(sim: CombatSim, raw: Point, slot = 0): Point | undefined {
  if (sim.mode !== 'campaign' || sim.rapid || sim.opts.pvp || sim.stage > 3 ||
      raw.z >= 0 || !Number.isFinite(raw.x + raw.z)) return;
  const lane = Math.sign(raw.x || (slot < 2 ? -1 : 1));
  const x = clamp(lane * BRIDGE_X, -EDGE_X, EDGE_X);
  // Match the own-bank margin used by deploymentPoint, then step inland.
  for (let step = 1; step <= 5; step++) {
    const z = BANK + step * 0.04;
    if (sim.canDeploy(0, x, z)) return { x, z };
  }
}

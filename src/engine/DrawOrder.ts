import type { Actor } from './CombatSim';

// Stable insertion into a match-local buffer. Tiny battle rosters do not need
// an Array.sort work array. Keep simulation order for ties, including clones.
export function drawOrder(units: readonly Actor[], out: Actor[], airLast: boolean) {
  let count = 0;
  for (const actor of units) {
    if (actor.hp <= 0) continue;
    let i = count++;
    const flying = airLast && actor.isFlying;
    while (i > 0) {
      const previous = out[i - 1];
      if (airLast && previous.isFlying !== flying) {
        if (flying) break;
      } else if (previous.z <= actor.z) break;
      out[i--] = previous;
    }
    out[i] = actor;
  }
  out.length = count;
}

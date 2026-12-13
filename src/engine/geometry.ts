export type Point = { x: number; z: number };
export const BRIDGE_X = 4.2,
  BRIDGE_SPAN = 0.92,
  BANK = 1.6,
  POCKET_DEPTH = 4.2,
  MOUTH = 1.9;
export const WIDTH = BRIDGE_X / 0.22,
  DEPTH = BANK / 0.05;
export const EDGE_X = WIDTH * 0.4,
  EDGE_Z = DEPTH * 0.4;
export const PRINCESS_Z = DEPTH * 0.27,
  KING_Z = DEPTH * 0.35;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const laneAt = (x: number) => (x < 0 ? -BRIDGE_X : BRIDGE_X);
export const inRiver = ({ x, z }: Point) => Math.abs(z) <= BANK && (Math.abs(x) < 3 || Math.abs(x) > 5.4);
export type Mover = Point & { isFlying: boolean; lane: number; crossing: number };
export function clampGroundPositionOutOfRiver(a: Point & { isFlying: boolean }, previousZ = a.z) {
  a.x = clamp(a.x, -EDGE_X, EDGE_X);
  a.z = clamp(a.z, -EDGE_Z, EDGE_Z);
  if (a.isFlying || !inRiver(a)) return;
  if (Math.abs(Math.abs(a.x) - BRIDGE_X) < 1.55) a.x = Math.sign(a.x) * clamp(Math.abs(a.x), 3, 5.4);
  else a.z = (Math.sign(previousZ) || 1) * (BANK + 0.001);
}
// Split sudden displacement too, so a knockback cannot tunnel between banks.
export function displace(a: Mover, dx: number, dz: number) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.22));
  for (let i = 0; i < steps; i++) {
    const z = a.z;
    a.x += dx / steps;
    a.z += dz / steps;
    clampGroundPositionOutOfRiver(a, z);
  }
}
// A deployed pair uses two different files inside the same legal bridge corridor.
function bridgeX(a: Mover, file: number) {
  return a.lane + (file ? 0.81 * file : clamp(a.x - a.lane, -BRIDGE_SPAN, BRIDGE_SPAN));
}
export function waypoint(a: Mover, t: Point, file = 0): Point {
  if (a.isFlying) return t;
  if (a.crossing) {
    if (a.z * a.crossing < MOUTH - 0.025)
      return { x: bridgeX(a, file), z: MOUTH * a.crossing };
    a.crossing = 0;
  }
  // Steer out of a bridge before changing lanes, even when the target disappears.
  if (Math.abs(a.z) <= BANK) {
    a.lane = laneAt(a.x);
    a.crossing = Math.sign(t.z - a.z) || Math.sign(t.z) || 1;
    return { x: clamp(a.x, a.lane - BRIDGE_SPAN, a.lane + BRIDGE_SPAN), z: a.crossing * MOUTH };
  }
  if (Math.sign(a.z) !== Math.sign(t.z) || Math.abs(t.z) <= BANK) {
    const leftCost = Math.abs(a.x + BRIDGE_X) + 0.55 * Math.abs(t.x + BRIDGE_X);
    const rightCost = Math.abs(a.x - BRIDGE_X) + 0.55 * Math.abs(t.x - BRIDGE_X);
    a.lane = Math.abs(t.z) <= BANK ? laneAt(t.x) : leftCost <= rightCost ? -BRIDGE_X : BRIDGE_X;
    const bank = Math.sign(a.z) || 1;
    const bx = bridgeX(a, file);
    if (Math.abs(a.x - bx) > 0.08)
      return { x: bx, z: bank * Math.max(MOUTH, Math.min(Math.abs(a.z), MOUTH + 0.35)) };
    a.crossing = -bank;
    return { x: bx, z: MOUTH * a.crossing };
  }
  return t;
}
// The board, pointer and shader use one orthographic projection.
export const screenX = (x: number) => 0.5 + x / WIDTH;
export const screenZ = (z: number) => 0.5 + z / DEPTH;
export const ground = (u: number, v: number) => ({ x: (u - 0.5) * WIDTH, z: (v - 0.5) * DEPTH });

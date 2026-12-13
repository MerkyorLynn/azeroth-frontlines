import type { Sheet } from '../src/data/sprites';
import type { UnitDefinition } from '../src/types';
interface Pixels {
  width: number;
  data: Uint8Array | Uint8ClampedArray;
}
export function drawAtlas(
  u: UnitDefinition,
  sheet: Sheet,
  row: number,
  png: Pixels,
  stride?: Pixels,
): { width: number; height: number; data: Uint8Array<ArrayBuffer>; frames: number };

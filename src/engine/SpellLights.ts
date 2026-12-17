import { Color } from 'three';

// The six uniforms belong to one field. Insert in descending priority and
// keep traversal order for ties. Only convert colours for accepted lights.
export const MAX_LIGHTS = 6;
export class SpellLights {
  readonly lightCount = { value: 0 };
  readonly lightPos = { value: new Float32Array(MAX_LIGHTS * 4) };
  readonly lightCol = { value: new Float32Array(MAX_LIGHTS * 3) };
  private readonly ranks = new Float32Array(MAX_LIGHTS);
  private readonly linear = new Color();

  clear() { this.lightCount.value = 0; }

  offer(x: number, y: number, z: number, radius: number, rgb: number,
        energy: number, priority = 1) {
    if (energy <= .015 || radius <= 0) return;
    const count = this.lightCount.value, ranks = this.ranks;
    const score = Math.fround(energy * priority);
    if (count === MAX_LIGHTS && score <= ranks[count - 1]) return;
    const p = this.lightPos.value, c = this.lightCol.value;
    let i = Math.min(count, MAX_LIGHTS - 1);
    for (; i > 0 && score > ranks[i - 1]; --i) {
      ranks[i] = ranks[i - 1];
      const j = i * 4, k = i * 3;
      p[j] = p[j - 4]; p[j + 1] = p[j - 3]; p[j + 2] = p[j - 2]; p[j + 3] = p[j - 1];
      c[k] = c[k - 3]; c[k + 1] = c[k - 2]; c[k + 2] = c[k - 1];
    }
    ranks[i] = score;
    const j = i * 4, k = i * 3, tint = this.linear.setHex(rgb);
    p[j] = x; p[j + 1] = y; p[j + 2] = z; p[j + 3] = radius;
    c[k] = tint.r * energy; c[k + 1] = tint.g * energy; c[k + 2] = tint.b * energy;
    if (count < MAX_LIGHTS) this.lightCount.value++;
  }
}

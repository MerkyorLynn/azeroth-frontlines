import * as T from 'three';
import { ALL_SHEETS, loaded, portraits, spriteFor } from '../data/sprites';

export type Frame = { texture: T.Texture; geometry: T.PlaneGeometry };

// Frames have independent UVs, never independent texture versions. Marking a
// cloned Texture dirty also marks its shared Source dirty in Three.js.
export class Atlas {
  private frames = new Map<string, Frame[]>();
  private textures = new Map<string, T.Texture>();
  cell(kit: string, right: boolean) {
    const cell = spriteFor(kit, right);
    return loaded.has(cell.sheet.name) ? cell : portraits[kit];
  }
  private texture(name: string) {
    const img = loaded.get(name);
    if (!img) return;
    let tex = this.textures.get(name);
    if (!tex) {
      tex = new T.Texture(img);
      tex.colorSpace = T.SRGBColorSpace;
      tex.minFilter = T.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      this.textures.set(name, tex);
    }
    return tex;
  }
  warm(renderer: T.WebGLRenderer, kits: Set<string>) {
    for (const s of ALL_SHEETS) {
      if (!s.rows.some((kit) => kits.has(kit))) continue;
      const texture = this.texture(s.name);
      if (texture) renderer.initTexture(texture);
    }
  }
  get(name: string, index: number) {
    const texture = this.texture(name);
    if (!texture) return;
    let frames = this.frames.get(name);
    if (!frames) {
      frames = [];
      this.frames.set(name, frames);
    }
    if (!frames[index]) {
      const sheet = ALL_SHEETS.find((s) => s.name === name);
      const cols = sheet?.cols ?? (name === 'towersNorth' ? 2 : 3),
        rows = sheet?.rows.length ?? 2;
      const width = texture.image.naturalWidth,
        height = texture.image.naturalHeight;
      const w = width / cols,
        h = height / rows;
      const x = ((index % cols) * w + 0.5) / width,
        y = 1 - ((1 + Math.floor(index / cols)) * h - 0.5) / height;
      const geometry = new T.PlaneGeometry();
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, x + (uv.getX(i) * (w - 1)) / width, y + (uv.getY(i) * (h - 1)) / height);
      frames[index] = { texture, geometry };
    }
    return frames[index];
  }
  dispose() {
    this.frames.forEach((cells) => cells.forEach((f) => f.geometry.dispose()));
    this.textures.forEach((t) => t.dispose());
    this.frames.clear();
    this.textures.clear();
  }
}

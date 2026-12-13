import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { PNG } from 'pngjs';
import { measureFlow, gridSide as grid } from './pose-tracking.mjs';
const speed = 4 * grid * grid;
const folder = process.env.MOTION_OUT || 'public/assets/motion';
const ids = readdirSync(folder)
  .filter((s) => /^\d+\.png$/.test(s))
  .sort();
const file = folder + '/atlas.json';
const previous = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const hash = (b) => createHash('sha256').update(b).digest('hex');
const manifest = {};
function cell(data, i) {
  const p = Buffer.alloc(192 * 192 * 4);
  for (let y = 0; y < 192; y++) {
    const k = (((i >> 3) * 192 + y) * 1536 + (i % 8) * 192) * 4;
    data.copy(p, y * 192 * 4, k, k + 192 * 4);
  }
  return p;
}
// Logical frames per atlas. Rare tiers leave four transparent cells in
// the last row, outside every playback range and outside the vector data.
function bake(image, frames) {
  const png = PNG.sync.read(image);
  const cells = Array.from({ length: frames }, (_, i) => cell(png.data, i));
  const pixels = Buffer.alloc(speed * frames, 128);
  for (let i = 0; i < frames; i++) {
    // Entry, flinch, the actual release and the last recovery pose are hard keys.
    if ([21, 31, 55, 61, 71, 83, 99].includes(i) || (i >= 40 && i <= 47)) continue;
    const next = i === 15 ? 0 : i === 39 ? 32 : i + 1;
    measureFlow(cells[i], cells[next]).copy(pixels, i * speed);
  }
  return pixels;
}
if (ids.length !== 100) throw Error('Expected 100 units, got ' + ids.length);
for (const [idx, name] of ids.entries()) {
  const id = +name.split('.')[0],
    path = folder + '/' + id + '.bin';
  const image = readFileSync(folder + '/' + name),
    key = hash(image);
  const frames = { 9: 72, 11: 84, 13: 100 }[image.readUInt32BE(20) / 192];
  if (!frames) throw Error('Unrecognized atlas ' + id);
  const ok =
    previous[id]?.frames === frames &&
    previous[id]?.art === key &&
    existsSync(path) &&
    hash(readFileSync(path)) === previous[id]?.vectors;
  if (!ok) {
    if (process.argv.includes('--verify')) throw Error('Motion data missing or stale: ' + name);
    writeFileSync(path, bake(image, frames));
  }
  const buf = readFileSync(path);
  if (buf.length !== frames * speed || !buf.some((x) => x !== 128)) throw Error('Bad velocity data ' + id);
  manifest[id] = { frames, art: key, vectors: hash(buf) };
  if ((idx + 1) % 5 === 0) console.log(idx + 1, '/', ids.length, id);
}
if (!process.argv.includes('--verify')) writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');

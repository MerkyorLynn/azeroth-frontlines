// 72 / 84 / 100 poses per actor. The input artwork and all project portraits stay intact.
// Each piece is sampled in its own bind space, then composited in depth order.
import { skeleton, legLines, hooves, axles, propLimits, footContours } from './rigs.mjs';
import { PNG } from 'pngjs';
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const code = await build({
  stdin: {
    contents:
      "export {poseCount,poseRows} from './src/data/motionLayout'; export {UNITS} from './src/data/units'; export {spriteFor} from './src/data/sprites';",
    resolveDir: process.cwd(),
  },
  write: false,
  bundle: true,
  platform: 'node',
  format: 'esm',
});
const { UNITS, spriteFor, poseCount, poseRows } = await import(
  'data:text/javascript;base64,' + Buffer.from(code.outputFiles[0].text).toString('base64')
);
const S = 192,
  W = 8 * S,
  H = (rarity) => S * poseRows(rarity),
  floor = 174,
  TAU = 2 * Math.PI;
const directory = process.env.MOTION_OUT || '.motion-cache';
const source = new Map();
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

import { execFileSync } from 'node:child_process';
import { drawAtlas, bounds } from './pose-core.mjs';
const make = () => Buffer.alloc(S * S * 4);
const index = (x, y) => (y * S + x) * 4;
function bake(u) {
  const { sheet, row } = spriteFor(u.kit, true);
  if (!source.has(sheet.name))
    source.set(sheet.name, PNG.sync.read(readFileSync('tools/source/sprites/' + sheet.name + '.png')));
  const stride =
    (u.rarity === 4 || u.rarity === 3 || u.id === 125)
      ? PNG.sync.read(
          execFileSync('dwebp', ['public/assets/strides/' + u.id + '.webp', '-quiet', '-o', '-'], {
            maxBuffer: 4000000,
          }),
        )
      : undefined;
  const result = drawAtlas(u, sheet, row, source.get(sheet.name), stride);
  if (result.frames !== poseCount(u.rarity)) throw Error('Frame count ' + u.id);
  const atlas = new PNG({ width: W, height: result.height });
  atlas.data.set(result.data);
  const data = PNG.sync.write(atlas, { deflateLevel: 7 });
  writeFileSync(directory + '/' + u.id + '.png', data);
}
// Connected components for the occluded boots. Other kits intentionally
// carry independent lights, branches, crystals or particles.
function checkContours(cell, id, frame) {
  const pending = new Int32Array(S * S);
  const active = new Uint8Array(S * S);
  for (let p = 0; p < active.length; p++) active[p] = Number(cell[p * 4 + 3] >= 60);
  const islands = [];
  for (let k = 0; k < active.length; k++) {
    if (!active[k]) continue;
    pending[0] = k;
    active[k] = 0;
    let read = 0,
      size = 1,
      loX = S,
      loY = S,
      hiX = 0,
      hiY = 0;
    while (read < size) {
      const p = pending[read++],
        x = p % S,
        y = Math.floor(p / S);
      loX = Math.min(loX, x);
      hiX = Math.max(hiX, x);
      loY = Math.min(loY, y);
      hiY = Math.max(hiY, y);
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const neighbor = p + j * S + i;
          if (active[neighbor]) {
            active[neighbor] = 0;
            pending[size++] = neighbor;
          }
        }
    }
    if (size >= 12) islands.push({ size, w: hiX - loX + 1, h: hiY - loY + 1 });
  }
  islands.sort((a, b) => b.size - a.size);
  for (const { size, w, h } of islands.slice(1)) {
    if (size >= 150 || (Math.max(w, h) >= 12 && Math.max(w, h) >= 4 * Math.min(w, h)))
      throw Error('Detached pixels in ' + id + ' cell ' + frame);
  }
}
function audit(id) {
  const bytes = readFileSync(directory + '/' + id + '.png'),
    img = PNG.sync.read(bytes);
  if (img.width !== W || img.height !== H(UNITS[id].rarity) || img.depth !== 8 || img.colorType !== 6)
    throw Error('Format ' + id);
  const frames = new Map();
  const cell = make();
  for (let i = 0; i < poseCount(UNITS[id].rarity); i++) {
    for (let y = 0; y < S; y++) {
      const off = 4 * (((i >> 3) * S + y) * W + (i % 8) * S);
      img.data.copy(cell, y * S * 4, off, off + S * 4);
    }
    const { x0, y0, x1, y1 } = bounds(cell);
    if (x0 < 5 || x1 > 186 || y0 < 14 || y1 !== floor) throw Error('Bounds ' + id + ' ' + i);
    if (footContours[id] && (i < 16 || (i >= 32 && i < 40))) checkContours(cell, id, i);
    // When the rotor is edge-on, no tip can remain at its extended bind position.
    // Test both half-turns and both idle passes above the cockpit.
    if (id === 212 && [4, 12, 34, 38].includes(i)) {
      for (let y = 24; y < 66; y++)
        for (let x = 0; x < S; x++)
          if ((x < 65 || x > 123) && cell[index(x, y) + 3] > 14) throw Error('Residual rotor tip in cell ' + i);
    }
    const key = digest(cell);
    if (frames.has(key)) throw Error('Repeated frame ' + id + ' ' + frames.get(key) + ' ' + i);
    frames.set(key, i);
  }
  return bytes.length;
}

// BEGIN PROCESS
mkdirSync(directory, { recursive: true });
let total = 0,
  sourceFrames = 0,
  totalFrames = 0,
  n = 0;
const targets = Object.values(UNITS).filter(
  (u) => !process.env.MOTION_IDS || process.env.MOTION_IDS.split(',').includes(String(u.id)),
);
if (!targets.length) throw Error('No motion targets');
const errors = [];
for (const u of targets) {
  try {
    if (!process.argv.includes('--verify')) bake(u);
    total += audit(u.id);
    totalFrames += poseCount(u.rarity);
    sourceFrames += spriteFor(u.kit, true).sheet.cols;
  } catch (e) {
    console.error(u.id, e.message);
    errors.push(u.id);
  }
  if (++n % 10 === 0) console.log('Examined', n, '/', targets.length);
}
console.log({ units: n, sourceFrames, frames: totalFrames, bytes: total, errors });
if (errors.length) process.exitCode = 1;

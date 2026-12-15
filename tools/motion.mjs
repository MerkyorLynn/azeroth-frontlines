// Offline master generation and independent audit of every physical cell.
import { apply as gradeQueen } from './skin-grade.cjs';
import { mageHeight } from './mage-poses.mjs';
import { checkContours } from './contours.mjs';
import { spiritAnchors } from './summons.mjs';
import { PNG } from 'pngjs';
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const code = await build({
  stdin: {
    contents:
      "export {poseCount,poseRows,motionVersion} from './src/data/motionLayout'; export {UNITS} from './src/data/units'; export {spriteFor} from './src/data/sprites';",
    resolveDir: process.cwd(),
  },
  write: false,
  bundle: true,
  platform: 'node',
  format: 'esm',
});
const { UNITS, spriteFor, poseCount, poseRows, motionVersion } = await import(
  'data:text/javascript;base64,' + Buffer.from(code.outputFiles[0].text).toString('base64')
);
const S = 192,
  W = 8 * S,
  H = (rarity) => S * poseRows(rarity),
  floor = 174,
  TAU = 2 * Math.PI;
const directory = process.env.MOTION_OUT || '.motion-cache/v24';
const source = new Map();
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

import { execFileSync } from 'node:child_process';
import { drawAtlas, bounds } from './pose-core.mjs';
const make = () => Buffer.alloc(S * S * 4);
const index = (x, y) => (y * S + x) * 4;
function anchors(id) {
  const correction = 'tools/art/v24/' + id + '-cast.png';
  const source = existsSync(correction) ? correction : 'tools/art/v21/' + id + '-cast.png';
  const img = PNG.sync.read(readFileSync(existsSync(source) ? source : 'tools/art/v17/' + id + '.png'));
  const count = img.width / S;
  if (img.height !== S || count !== (UNITS[id % 1000].rarity === 5 ? 4 : 2)) throw Error('Missing cast keys ' + id);
  return Array.from({ length: count }, (_, k) => {
    const p = new PNG({ width: S, height: S });
    PNG.bitblt(img, p, k * S, 0, S, S, 0, 0);
    return p.data;
  });
}
const load = (file) => PNG.sync.read(readFileSync(file));
function newStride(id) {
  if (motionVersion(id) !== 'v24') return;
  const img = load('tools/art/v24/' + id + '.png');
  if (img.width !== W || img.height !== 2 * S || img.colorType !== 6 || img.depth !== 8)
    throw Error('Missing 8 x 2 RGBA walk cycle ' + id);
  return img;
}

// Only the present-day queen uses the moonlit grade. This operation preserves
// the painted silhouettes and is never run on the living ranger (1136).
function shaded(data, id) {
  if (id !== 136) return data;
  const mask = load('tools/art/v24/136-skin.png');
  if (mask.width !== W || mask.height !== 8 * S) throw Error('Skin mask must match all 64 poses');
  const weights = Buffer.alloc(data.length / 4);
  for (let i = 0; i < weights.length; ++i) weights[i] = mask.data[i * 4];
  const out = Buffer.from(data);
  gradeQueen(data, weights, out, 4);
  return out;
}

function bake(u, id) {
  if (['v33', 'v34', 'v35'].includes(motionVersion(id))) {
    const keys = load('tools/art/v33/' + id + '.png');
    if (keys.width !== W || keys.height !== 2*S) throw Error('Invalid key strip ' + id);
    keys.v33 = true;
    const cast = Array.from({length: 4}, (_,i) => {
      const tile = new PNG({width:S,height:S});
      PNG.bitblt(keys,tile,(i+4)*S,S,S,S,0,0);
      return tile.data;
    });
    const poses = drawAtlas(u, null, 0, null, null, keys, cast, null, id);
    const grid = new PNG({width:W,height:poses.height});
    grid.data.set(poses.data);
    writeFileSync(directory+'/'+id+'.png', PNG.sync.write(grid, {deflateLevel:5}));
    return;
  }
  const companion = id === 901 || id === 902;
  const updated = 'tools/art/v21/' + id + '.png';
  const master = existsSync(updated) ? updated : 'tools/art/epochs/' + id + '.png';
  const custom = existsSync(master);
  const { sheet, row } = spriteFor(u.kit, true);
  if (!source.has(sheet.name)) source.set(sheet.name, load('tools/source/sprites/' + sheet.name + '.png'));
  const gait = 'tools/art/v17/march/' + id + '.png';
  const stride = existsSync(gait)
    ? load(gait)
    : !custom && !companion && existsSync('public/assets/strides/' + id + '.webp')
      ? PNG.sync.read(
          execFileSync('dwebp', ['public/assets/strides/' + id + '.webp', '-quiet', '-o', '-'], { maxBuffer: 4000000 }),
        )
      : undefined;
  const walk = newStride(id);
  const actionPath = 'tools/art/v24/' + id + '-attack.png';
  const action = existsSync(actionPath) ? load(actionPath) : undefined;
  if (action && (!walk || u.rarity !== 5 || action.width !== W || action.height !== S))
    throw Error('Invalid attack row ' + id);
  const result = drawAtlas(
    u,
    sheet,
    row,
    source.get(sheet.name),
    stride,
    custom ? load(master) : undefined,
    companion ? undefined : anchors(id),
    companion ? spiritAnchors(id) : undefined,
    id,
    walk,
    action,
  );
  if (result.frames !== poseCount(u.rarity)) throw Error('Frame count ' + id);
  const atlas = new PNG({ width: W, height: result.height });
  if (id === 136) {
    atlas.data.set(result.data);
    writeFileSync(directory + '/136-flow-source.png', PNG.sync.write(atlas, { deflateLevel: 5 }));
  }
  atlas.data.set(shaded(result.data, id));
  writeFileSync(directory + '/' + id + '.png', PNG.sync.write(atlas, { deflateLevel: 5 }));
}
function audit(id, u) {
  const bytes = readFileSync(directory + '/' + id + '.png'),
    img = PNG.sync.read(bytes);
  if (img.width !== W || img.height !== H(u.rarity) || img.depth !== 8 || img.colorType !== 6)
    throw Error('Format ' + id);
  const walk = newStride(id);
  // Compare the entire two rows, including RGB in transparent pixels.
  // Registration, edge cleanup, flow and resizing must never alter a master.
  if (walk && !img.data.subarray(0, walk.data.length).equals(shaded(walk.data, id)))
    throw Error('Walk cycle changed during baking ' + id);
  const frames = new Map();
  const cell = make();
  for (let i = 0; i < poseCount(u.rarity); i++) {
    for (let y = 0; y < S; y++) {
      const off = 4 * (((i >> 3) * S + y) * W + (i % 8) * S);
      img.data.copy(cell, y * S * 4, off, off + S * 4);
    }
    const { x0, y0, x1, y1 } = bounds(cell);
    if (x0 < 5 || x1 > 186 || y0 < 14 || y1 !== floor) throw Error('Bounds ' + id + ' ' + i);
    checkContours(cell, id, i);
    if (u.id === 244 && i >= 16) {
      const height = mageHeight(cell);
      const casting = i >= 28 && i < 44;
      if (height < (casting ? 122 : 116) || height > 150)
        throw Error('Review mage height ' + id + '#' + i + ' measured ' + height);
    }
    // When the rotor is edge-on, no tip can remain at its extended bind position.
    // Test both half-turns and both idle passes above the cockpit.
    if (id === 212 && [4, 12].includes(i)) {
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
const ids = [...Object.keys(UNITS).map(Number), 1136, 1144, 1145, 1244, 901, 902, 903, 904];
const incremental = process.argv.includes('--v35') ? 'v35' : process.argv.includes('--v34') ? 'v34' : process.argv.includes('--v33') ? 'v33' : process.argv.includes('--v24') ? 'v24' : '';
if (incremental && process.env.MOTION_IDS) throw Error('Choose a version or MOTION_IDS, not both');
const targets = ids.filter((id) => incremental ? motionVersion(id) === incremental
  : !process.env.MOTION_IDS || process.env.MOTION_IDS.split(',').includes(String(id)));
if (!targets.length) throw Error('No targets');
let frames = 0,
  total = 0;
const errors = [];
for (const id of targets) {
  const u = id >= 901 && id <= 904 ? { ...UNITS[id === 901 ? 207 : 101], id, rarity: 1 } : UNITS[id % 1000];
  try {
    if (!process.argv.includes('--verify')) bake(u, id);
    total += audit(id, u);
    frames += poseCount(u.rarity);
    console.log('PASS', id, poseCount(u.rarity));
  } catch (error) {
    console.error(id, error.message);
    errors.push(id);
  }
}
console.log(JSON.stringify({ sheets: targets.length, frames, bytes: total, errors }));
if (errors.length || (targets.length === 116 && frames !== 5728)) process.exitCode = 1;

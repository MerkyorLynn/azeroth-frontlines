import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { build } from 'esbuild';
import { measureFlow, gridSide as grid } from './pose-tracking.mjs';
const code = await build({ entryPoints: ['src/data/motionLayout.ts'], write: false, format: 'esm' });
const { keys } = await import(
  'data:text/javascript;base64,' + Buffer.from(code.outputFiles[0].text).toString('base64')
);
const speed = 4 * grid * grid;
const folder = process.env.MOTION_OUT || '.motion-cache',
  dest = 'public/assets/motion';
const ids = readdirSync(folder)
  .filter((s) => /^\d+\.png$/.test(s))
  .sort();
const file = dest + '/atlas.json',
  verify = process.argv.includes('--verify');
if (!verify) mkdirSync(dest, { recursive: true });
const previous = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const hash = (b) => createHash('sha256').update(b).digest('hex');
const manifest = {};
function cell(data, i) {
  const p = Buffer.alloc(192 * 192 * 4);
  for (let y = 0; y < 192; y++) {
    const k = (((i >> 3) * 192 + y) * 1536 + (i % 8) * 192) * 4;
    data.copy(p, y * 768, k, k + 768);
  }
  return p;
}
function vectors(cells, order, pairs) {
  const bytes = Buffer.alloc(speed * order.length, 128);
  order.forEach((i, k) => {
    if ([21, 31, 55, 61, 71, 83, 99].includes(i) || (i >= 40 && i <= 47)) return;
    const next = order[k + 1] === 16 ? 0 : order[k + 1] === 40 ? 32 : order[k + 1];
    const key = i * 100 + next;
    if (!pairs.has(key)) pairs.set(key, measureFlow(cells[i], cells[next]));
    bytes.set(pairs.get(key), k * speed);
  });
  return gzipSync(bytes, { level: 9 });
}
function bake(image, frames, order, id) {
  const cells = Array.from({ length: frames }, (_, i) => cell(image.data, i)),
    pairs = new Map();
  const base = dest + '/' + id;
  writeFileSync(base + '.bin', vectors(cells, order, pairs));
  writeFileSync(
    base + '.study.bin',
    vectors(
      cells,
      cells.map((_, i) => i),
      pairs,
    ),
  );
  const pack = new PNG({ width: 1536, height: 192 * Math.ceil(order.length / 8) });
  order.forEach((frame, k) => {
    for (let y = 0; y < 192; y++)
      cells[frame].copy(pack.data, (((k >> 3) * 192 + y) * 1536 + (k % 8) * 192) * 4, y * 768, (y + 1) * 768);
  });
  const path = folder + '/key-' + id + '.png';
  writeFileSync(path, PNG.sync.write(pack, { deflateLevel: 2 }));
  execFileSync('cwebp', [
    '-quiet',
    '-m',
    '4',
    '-q',
    '79',
    '-alpha_q',
    '84',
    '-sharp_yuv',
    '-resize',
    '1024',
    String((pack.height * 2) / 3),
    path,
    '-o',
    base + '.webp',
  ]);
}
if (ids.length !== 100) throw Error('Expected 100 units, got ' + ids.length);
let bytes = 0;
for (const [idx, name] of ids.entries()) {
  const id = parseInt(name),
    input = readFileSync(folder + '/' + name);
  const frames = { 9: 72, 11: 84, 13: 100 }[input.readUInt32BE(20) / 192];
  if (!frames) throw Error('Unrecognized atlas ' + id);
  const order = keys.filter((k) => k < frames),
    base = dest + '/' + id;
  const selected = !process.env.MOTION_IDS || process.env.MOTION_IDS.split(',').includes(String(id));
  if (!verify && selected) bake(PNG.sync.read(input), frames, order, id);
  const art = readFileSync(base + '.webp'),
    v = readFileSync(base + '.bin'),
    study = readFileSync(base + '.study.bin');
  for (const [data, n] of [
    [v, order.length],
    [study, frames],
  ]) {
    const raw = gunzipSync(data);
    if (raw.length !== speed * n || !raw.some((x) => x !== 128)) throw Error('Bad vectors ' + id);
  }
  const sheet = PNG.sync.read(execFileSync('dwebp', [base + '.webp', '-quiet', '-o', '-'], { maxBuffer: 8000000 }));
  if (sheet.width !== 1024 || sheet.height !== 128 * Math.ceil(order.length / 8)) throw Error('Wrong grid ' + id);
  const record = {
    frames,
    keys: order.length,
    grid: hash(JSON.stringify(order)),
    master: hash(input),
    art: hash(art),
    vectors: hash(v),
    study: hash(study),
    battleBytes: art.length + v.length,
  };
  if ((verify || !selected) && JSON.stringify(previous[id]) !== JSON.stringify(record)) throw Error('Stale atlas ' + id);
  manifest[id] = record;
  bytes += record.battleBytes;
  if ((idx + 1) % 5 === 0) console.log(idx + 1, '/ 100, average battle bytes', Math.round(bytes / (idx + 1)));
}
if (!verify) writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
else if (Object.keys(previous).length !== 100) throw Error('Unexpected manifest keys');

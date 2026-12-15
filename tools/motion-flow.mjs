// Bake both consumers from one source grid. Vectors use quarter pixels in
// 192px bind space for both resolutions (the shader divides by 4*192).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { build } from 'esbuild';
import { measureFlow, gridSide as grid } from './pose-tracking.mjs';
import assert from 'node:assert/strict';
const code = await build({
  stdin: {
    contents: "export {layoutFor,motionVersion} from './src/data/motionLayout';export {UNITS} from './src/data/units'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
});
const { layoutFor, motionVersion, UNITS } = await import(
  'data:text/javascript;base64,' + Buffer.from(code.outputFiles[0].text).toString('base64')
);
const folder = process.env.MOTION_OUT || '.motion-cache/v24',
  root = 'public/assets/motion/', dest = root + 'v24';
const ids = [...Object.keys(UNITS).map(Number), 901, 902, 903, 904, 1136, 1144, 1145, 1244];
const selected = process.env.MOTION_IDS?.split(',').map(Number);
const expansion = process.argv.includes('--v35') ? 'v35' : process.argv.includes('--v34') ? 'v34' : process.argv.includes('--v33') ? 'v33' : '';
const incremental = expansion || process.argv.includes('--v24');
assert(!selected || !incremental, 'Choose either MOTION_IDS for a partial pass or --v24 for a complete release');
const file = dest + '/atlas.json',
  verify = process.argv.includes('--verify'),
  indexOnly = process.argv.includes('--index');
const hash = (b) => createHash('sha256').update(b).digest('hex');
const speed = 4 * grid * grid;
if (!verify) for (const version of new Set(ids.map(motionVersion))) mkdirSync(root + version, {recursive:true});
const expected = verify ? JSON.parse(readFileSync(file)) : null;
const manifest = {};
// The v21 index records the exact four files for each untouched v18 hero.
// Reuse only verified records. Never synthesize missing baseline hashes.
const prior = incremental ? JSON.parse(readFileSync(expansion ? file : root + 'v21/atlas.json')) : null;
function reuse(id, base, layout) {
  const entry = prior[id];
  assert.equal(entry.version, motionVersion(id));
  assert.equal(entry.frames, layout.count);
  assert.equal(entry.grid, hash(JSON.stringify(layout.next)));
  for (const [ext, key] of [
    ['.webp','art'], ['.study.webp','studyArt'], ['.bin','vectors'], ['.study.bin','study']
  ]) assert.equal(hash(readFileSync(base + ext)), entry[key], 'stale baseline ' + base + ext);
  if (verify) assert.deepEqual(entry, expected[id]);
  return entry;
}
function vectors(cells, l) {
  const out = Buffer.alloc(speed * l.count, 128);
  for (let k = 0; k < l.count; k++) {
    const next = l.next[k];
    if (k !== next) out.set(measureFlow(cells[k], cells[next]), k * speed);
  }
  return gzipSync(out, { level: 9 });
}
function encode(source, output, opts) {
  execFileSync('cwebp', ['-quiet', '-m', '5', '-sharp_yuv', ...opts.map(String), source, '-o', output]);
  return readFileSync(output).length;
}
function bake(source, base, l, id, cap) {
  if (!process.argv.includes('--battle-only')) {
    // This grade changes color only. Estimate velocity from the approved source poses.
    const rawSource = id === 136 ? folder + '/136-flow-source.png' : source;
    const image = PNG.sync.read(readFileSync(rawSource));
    const cells = l.next.map((_, k) => {
      const cell = new PNG({ width: 192, height: 192 });
      PNG.bitblt(image, cell, (k % 8) * 192, (k >> 3) * 192, 192, 192, 0, 0);
      return cell.data;
    });
    const data = vectors(cells, l);
    for (const ext of ['.bin', '.study.bin']) writeFileSync(base + ext, data);
    encode(source, base + '.study.webp', ['-q', 92, '-alpha_q', 100]);
  }
  const velocity = readFileSync(base + '.bin').length;
  const out = base + '.webp';
  if (id === 136) {
    // Preserve the alpha grade while keeping the 64-cell moonlit portrait
    // above 43 dB at battle resolution, including the full velocity stream.
    execFileSync('cwebp', [
      '-m', '6', '-alpha_q', '66', '-alpha_filter', 'best', '-resize', '1024', '1024',
      '-q', '81', '-sns', '0', '-segments', '1', source, '-o', out,
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    assert(readFileSync(out).length + velocity <= cap, 'Queen atlas exceeds its budget');
    return;
  }
  // Target sizes from cwebp do not include its entire alpha stream.
  // Budget the *measured* bytes, trying the highest detail first.
  // Search measured sizes instead of trusting encoder estimates. Keep a
  // copy of the best valid candidate because size is not strictly monotonic.
  let lo = 34, hi = 84, best;
  while (lo <= hi) {
    const q = Math.floor((hi + lo) / 2);
    const alpha = Math.round(7 + 0.725 * q);
    const n = encode(source, out, ['-alpha_q', alpha, '-resize', 1024, l.count * 16, '-q', q]);
    if (n + velocity > cap) hi = q - 1;
    else {
      best = { bytes: readFileSync(out), q, alpha };
      lo = q + 1;
    }
  }
  if (best) {
    writeFileSync(out, best.bytes);
    console.log('QUALITY', id, best.q, best.alpha);
    return;
  }
  throw Error('Cannot fit ' + id + ' within the motion budget');
}
function dimensions(img, side, l) {
  const png = execFileSync('dwebp', [img, '-quiet', '-o', '-'], { maxBuffer: 12500000 });
  assert.equal(png.readUInt32BE(16), 8 * side);
  assert.equal(png.readUInt32BE(20), (l.count * side) / 8);
}
for (const id of ids) {
  if (selected && !selected.includes(id)) continue;
  const l = layoutFor(id >= 901 && id <= 904 ? 1 : UNITS[id % 1000].rarity);
  const source = folder + '/' + id + '.png',
    base = root + motionVersion(id) + '/' + id;
  const cap = motionVersion(id) === 'v33' || motionVersion(id) === 'v34'
    ? (id >= 903 ? 135000 : l.count === 64 ? 201000 : 181000)
    : (id === 901 || id === 902 ? 139000 : l.count === 64 ? 211000 : 185000);
  if (incremental && (expansion ? motionVersion(id) !== expansion : motionVersion(id) === 'v18')) {
    manifest[id] = reuse(id, base, l);
    continue;
  }
  if (!verify && !indexOnly) bake(source, base, l, id, cap);
  const master = readFileSync(source),
    art = readFileSync(base + '.webp'),
    study = readFileSync(base + '.study.webp');
  const v = readFileSync(base + '.bin'),
    hi = readFileSync(base + '.study.bin');
  assert.equal(master.readUInt32BE(16), 1536);
  assert.equal(master.readUInt32BE(20), l.count * 24);
  dimensions(base + '.webp', 128, l);
  dimensions(base + '.study.webp', 192, l);
  const raw = gunzipSync(v);
  assert.equal(raw.length, speed * l.count);
  assert(raw.equals(gunzipSync(hi)));
  for (const [i, n] of l.next.entries()) {
    const moving = raw.subarray(i * speed, (i + 1) * speed).some((x) => x !== 128);
    if (n === i || n < i) assert.equal(moving, n < i, 'cut / loop at ' + id + '#' + i);
  }
  const record = {
    version: motionVersion(id),
    frames: l.count,
    rows: l.count / 8,
    layers: l.count / 16,
    grid: hash(JSON.stringify(l.next)),
    master: hash(master),
    art: hash(art),
    vectors: hash(v),
    study: hash(hi),
    studyArt: hash(study),
    battleBytes: art.length + v.length,
  };
  assert(record.battleBytes <= cap, String(id));
  if (verify) assert.deepEqual(record, expected[id], 'stale atlas ' + id);
  manifest[id] = record;
  console.log('PASS', id, l.count, art.length, v.length, record.battleBytes, study.length);
}
if (!selected) {
  const total = Object.values(manifest).reduce((n, x) => n + x.frames, 0);
  assert.equal(total, 5728);
  // Even an adversarial set containing BOTH skins of every mythic and
  // the two summons must fit, independent of which decks are fashionable.
  const worst = Object.keys(manifest)
    .filter((id) => !['901', '902', '903', '904'].includes(id))
    .map((id) => manifest[id].battleBytes)
    .sort((a, b) => b - a)
    .slice(0, 16)
    .reduce((n, v) => n + v, manifest[901].battleBytes + manifest[902].battleBytes);
  assert(worst < 3450000, 'Worst-case 16 + summons exceeds budget: ' + worst);
  console.log('WORST 16+2', worst);
  if (verify) {
    assert.deepEqual(expected, manifest);
    assert.deepEqual(
      readdirSync(dest)
        .filter((p) => !p.startsWith('.'))
        .sort(),
      [
        'atlas.json',
        ...ids.filter(id => motionVersion(id) === 'v24').flatMap((id) => ['.bin', '.webp', '.study.bin', '.study.webp'].map((ext) => id + ext)),
      ].sort(),
    );
  } else writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
  console.log(ids.length, 'sheets', total, 'cells');
}

// Offline-only portrait export. Never use these enlarged UI plates as combat textures.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
const { outputFiles } = await build({
  stdin: {
    contents: "export {BONDS} from './src/data/bonds';export {UNITS} from './src/data/units';export {portraits} from './src/data/sprites'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { UNITS, portraits, BONDS } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64')
);
const root = 'public/assets/',
  folder = root + 'ui/retina/',
  verify = process.argv.includes('--verify');
const decode = (f) =>
  PNG.sync.read(
    f.endsWith('.png')
      ? readFileSync(f)
      : execFileSync('dwebp', [f, '-quiet', '-o', '-'], { maxBuffer: 32 * 1024 * 1024 }),
  );
const counts = {};
const contact = process.env.RETINA_REVIEW && new PNG({ width: 12 * 128, height: 9 * 128 });
const cache = new Map();
const photo = (width, height = width) => new PNG({ width, height });
const outputs = [];
const work = mkdtempSync(join(tmpdir(), 'af-retina-'));
process.on('exit', () => rmSync(work, { recursive: true, force: true }));
function save(file, width, height, render, q = 93) {
  if (!verify) {
    const image = render();
    assert(image.width === width && image.height === height);
    const png = join(work, 'plate.png');
    writeFileSync(png, PNG.sync.write(image, { deflateLevel: 2 }));
    execFileSync('cwebp', ['-quiet', '-m', '5', '-q', String(q), '-sharp_yuv', '-alpha_q', '100', '-o', file, png], {
      timeout: 30000,
      maxBuffer: 32 * 1024 * 1024,
    });
  }
  const img = decode(file);
  assert(img.width === width && img.height === height, file);
  outputs.push(file);
  return img;
}
// Separable Lanczos-3 in premultiplied alpha with downsampling support.
const sinc = (x) => (Math.abs(x) < 1e-7 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
function kernel(n, offset, step, limit) {
  const a = Math.max(1, step),
    r = 3 * a;
  return Array.from({ length: n }, (_, i) => {
    const c = offset + (i + 0.5) * step - 0.5,
      taps = [];
    let sum = 0;
    for (let k = Math.ceil(c - r); k <= Math.floor(c + r); k++) {
      const x = (c - k) / a,
        w = sinc(x) * sinc(x / 3);
      sum += w;
      if (k >= 0 && k < limit) taps.push([k, w]);
    }
    return taps.map(([k, w]) => [k, w / sum]);
  });
}
const byte = (v) => Math.min(255, Math.max(0, Math.round(v)));
function plate(src, w, h, x = 0, y = 0, extent = src.width, amount = 0.42) {
  const s = extent / w,
    xs = kernel(w, x, s, src.width),
    ys = kernel(h, y, s, src.height);
  const temp = new Float32Array(src.height * w * 4),
    dst = photo(w, h),
    d = dst.data,
    a = src.data;
  for (let j = 0; j < src.height; j++)
    for (let i = 0; i < w; i++) {
      const o = (j * w + i) * 4;
      for (const [k, v] of xs[i]) {
        const p = (j * src.width + k) * 4,
          b = v * a[p + 3];
        temp[o] += a[p] * b;
        temp[o + 1] += a[p + 1] * b;
        temp[o + 2] += a[p + 2] * b;
        temp[o + 3] += b;
      }
    }
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let r = 0,
        g = 0,
        b = 0,
        alpha = 0;
      for (const [k, v] of ys[j]) {
        const p = (k * w + i) * 4;
        r += temp[p] * v;
        g += temp[p + 1] * v;
        b += temp[p + 2] * v;
        alpha += temp[p + 3] * v;
      }
      if (alpha < 3) continue;
      const o = (j * w + i) * 4;
      d[o] = byte(r / alpha);
      d[o + 1] = byte(g / alpha);
      d[o + 2] = byte(b / alpha);
      d[o + 3] = byte(alpha);
    }
  // Edge-limited luminance unsharp filter. Avoid chroma fringes and outlines on transparency.
  const luma = new Float32Array(w * h);
  for (let i = 0; i < luma.length; i++) luma[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
  for (let j = 2; j < h - 2; j++)
    for (let i = 2; i < w - 2; i++) {
      const p = j * w + i;
      if (d[4 * p + 3] < 230) continue;
      let low = 0,
        n = 0;
      for (const k of [p - 2, p + 2, p - 2 * w, p + 2 * w, p - w - 1, p - w + 1, p + w - 1, p + w + 1]) {
        if (d[4 * k + 3] > 230) {
          low += luma[k];
          n++;
        }
      }
      if (n < 5) continue;
      const delta = Math.min(13, Math.max(-13, amount * (luma[p] - low / n)));
      for (let k = 4 * p; k < 4 * p + 3; k++) d[k] = byte(d[k] + delta);
    }
  return dst;
}
// Optical offsets in a 128-unit proof cell. Flying mounts use a pose with clear separation.
const adjustments = {
  101: [11, -6],
  102: [27, 4],
  103: [11, 0],
  104: [9, -3, 0.89],
  105: [9, 3],
  106: [9, -3],
  107: [13, -4],
  108: [-5, -5],
  109: [4, 5],
  110: [-4, -1],
  111: [6, 7],
  112: [4, 2],
  113: [3, -6],
  114: [26, 11],
  115: [14, 0],
  116: [-6, 1],
  117: [10, 0],
  118: [10, -3],
  119: [11, -3, 0.78],
  120: [21, -2],
  121: [6, 0],
  122: [26, 4, 1.16, 1],
  123: [1, 3],
  124: [12, 1],
  125: [12, -1],
  126: [14, 5],
  127: [20, 5],
  128: [9, -3],
  129: [11, 0],
  130: [12, -1],
  131: [7, 0],
  132: [12, -1],
  133: [23, -4, 0.9],
  134: [13, 1, 0.89],
  135: [17, 3],
  137: [12, 1],
  138: [7, 3],
  139: [12, -3],
  140: [20, 1],
  141: [13, -6],
  142: [7, -3],
  143: [12, -5],
  146: [10, 3],
  147: [0, 7, 1.04],
  148: [11, 3],
  149: [8, -5, 0.9],
  201: [10, -4],
  202: [22, 2],
  203: [15, 4],
  204: [12, 6],
  205: [5, 2],
  206: [10, -2, 0.91],
  207: [9, 6],
  208: [-14, -3],
  209: [-10, 3],
  210: [-4, 6],
  211: [9, -1],
  212: [-12, 7],
  213: [-1, 1],
  214: [-2, -1],
  215: [-15, -2],
  216: [-12, 2],
  217: [8, 5],
  218: [32, 9, 1.15, 1],
  219: [0, 12, 1.05],
  220: [4, 3, 1.22, 2],
  221: [14, -3],
  222: [9, -4, 0.9],
  223: [1, 2],
  224: [9, -6],
  225: [-3, -7],
  226: [-14, -4],
  227: [-10, 4],
  228: [5, 5],
  229: [-12, -6],
  230: [-1, 5],
  231: [-5, 3],
  232: [1, -3],
  233: [-5, -7],
  234: [16, -3, 0.83],
  235: [10, 1, 0.87],
  236: [13, 2],
  237: [9, -1],
  238: [-2, 3],
  239: [-8, 5],
  240: [17, -4, 0.86],
  241: [10, -1],
  242: [11, -5, 0.9],
  243: [-2, -5],
  245: [9, -5, 0.87],
  246: [14, 10, 1.08],
  247: [6, -4, 1.14],
  248: [13, 4],
  249: [-3, -3],
  250: [3, 4, 1.14],
};
function bust(u) {
  const { sheet, row } = portraits[u.kit];
  const walk = 'tools/art/v24/' + u.id + '.png';
  const master = existsSync(walk) ? walk : 'tools/art/epochs/' + u.id + '.png',
    stride = root + 'strides/' + u.id + '.webp';
  const file = existsSync(master)
    ? master
    : existsSync(stride)
      ? stride
      : 'tools/source/sprites/' + sheet.name + '.png';
  const kind = file === master ? 'master' : file === stride ? 'stride' : 'sprite';
  counts[kind] = (counts[kind] || 0) + 1;
  if (!cache.has(file)) cache.set(file, decode(file));
  const tile = photo(192);
  const [dx = 0, dy = 0, zoom = 1, pose = 0] = adjustments[u.id] || [];
  PNG.bitblt(cache.get(file), tile, 192 * pose, kind === 'sprite' ? row * 192 : 0, 192, 192, 0, 0);
  const pixels = [];
  for (let y = 0; y < 192; y++)
    for (let x = 0; x < 192; x++) if (tile.data[4 * (y * 192 + x) + 3] > 100) pixels.push([x, y]);
  const top = pixels[Math.floor(pixels.length * 0.012)][1],
    bottom = pixels[Math.floor(pixels.length * 0.995)][1];
  const head = pixels.filter(([, y]) => y < top + (bottom - top) * 0.53);
  const center = head.reduce((v, [x]) => v + x, 0) / head.length;
  const size = Math.min(190, Math.max(100, (bottom - top) * 0.86));
  const side = size * zoom;
  return plate(
    tile,
    384,
    384,
    center - side / 2 + (dx * size) / 128,
    top - 0.11 * side + (dy * size) / 128,
    side,
    0.64,
  );
}
if (!verify) mkdirSync(folder, { recursive: true });
// Gallery busts are exported from lossless illustrations, never enlarge a sprite over them.
const authored = new Set(BONDS.flatMap(b => [...b.ids, ...b.bonus]));
let slot = 0;
for (const u of Object.values(UNITS)) {
  // The two new mythics have one contemporary form. Posts have no
  // full-height portrait. Both use the same hand-cropped square export.
  if ([151,251,154,254].includes(u.id)) {
    const file = folder + u.id + (u.rarity === 5 ? '-card' : '') + '.webp';
    const tile = decode(file);
    assert(tile.width === 384 && tile.height === 384, file);
    outputs.push(file);
    continue;
  }
  if (u.rarity === 5) {
    for (const source of ['epochs/', 'ui/portraits/']) {
      const file = (source === 'epochs/' ? root + source : folder) + u.id + '-card.webp';
      if (u.id === 136 || u.id === 145 || (u.id === 144 && source === 'ui/portraits/')) {
        // These close-ups are authored from lossless masters, not the runtime portraits.
        assert(existsSync(file), 'Restore the lossless-master export: ' + file);
        const card = decode(file);
        assert(card.width === 512 && card.height === 768, file);
        outputs.push(file);
        continue;
      }
      save(file, 512, 768, () => plate(decode(root + source + u.id + '.webp'), 512, 768, 0, 0, 1024, 0.25), 95);
    }
    continue;
  }
  const file = folder + u.id + '.webp';
  const collectible = authored.has(u.id);
  const img = collectible || u.id === 119 ? decode(file) : save(file, 384, 384, () => bust(u));
  if (u.id === 119) {
    assert.equal(img.width, 384);
    assert.equal(img.height, 384);
    outputs.push(file);
  }
  if (collectible) {
    const full = decode(root + 'ui/portraits/' + u.id + '.webp');
    assert(full.width === 1024 && full.height === 1536, file);
    assert(img.width === 384 && img.height === 384, file);
    outputs.push(file);
    counts.collectible = (counts.collectible || 0) + 1;
  }
  let solid = 0;
  for (let k = 3; k < img.data.length; k += 4) if (img.data[k] > 120) solid++;
  assert(collectible ? solid === 384 * 384 : solid > 13000 && solid < 384 * 384, u.id + ' invalid portrait');
  if (contact)
    PNG.bitblt(
      plate(img, 128, 128, 0, 0, 384, 0),
      contact,
      0,
      0,
      128,
      128,
      (slot % 12) * 128,
      Math.floor(slot / 12) * 128,
    );
  slot++;
}
save(
  folder + 'royale-card-frames.webp',
  3840,
  1152,
  () => {
    const src = decode('tools/source/royale/royale-card-frames.png'),
      dst = photo(3840, 1152);
    for (let i = 0; i < 5; i++) {
      const frame = photo(384, 576);
      PNG.bitblt(src, frame, i * 384, 0, 384, 576, 0, 0);
      PNG.bitblt(plate(frame, 768, 1152, 0, 0, 384, 0.5), dst, 0, 0, 768, 1152, i * 768, 0);
    }
    return dst;
  },
  95,
);
assert.equal(slot, 100);
// The separately authored V26 medallion is also shipped in this directory.
const medallion = folder + '136.webp';
const emblem = decode(medallion);
assert(emblem.width === 384 && emblem.height === 384, medallion);
outputs.push(medallion);
assert.equal(outputs.length, 114);
assert.deepEqual(
  readdirSync(folder)
    .filter((x) => !x.startsWith('.'))
    .sort(),
  outputs
    .filter((x) => x.startsWith(folder))
    .map((x) => x.slice(folder.length))
    .sort(),
);
if (contact) writeFileSync(process.env.RETINA_REVIEW, PNG.sync.write(contact));
console.log(
  'Retina',
  slot,
  'portraits, 4 additional square exports, 1 medallion, 8 paintings, 5 frames',
  counts,
  outputs.reduce((a, k) => a + readFileSync(k).length, 0),
  'bytes',
);

// Normalize the original transparent 4x4 sheets. No per-frame rescaling.
// Regenerate the shipping webp and 16x16 interval flow fields from the archived masters.
import { PNG } from 'pngjs';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { measureFlow } from './pose-tracking.mjs';
import assert from 'node:assert/strict';
const master = 'tools/art/epochs',
  out = 'public/assets/motion/era',
  S = 192;
const read = (path) => PNG.sync.read(readFileSync(path));
const webp = (path) => PNG.sync.read(execFileSync('dwebp', [path, '-quiet', '-o', '-'], { maxBuffer: 12000000 }));
function cuts(img, hor, a = 0, b = hor ? img.height : img.width) {
  const len = hor ? img.width : img.height;
  return [
    0,
    ...[1, 2, 3].map((n) => {
      let best = -1,
        min = Infinity;
      for (let j = Math.floor(((n - 0.29) * len) / 4); j < ((n + 0.29) * len) / 4; j++) {
        let ink = Math.abs(j - (len * n) / 4) / len;
        for (let i = a; i < b; i++) ink += img.data[(hor ? i * img.width + j : j * img.width + i) * 4 + 3] > 26 ? 1 : 0;
        if (ink < min) {
          min = ink;
          best = j;
        }
      }
      return best;
    }),
    len,
  ];
}
function extract(img) {
  const ys = cuts(img, false),
    boxes = [];
  for (let j = 0; j < 4; j++) {
    const xs = cuts(img, true, ys[j], ys[j + 1]);
    for (let i = 0; i < 4; i++) {
      let x0 = Infinity,
        x1 = 0,
        y0 = Infinity,
        y1 = 0;
      const columns = [],
        rows = [];
      for (let y = ys[j]; y < ys[j + 1]; y++)
        for (let x = xs[i]; x < xs[i + 1]; x++) {
          if (img.data[(y * img.width + x) * 4 + 3] < 48) continue;
          rows[y] = (rows[y] || 0) + 1;
          columns[x] = (columns[x] || 0) + 1;
        }
      rows.forEach((v, y) => {
        if (v > 3) {
          y0 = Math.min(y, y0);
          y1 = y;
        }
      });
      columns.forEach((v, x) => {
        if (v > 3) {
          x0 = Math.min(x, x0);
          x1 = x;
        }
      });
      assert(x1 > x0 + 48 && y1 > y0 + 48, 'empty frame ' + [i, j]);
      boxes.push({ x0, x1, y0, y1 });
    }
  }
  const scale = Math.min(...boxes.flatMap((b) => [158 / (b.y1 - b.y0 + 1), 178 / (b.x1 - b.x0 + 1)]));
  const sheet = new PNG({ width: 8 * S, height: 2 * S });
  for (const [n, { x0, x1, y0, y1 }] of boxes.entries()) {
    const cx = (x0 + x1) / 2;
    for (let y = 15; y <= 174; y++)
      for (let x = 6; x < 186; x++) {
        const tx = cx + (x - 95.5) / scale,
          ty = y1 - (174 - y) / scale;
        if (tx < x0 || tx > x1 || ty < y0) continue;
        const o = ((Math.floor(n / 8) * S + y) * sheet.width + (n % 8) * S + x) * 4;
        let a = 0,
          r = 0,
          g = 0,
          b = 0;
        for (let v = 0; v < 2; v++)
          for (let u = 0; u < 2; u++) {
            const px = Math.floor(tx) + u,
              py = Math.floor(ty) + v;
            const k = (py * img.width + px) * 4;
            const w = (1 - Math.abs(px - tx)) * (1 - Math.abs(py - ty)) * img.data[k + 3];
            a += w;
            r += w * img.data[k];
            g += w * img.data[k + 1];
            b += w * img.data[k + 2];
          }
        if (a >= 9) {
          sheet.data[o] = Math.round(r / a);
          sheet.data[o + 1] = Math.round(g / a);
          sheet.data[o + 2] = Math.round(b / a);
          sheet.data[o + 3] = Math.round(a);
        }
      }
  }
  return sheet;
}
if (process.env.ART_INPUT) {
  mkdirSync(master, { recursive: true });
  for (const [id, path] of Object.entries(JSON.parse(process.env.ART_INPUT))) {
    const sheet = extract(read(path));
    writeFileSync(master + '/' + id + '.png', PNG.sync.write(sheet));
  }
}
const verify = process.argv.includes('--verify');
const required = [
  101, 103, 104, 114, 118, 119, 120, 122, 124, 147, 149, 150, 201, 203, 204, 206, 217, 218, 219, 220, 221, 222, 246,
  247, 1136, 1144, 1145, 1244,
];
if (verify) {
  const names = (path) =>
    readdirSync(path)
      .filter((n) => !n.startsWith('.'))
      .sort();
  const faces = [136, 144, 145, 244];
  const images = 'public/assets/epochs/';
  assert.deepEqual(names(master), required.map((k) => k + '.png').sort());
  assert.deepEqual(names(out), required.flatMap((k) => [k + '.webp', k + '.bin']).sort());
  assert.deepEqual(
    names(images),
    ['day.webp', 'night.webp', ...faces.flatMap((id) => [id + '.webp', id + '-card.webp'])].sort(),
  );
  for (const id of faces) {
    const portrait = webp(images + id + '.webp'),
      thumb = webp(images + id + '-card.webp');
    assert(portrait.width >= 960 && portrait.height === portrait.width * 1.5, 'portrait ' + id);
    assert(thumb.width === 512 && thumb.height === 768, 'thumbnail ' + id);
  }
  for (const stage of ['day', 'night']) {
    const field = webp(images + stage + '.webp');
    assert(field.width >= 1600 && field.width > 2 * field.height, stage);
  }
}

if (!verify) mkdirSync(out, { recursive: true });
for (const file of readdirSync(master).filter((s) => /^\d+\.png$/.test(s))) {
  const id = parseInt(file),
    path = master + '/' + file,
    sheet = read(path),
    base = out + '/' + id;
  const cells = Array.from({ length: 16 }, (_, i) => {
    const c = new PNG({ width: S, height: S });
    PNG.bitblt(sheet, c, (i % 8) * S, Math.floor(i / 8) * S, S, S, 0, 0);
    const alpha = c.data.filter((_, i) => i % 4 === 3);
    const clear = alpha.reduce((n, a) => n + (a === 0 ? 1 : 0), 0) / alpha.length;
    assert(clear > 0.34 && clear < 0.95, 'transparent silhouette ' + id + '#' + i);
    let foot = 0;
    for (let j = 0; j < S * S; j++)
      if (c.data[j * 4 + 3]) {
        const x = j % S,
          y = Math.trunc(j / S);
        assert(x >= 5 && x < 187 && y >= 14 && y <= 174, 'bleed ' + id);
        foot = y;
      }
    assert(foot >= 173, 'baseline ' + id);
    return c.data;
  });
  if (!verify) {
    const flow = Buffer.concat(
      cells.map((c, i) => Buffer.from(measureFlow(c, cells[i === 7 || i === 15 ? 0 : i + 1]))),
    );
    writeFileSync(base + '.bin', gzipSync(flow, { level: 9 }));
    execFileSync('cwebp', [
      '-quiet',
      '-m',
      '5',
      '-q',
      '85',
      '-alpha_q',
      '93',
      '-sharp_yuv',
      '-resize',
      '1024',
      '256',
      path,
      '-o',
      base + '.webp',
    ]);
  }
  const packed = webp(base + '.webp');
  assert.equal(packed.width, 1024);
  assert.equal(packed.height, 256);
  const raw = gunzipSync(readFileSync(base + '.bin'));
  assert.equal(raw.length, 17 * 17 * 4 * 16);
  assert(raw.some((x) => x !== 128));
  console.log(id, '16 keys', readFileSync(base + '.webp').length, raw.length);
}

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';
import { createHash } from 'node:crypto';
// The two 4 x 2 paintings share a grid. Keep the silhouette scale stable
// between poses and filter in premultiplied alpha to avoid dark fringes.
mkdirSync('public/assets/ui/spirits', { recursive: true });
for (const id of [901, 902]) {
  const art = PNG.sync.read(readFileSync('tools/art/' + id + '.png'));
  const out = new PNG({ width: 1536, height: 192 });
  const w = art.width / 4,
    h = art.height / 2;
  const hashes = new Set();
  for (let i = 0; i < 8; i++) {
    const x0 = Math.round((i % 4) * w),
      y0 = Math.round((i >> 2) * h),
      x1 = Math.round((i % 4) * w + w),
      y1 = Math.round((i >> 2) * h + h);
    let floor = y0;
    for (let y = y0; y < y1; y++) {
      let row = 0;
      for (let x = x0; x < x1; x++) if (art.data[4 * (x + art.width * y) + 3] > 150) row++;
      if (row >= 16) floor = y;
    }
    const z = 181 / w;
    const digest = createHash('sha256');
    for (let v = 0; v < 192; v++)
      for (let u = 0; u < 192; u++) {
        let r = 0,
          g = 0,
          b = 0,
          a = 0;
        for (let j = 0; j < 16; j++) {
          const x = Math.floor(x0 + w / 2 + (u + ((j % 4) + 0.5) / 4 - 96) / z),
            y = Math.floor(floor + (v + ((j >> 2) + 0.5) / 4 - 182) / z);
          if (x < x0 || x >= x1 || y < y0 || y >= y1) continue;
          const p = (x + y * art.width) * 4,
            alpha = art.data[p + 3] * Math.min(1, (x - x0) / 10, (x1 - 1 - x) / 10, (y - y0) / 9, (y1 - 1 - y) / 9);
          r += art.data[p] * alpha;
          g += art.data[p + 1] * alpha;
          b += art.data[p + 2] * alpha;
          a += alpha;
        }
        const dst = (i * 192 + u + v * out.width) * 4;
        if (a > 0) out.data.set([Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a / 16)], dst);
        digest.update(out.data.subarray(dst, dst + 4));
      }
    hashes.add(digest.digest('hex'));
  }
  if (hashes.size !== 8) throw Error('Repeated pose');
  mkdirSync('.motion-cache', { recursive: true });
  const path = '.motion-cache/spirit-' + id + '.png';
  writeFileSync(path, PNG.sync.write(out));
  execFileSync('cwebp', [
    '-quiet',
    '-m',
    '6',
    '-q',
    '90',
    '-sharp_yuv',
    '-resize',
    '1024',
    '128',
    path,
    '-o',
    'public/assets/ui/spirits/' + id + '.webp',
  ]);
  console.log(id, art.width, art.height, hashes.size);
}

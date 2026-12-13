// Ingest the illustrated 4 × 2 sheets. Keep originals out of the web build.
import { PNG } from 'pngjs';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const root = process.argv[2];
if (!root) throw Error('Pass the directory with the numbered 4x2 master PNGs');
const out = 'public/assets/strides';
mkdirSync(out, { recursive: true });
const clamp = (x) => Math.max(0, Math.min(1, x));
const ids = [133, 134, 135, 138, 142, 237, 238, 240, 243, 245, 122, 125, 126, 127, 130, 131, 137, 143, 147, 148, 150, 219, 221, 232, 233, 234, 235, 236, 239, 242, 246];
const only = process.env.MOTION_IDS?.split(',').map(Number) ?? ids.filter(id=>existsSync(root+'/'+id+'.png'));
if (!only.length) throw Error('Missing stride masters');
for (const id of only) {
  if (!ids.includes(id)) throw Error('Unexpected stride master ' + id);
  const { width: w, height: h, data } = PNG.sync.read(readFileSync(root + '/' + id + '.png'));
  const atlas = new PNG({ width: 1536, height: 192 });
  const matte = [134, 238, 245, 233, 235, 242].includes(id),
    flip = [237, 238, 240, 150, 219, 246].includes(id);
  for (let i = 0; i < data.length; i += 4) {
    let a = data[i + 3],
      value = Math.min(...data.subarray(i, i + 3));
    if (matte) a = Math.max(clamp((a - 239) / 16), clamp((233 - value) / 63)) * 255;
    if (id === 135) a = 255 * clamp((a - 109) / 139);
    if ([233, 235, 242].includes(id)) a=255*Math.max(clamp((data[i+3]-234)/18),clamp((226-value)/78));
    if (id!==240 && id!==243 && id!==245 && ![133,134,135,138,142,237,238].includes(id)) a=255*clamp((a-60)/179);
    data[i + 3] = a < 18 ? 0 : Math.round(a);
  }
  const poses = [];
  for (let frame = 0; frame < 8; frame++) {
    const x0 = Math.round(((frame % 4) * w) / 4),
      y0 = Math.round(((frame >> 2) * h) / 2),
      x1 = Math.round((((frame % 4) + 1) * w) / 4),
      y1 = Math.round((((frame >> 2) + 1) * h) / 2);
    const rows = [],
      cols = [];
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        if (data[(y * w + x) * 4 + 3] < 146) continue;
        rows[y] = (rows[y] || 0) + 1;
        cols[x] = (cols[x] || 0) + 1;
      }
    const span = (v) => [v.findIndex((x) => x >= 5), v.findLastIndex((x) => x >= 5)];
    const [l, r] = span(cols),
      [t, b] = span(rows);
    if (r - l < 130 || b - t < 180) throw Error('Missing silhouette ' + id + ' / ' + frame);
    poses.push({ l, r, t, b, x0, x1, y0, y1 });
  }
  const scale = Math.min(...poses.map((p) => Math.min(163 / (p.r - p.l), 149 / (p.b - p.t))));
  console.log(id, poses.map((p) => [p.r - p.l, p.b - p.t].join('x')).join(' '));
  for (let i = 0; i < 8; i++) {
    const { l, r, t, b, x0, x1, y0, y1 } = poses[i];
    // Preserve torso proportions throughout an eight-pose cycle. Never resize the helmet on a knee lift.
    const human = [240,243,245].includes(id);
    const fixed = human || ![133,134,135,138,142,237,238].includes(id);
    const sy = fixed ? scale : Math.min(153 / (b - t), Math.max(scale, (146 + [0, -3, 0, 3, 0, -3, 0, 3][i]) / (b - t)));
    const sx = fixed ? scale : Math.min(169 / (r - l), sy, scale * 1.06);
    for (let y = 16; y <= 174; y++)
      for (let x = 7; x <= 184; x++) {
        // The passing boot is on the right of the aligned, right-facing body.
        // A smooth ankle correction stays below the belt without lifting the supporting sole.
        const smooth = t=> { t=clamp(t);return t*t*(3-2*t) };
        const reach = human && (i===3||i===7) ? smooth((x-(id===245 ? 90 : 95))/18)*smooth((y-119)/32) : 0;
        const sink = reach * (id===240 ? 10 : id===243 ? 8 : 7);
        let rgba = [0, 0, 0, 0];
        for (let dy = 0; dy < 4; dy++)
          for (let dx = 0; dx < 4; dx++) {
            const ax = Math.round((l + r) / 2 + ((flip ? -1 : 1) * (x - 95.5 - reach*2 + (dx - 1.5) / 4)) / sx);
            const ay = Math.round(b + (y - sink - 174 + (dy - 1.5) / 4) / sy);
            if (ax < x0 || ax >= x1 || ay < y0 || ay >= y1 || ax < l - 4 || ax > r + 4 || ay < t - 4) continue;
            const n = (ay * w + ax) * 4,
              a = data[n + 3];
            for (let j = 0; j < 3; j++) rgba[j] += data[n + j] * a;
            rgba[3] += a;
          }
        if (rgba[3] < 180) continue;
        const k = (y * 1536 + i * 192 + x) * 4;
        for (let j = 0; j < 3; j++) atlas.data[k + j] = Math.round(rgba[j] / rgba[3]);
        atlas.data[k + 3] = Math.round(rgba[3] / 16);
      }
  }
  const png = PNG.sync.write(atlas);
  writeFileSync(root + '/' + id + '-stride.png', png);
  execFileSync('cwebp', [
    '-quiet',
    '-q',
    '96',
    '-m',
    '6',
    '-sharp_yuv',
    root + '/' + id + '-stride.png',
    '-o',
    out + '/' + id + '.webp',
  ]);
}

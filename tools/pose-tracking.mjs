// Register adjacent *painted* poses off-line. Neighbouring regions may
// move in different directions, especially where a cloak meets a raised arm.
const S = 192,
  size = 12,
  N = S / size + 1;
function signature(frame) {
  const v = new Float32Array(S * S * 2);
  for (let i = 0; i < frame.length; i += 4) {
    const a = frame[i + 3] / 255;
    v[i / 2] = a;
    v[i / 2 + 1] = ((frame[i] * 0.28 + frame[i + 1] * 0.55 + frame[i + 2] * 0.17) * a) / 180;
  }
  return v;
}
function track(a, b) {
  const vx = new Float32Array(N * N),
    vy = new Float32Array(N * N);
  for (let gy = 0; gy < N; gy++)
    for (let gx = 0; gx < N; gx++) {
      const idx = gy * N + gx,
        px = gx * size,
        py = gy * size;
      let cx = 0,
        cy = 0,
        score = 1e9;
      for (const step of [8, 4, 2, 1]) {
        const radius = step === 8 ? 4 : 1;
        const sx = cx,
          sy = cy;
        const grid = step > 4 ? 6 : step > 1 ? 4 : 3;
        score = 1e9;
        for (let j = -radius; j <= radius; j++)
          for (let i = -radius; i <= radius; i++) {
            const dx = sx + i * step,
              dy = sy + j * step;
            let err = (dx * dx + dy * dy) * 0.00049;
            for (let y = py - 2 * grid; y <= py + 2 * grid; y += grid) {
              for (let x = px - 2 * grid; x <= px + 2 * grid; x += grid) {
                const n = (y * S + x) * 2,
                  m = ((y + dy) * S + x + dx) * 2;
                const l = x < 0 || x >= S || y < 0 || y >= S,
                  r = x + dx < 0 || x + dx >= S || y + dy < 0 || y + dy >= S;
                const alpha = (l ? 0 : a[n]) - (r ? 0 : b[m]);
                const light = (l ? 0 : a[n + 1]) - (r ? 0 : b[m + 1]);
                err += 0.66 * Math.abs(alpha) + Math.abs(light);
              }
            }
            if (err < score) {
              score = err;
              cx = dx;
              cy = dy;
            }
          }
      }
      vx[idx] = cx;
      vy[idx] = cy;
    }
  // Regularize unreliable matches before sampling. Bound the local
  // differential so adjacent regions cannot fold onto each other.
  return [vx, vy].map((v) => {
    const result = v.slice();
    for (let pass = 0; pass < 3; pass++) {
      const prev = result.slice();
      for (let y = 1; y < N - 1; y++)
        for (let x = 1; x < N - 1; x++) {
          const k = y * N + x;
          result[k] = 0.45 * prev[k] + 0.1375 * (prev[k - 1] + prev[k + 1] + prev[k - N] + prev[k + N]);
        }
    }
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const k = y * N + x;
        const xd = result[k - (x ? 1 : 0)],
          yd = result[k - (y ? N : 0)];
        result[k] = Math.max(
          -28,
          Math.min(28, Math.max(Math.max(xd, yd) - 9, Math.min(Math.min(xd, yd) + 9, result[k]))),
        );
      }
    return result;
  });
}
function at(v, x, y) {
  const nx = x / size,
    ny = y / size,
    ex = nx | 0,
    ey = ny | 0,
    k = ey * N + ex,
    fx = nx - ex,
    fy = ny - ey;
  return (v[k] * (1 - fx) + v[k + 1] * fx) * (1 - fy) + (v[k + N] * (1 - fx) + v[k + N + 1] * fx) * fy;
}

export function passage(first, last, sample) {
  const a = signature(first),
    b = signature(last);
  const [ax, ay] = track(a, b),
    [bx, by] = track(b, a);
  return function (t) {
    if (t <= 0) return first;
    if (t >= 1) return last;
    const out = new Uint8Array(first.length),
      tail = new Uint8Array(first.length);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const k = (y * S + x) * 4,
          dx = at(ax, x, y),
          dy = at(ay, x, y),
          ux = at(bx, x, y),
          uy = at(by, x, y);
        const trust = Math.max(0.42, 1 - (Math.abs(dx + ux) + Math.abs(dy + uy)) / 33);
        sample(first, x - t * dx * trust, y - t * dy * trust, out, k);
        sample(last, x - (1 - t) * ux * trust, y - (1 - t) * uy * trust, tail, k);
        // Keep one connected contour on disocclusion. Exposure blending is
        // restricted to mutually visible texture with small reprojection error.
        const flip = t >= 0.48,
          primary = flip ? tail : out,
          secondary = flip ? out : tail;
        const alpha = primary[k + 3],
          other = secondary[k + 3];
        const confidence = (Math.min(alpha, other) / 255) * trust;
        const delta =
          Math.abs(primary[k] - secondary[k]) +
          Math.abs(primary[k + 1] - secondary[k + 1]) +
          Math.abs(primary[k + 2] - secondary[k + 2]);
        const amount = (flip ? 1 - t : t) * confidence * Math.max(0, 1 - delta / 96);
        for (let i = 0; i < 3; i++) out[k + i] = Math.round(primary[k + i] * (1 - amount) + secondary[k + i] * amount);
        out[k + 3] = alpha;
      }
    return out;
  };
}

// Two 2D velocity vectors packed as unsigned bytes around 128, 1/4 source pixel
// increments. Unlike color textures, vector data never passes through an sRGB
// transform or a premultiplied Canvas readback.
export function measureFlow(first, last) {
  const a = signature(first),
    b = signature(last);
  const [ax, ay] = track(a, b),
    [bx, by] = track(b, a);
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const mismatch = Math.hypot(ax[i] + bx[i], ay[i] + by[i]);
    const trust = Math.max(0.24, 1 - mismatch / 19);
    const encode = (x) => 128 + Math.round(x * trust * 4);
    data[4 * i] = encode(ax[i]);
    data[4 * i + 1] = encode(ay[i]);
    data[4 * i + 2] = encode(bx[i]);
    data[4 * i + 3] = encode(by[i]);
  }
  return data;
}
export const gridSide = N;

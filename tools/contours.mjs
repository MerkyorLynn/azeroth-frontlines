// Eight-connected foreground in a single tile. A large detached part
// must be reviewed at source, never thrown away by the edge cleanup.
const S = 192,
  N = S * S;
const pending = new Int32Array(N),
  marks = new Int32Array(N);
function components(cell, level) {
  marks.fill(0);
  const pieces = [];
  for (let k = 0; k < N; k++) {
    if (marks[k] || cell[k * 4 + 3] < level) continue;
    const tag = pieces.length + 1;
    let loX = S,
      hiX = 0,
      loY = S,
      hiY = 0,
      read = 0,
      size = 1;
    marks[k] = tag;
    pending[0] = k;
    while (read < size) {
      const p = pending[read++],
        x = p % S,
        y = Math.trunc(p / S);
      loX = Math.min(loX, x);
      hiX = Math.max(hiX, x);
      loY = Math.min(loY, y);
      hiY = Math.max(hiY, y);
      for (let j = Math.max(0, y - 1); j <= Math.min(191, y + 1); j++)
        for (let i = Math.max(0, x - 1); i <= Math.min(191, x + 1); i++) {
          const n = j * S + i;
          if (!marks[n] && cell[n * 4 + 3] >= level) {
            marks[n] = tag;
            pending[size++] = n;
          }
        }
    }
    pieces.push({ tag, size, loX, hiX, loY, hiY });
  }
  return pieces.sort((a, b) => b.size - a.size);
}
export function checkContours(cell, id, k) {
  for (const level of [1, 60]) {
    const islands = components(cell, level);
    if (islands.length !== 1 || islands[0].size < 650)
      throw Error('Contour ' + id + '#' + k + ' alpha ' + level + ' ' + JSON.stringify(islands.slice(0, 3)));
  }
}
export function cleanEdges(cell, id, k) {
  let removed = 0;
  for (const level of [60, 1, 60, 1]) {
    const [main, ...small] = components(cell, level);
    if (!main || main.size < 650) throw Error('Empty pose ' + id + '#' + k);
    if (!small.length) continue;
    let large;
    for (let pass = 0; pass < 12; pass++) {
      const [body, ...sub] = components(cell, level);
      large = sub.find((p) => p.size >= 100 || Math.max(p.hiX - p.loX, p.hiY - p.loY) > 18);
      if (!large || !joinAccent(cell, id, k, body, large)) break;
    }
    if (large) throw Error('Review ' + id + '#' + k + ' detached ' + JSON.stringify(large));
    const keep = components(cell, level)[0].tag;
    for (let p = 0; p < N; p++)
      if (marks[p] && marks[p] !== keep) {
        removed++;
        if (level === 60) cell[4 * p + 3] = 59;
        else cell.fill(0, 4 * p, 4 * p + 4);
      }
  }
  return removed;
}

// Authored floating accessories and attack effects verified against the
// source plates. Project a short tapered streak to their closest emitter.
// No unreviewed skeleton or other motion range may use this path.
const accents = {
  102: '86e047',
  105: 'edd692',
  106: 'efa945',
  112: 'f65535',
  116: 'ffbc55',
  127: 'ef9233',
  132: 'ff8723',
  138: 'a2fc40',
  139: 'ffe39d',
  142: 'c0fc53',
  144: '49cbff',
  147: 'c08a44',
  150: 'dd8732',
  201: 'b4daff',
  204: 'ffca54',
  224: '59d5ff',
  226: 'ffb05c',
  227: '95baff',
  228: '7aceff',
  230: 'd3a4ff',
  232: '9be0ff',
  234: '9d83f1',
  235: 'b0f28b',
  236: '76edaf',
  239: '95d838',
  244: '4dcaf9',
  248: 'ab7eff',
  249: 'f9d06f',
  250: 'c689fa',
  1136: 'ae9c60',
  902: 'a87bdb',
};
function joinAccent(cell, id, k, main, p) {
  // In key 14 the flame bird has just left the mage's palms.
  const phoenix = id === 119 && k === 14 && p.loX >= 100 && p.hiY < 96;
  const color = phoenix ? 'ffc14c' : accents[id];
  if (!color || (k < 16 && !phoenix && ![230, 248, 1136].includes(id))) return false;
  const pad = id === 250 ? 34 : 18;
  let d = pad * pad + 1,
    bx,
    by,
    ex,
    ey;
  for (let y = p.loY; y <= p.hiY; y++)
    for (let x = p.loX; x <= p.hiX; x++) {
      if (marks[y * S + x] !== p.tag) continue;
      for (let j = Math.max(y - pad, main.loY); j <= Math.min(y + pad, main.hiY); j++) {
        const dy = (j - y) ** 2;
        if (dy >= d) continue;
        for (let i = Math.max(x - pad, main.loX); i <= Math.min(x + pad, main.hiX); i++) {
          if (marks[j * S + i] !== main.tag) continue;
          const gap = dy + (x - i) ** 2;
          if (gap < d) {
            d = gap;
            bx = i;
            by = j;
            ex = x;
            ey = y;
          }
        }
      }
    }
  if (bx === undefined) return false;
  const rgb = color.match(/../g).map((v) => parseInt(v, 16));
  const steps = Math.ceil(Math.sqrt(d) * 2);
  for (let j = 0; j <= steps; j++) {
    const t = j / steps,
      x = bx + t * (ex - bx),
      y = by + t * (ey - by);
    for (let yy = Math.floor(y) - 1; yy <= Math.ceil(y) + 1; yy++)
      for (let xx = Math.floor(x) - 1; xx <= Math.ceil(x) + 1; xx++) {
        const index = 4 * (yy * S + xx),
          a = Math.round((1 - Math.hypot(xx - x, yy - y) / (2.2 - t * 0.65)) * (195 - t * 45));
        if (a > cell[index + 3]) cell.set([...rgb, a], index);
      }
  }
  return true;
}

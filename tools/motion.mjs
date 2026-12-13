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
const directory = process.env.MOTION_OUT || 'public/assets/motion';
const source = new Map();
const cap = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => cap(x) ** 2 * (3 - 2 * cap(x));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
function getSource(u) {
  const { sheet, row } = spriteFor(u.kit, true);
  if (!source.has(sheet.name)) source.set(sheet.name, PNG.sync.read(readFileSync('public/' + sheet.url)));
  const png = source.get(sheet.name);
  const poses = [];
  for (let col = 0; col < sheet.cols; ++col) {
    const pixels = Buffer.alloc(S * S * 4);
    let top = S,
      bottom = 0,
      left = S,
      right = 0;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const i = 4 * ((row * S + y) * png.width + col * S + (sheet.facesRight ? x : S - 1 - x));
        if (png.data[i + 3] < 4) continue;
        png.data.copy(pixels, 4 * (y * S + x), i, i + 4);
        top = Math.min(y, top);
        bottom = Math.max(y, bottom);
        left = Math.min(x, left);
        right = Math.max(x, right);
      }
    if (bottom <= top || left >= right) throw Error(u.kit + ' source empty');
    poses.push({ pixels, top, bottom, left, right });
  }
  return { sheet, poses };
}

// Sample premultiplied RGBA, keeping the transparent edge free of color fringes.
function sample(src, x, y, dst, i) {
  if (x < 0 || y < 0 || x >= S - 1 || y >= S - 1) return;
  const xi = x | 0,
    yi = y | 0,
    k = 4 * (yi * S + xi),
    fx = x - xi,
    fy = y - yi;
  const a = src[k + 3] * (1 - fx) * (1 - fy),
    b = src[k + 7] * fx * (1 - fy),
    c = src[k + S * 4 + 3] * (1 - fx) * fy,
    d = src[k + S * 4 + 7] * fx * fy,
    alpha = a + b + c + d;
  if (alpha < 2) return;
  for (let t = 0; t < 3; t++)
    dst[i + t] = Math.round(
      (src[k + t] * a + src[k + 4 + t] * b + src[k + S * 4 + t] * c + src[k + S * 4 + 4 + t] * d) / alpha,
    );
  dst[i + 3] = Math.round(alpha);
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
const make = () => Buffer.alloc(S * S * 4);
const index = (x, y) => (y * S + x) * 4;

function stage(u, pose, base) {
  const h = pose.bottom - pose.top,
    width = pose.right - pose.left;
  const span = Math.min(1, (u.isFlying ? 137 : 149) / h, (base ? 153 : 160) / width);
  const center = clamp(96, pose.right - 80 / span, pose.left + 80 / span);
  const pixels = make();
  for (let y = 10; y <= floor; y++)
    for (let x = 8; x <= 184; x++)
      sample(pose.pixels, center + (x - 96) / span, pose.bottom + (y - floor) / span, pixels, index(x, y));
  return pixels;
}

function over(out, k, src, i, shade = 1) {
  const a = src[i + 3] / 255;
  if (!a) return;
  const b = (out[k + 3] / 255) * (1 - a);
  for (let c = 0; c < 3; c++)
    out[k + c] = Math.min(255, Math.round((src[i + c] * a * shade + out[k + c] * b) / (a + b)));
  out[k + 3] = Math.round((a + b) * 255);
}

function contains(contour, x, y) {
  let inside = false;
  for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
    const [xi, yi] = contour[i],
      [xj, yj] = contour[j];
    if (yi > y !== yj > y && x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) inside = !inside;
  }
  return inside;
}
// Split the limb under the cloth, preserving a small lap around the hip.
// A central seam may lie in a coat or a shield, so keep a separate top piece.
function cut(plate, r) {
  const feet = hooves[r.kind] ?? [r.left, r.right];
  const pieces = feet.map(() => make()),
    trunk = Buffer.from(plate),
    cover = make();
  const [lo, hi] = propLimits[r.kind] ?? [0, 192];
  const contours = footContours[r.id];
  for (let y = Math.min(...r.lines) - 5; y <= floor; y++)
    for (let x = 0; x < S; x++) {
      const k = index(x, y);
      if (!plate[k + 3]) continue;

      let joint = 0;
      while (joint < feet.length - 1 && x > (feet[joint] + feet[joint + 1]) / 2) joint++;
      if (contours) {
        joint = contours.findIndex((edge) => contains(edge, x, y));
        if (joint < 0) continue;
      }
      const line = r.lines[joint],
        step = y - line;
      const mid = Math.abs(x - r.pelvis);
      const fixed =
        x < lo ||
        x > hi ||
        (r.kind === 'pet' && x > 115) ||
        (r.kind === 'doe' && x >= 131) ||
        (r.kind === 'stag' && x >= 129) ||
        (r.id === 244 && joint === 0 && x > 71 && y < 154) ||
        (r.id === 103 && ((y < 148 && x < 108) || (x > 58 && x < 106 && y <= 158))) ||
        (r.id === 117 && ((x >= 53 && x < 104) || (x > 125 && y < 168))) ||
        (r.id === 137 && x <= 83 && y < 171) ||
        (r.id === 231 && ((x >= 63 && x <= 109) || (x < 63 && y < 163))) ||
        (r.id === 246 && x >= 60 && x <= 99 && y < 166) ||
        (r.id === 249 && x <= 36) ||
        (r.id === 228 && x >= 127) ||
        (r.id === 201 && x > 111 && y < 137) ||
        (r.id === 136 && x < 48 && y < 134) ||
        (r.id === 145 && x < 51 && y < 125);
      if (step < -4 || (!contours && fixed)) continue;
      const hem =
        !contours && feet.length === 2 && mid < Math.min(14, Math.abs(feet[joint] - r.pelvis) * 0.38) && step < 19;
      if (!hem) plate.copy(pieces[joint], k, k, k + 4);
      if (hem || step <= 1) plate.copy(cover, k, k, k + 4);
      if (step > 0) trunk.fill(0, k, k + 4);
    }
  return { feet, pieces, trunk, cover };
}

// Solve the two projected links with a positive bend at the knee. The foot
// swings in a sagittal plane, with the far side foreshortened in this view.
function joint(dx, dy, link) {
  const d = Math.max(1, Math.hypot(dx, dy));
  return dx * 0.5 + (Math.sqrt(Math.max(0.05, link * link - d * d * 0.25)) * dy) / d;
}
function limb(r, parts, idx, t, bob, rest) {
  const four = parts.feet.length === 4;
  const phase = (t + (r.kind === 'walker' ? [0.5, 0.75, 0, 0.25] : four ? [0.5, 0, 0, 0.5] : [0.5, 0])[idx]) % 1;
  const lift = phase <= 0.5 ? 0 : Math.sin((phase - 0.5) * TAU) ** 2;
  const beat = phase < 0.5 ? 1 - 4 * phase : 2 * smooth(2 * phase - 1) - 1;
  const x = parts.feet[idx],
    hip = r.lines[idx],
    length = floor - hip;
  const dx = x - r.pelvis;
  const bind = four ? x : r.pelvis + dx * 0.32;
  const depth = four ? (idx === 0 || idx === 2 ? 1 : -1) : idx === 0 ? 1 : -1;
  const armored =
    !!footContours[r.id] ||
    r.kind === 'blade' ||
    r.kind === 'guard' ||
    r.kind === 'maul' ||
    [103, 109, 130, 137, 143, 231, 246].includes(r.id);
  const stride = four
    ? Math.min(14, r.lift * 0.77, length * 0.31)
    : Math.min(34, length * (armored ? 0.36 : 0.55), Math.abs(dx) * 0.62);
  const travel = stride * (1 - rest);
  const offset = beat * travel - (four ? 0 : Math.sign(dx) * stride * (0.87 - 0.41 * rest));
  const rise = (1 - rest) * (Math.min(length * 0.24, r.lift * 0.54) * lift + (depth < 0 ? 1.2 : 0));
  const rot = (Math.sin(phase * TAU * 2) * 0.23 + (idx === 0 ? 0.08 : -0.13)) * lift * (1 - rest);
  const calf = clamp(length * (armored ? 0.47 : 0.38), 6, 21);
  const my = floor - calf;
  const root = hip - bob,
    top = my - rise;
  const hipX = mix(bind, x, 0.35),
    link = 0.52 * Math.hypot(x - hipX, length);
  const kink = joint(x + offset - hipX, length + bob - rise, link) - joint(x - hipX, length, link) - offset * 0.5;
  const knee = clamp(kink * 0.38, -length * 0.1, length * 0.12);
  const layer = make(),
    piece = parts.pieces[idx];
  const minY = Math.max(0, Math.floor(root - 4)),
    maxY = Math.min(190, Math.ceil(floor - rise + 9));
  const minX = Math.max(0, Math.floor(Math.min(x, x + offset) - 65)),
    maxX = Math.min(S - 1, Math.ceil(Math.max(x, x + offset) + 65));
  const co = Math.cos(rot),
    si = Math.sin(rot);
  for (let yy = minY; yy <= maxY; yy++) {
    const t = cap((yy - root) / Math.max(3, top - root)),
      arc = 4 * t * (1 - t);
    const rotation = smooth((t - 0.6) * 2.5);
    const shift = offset * t + knee * arc;
    const py = yy + mix(bob, rise, t);
    for (let xx = minX; xx <= maxX; xx++) {
      const footX = xx - x - offset,
        footY = yy - top;
      const px = xx - shift + rotation * ((co - 1) * footX + si * footY);
      const sy = py + rotation * ((co - 1) * footY - si * footX);
      sample(piece, px, sy, layer, index(xx, yy));
    }
  }
  return { layer, depth };
}
function legPass(r, parts, t, bob, rest) {
  const out = make();
  const layers = parts.feet.map((x, i) => limb(r, parts, i, t, bob, rest));
  layers.sort((a, b) => a.depth - b.depth);
  for (const { layer, depth } of layers)
    for (let k = (r.hip - 20) * S * 4; k < layer.length; k += 4)
      if (layer[k + 3]) over(out, k, layer, k, depth < 0 ? 0.89 : 1);
  return out;
}

// A rolling contact is locked to distance, including under acceleration.
function axleSample(gears, plate, x, y, angle, out, k) {
  for (const [cx, cy, rad, ratio] of gears) {
    const dx = (x - cx) / ratio,
      dy = y - cy,
      d = Math.hypot(dx, dy);
    if (d > rad) continue;
    const a = angle * smooth((rad - d) / 2.4),
      co = Math.cos(a),
      si = Math.sin(a);
    sample(plate, cx + ratio * (dx * co + dy * si), cy + dy * co - dx * si, out, k);
    return true;
  }
  return false;
}

// The rotor tips extend four rows below the hub. Isolate both wings of the
// disk in bind space, then move the cockpit and the disk independently.
function splitRotor(base) {
  const blades = make(),
    body = Buffer.from(base);
  for (let y = 0; y < 62; y++)
    for (let x = 0; x < S; x++) {
      if (x >= 82 && x <= 105) continue;
      const k = index(x, y);
      base.copy(blades, k, k, k + 4);
      body.fill(0, k, k + 4);
    }
  return { blades, body };
}
function projectRotor(out, blades, angle) {
  const zoom = Math.sqrt(0.054 + 0.946 * Math.cos(angle) ** 2);
  const sy = 10.4 * Math.sin(2 * angle);
  for (let y = 24; y < 75; y++)
    for (let x = 18; x < 171; x++) {
      const h = (x - 94) / zoom;
      sample(blades, 94 + h, y - (sy * h) / 72, out, index(x, y));
    }
}

function locomotion(u, rig, phase, idle) {
  const { r, base, parts } = rig;
  const t = phase * TAU,
    work = idle ? 0 : 1;
  const four = hooves[r.kind],
    gear = axles[r.kind];
  const stride = Math.cos(t) * work,
    passing = Math.sin(t);
  const breath = Math.sin(t + 0.1),
    grounded = r.kind !== 'crystal' && !u.isFlying;
  const load =
    r.kind === 'robe'
      ? 0.79
      : r.kind === 'walker'
        ? 0.61
        : r.kind === 'guard' || r.kind === 'blade'
          ? 0.64
          : u.roleClass === 'tank' || u.artillery
            ? 0.83
            : 1;
  const bob = idle
    ? 1.3 * breath
    : (four ? 3.2 : r.kind === 'piston' ? 3.9 : clamp(r.lift * 0.29, 3.42, 6.6)) *
      (0.26 - 0.74 * Math.cos(2 * t)) *
      load;
  const out = parts ? legPass(r, parts, phase, bob, idle ? 1 : 0) : make();
  const src = rig.rotor?.body ?? parts?.trunk ?? base;
  if (rig.rotor) projectRotor(out, rig.rotor.blades, t + (idle ? 0.29 : 0.09));
  const secondary = make(),
    capey = parts?.cover;
  const center = r.pelvis;
  for (let y = 0; y <= 183; y++) {
    const torso = smooth((r.hip + 12 - y) / 64),
      head = smooth((96 - y) / 45);
    const arm = smooth((y - 51) / 43) * smooth((r.hip + 14 - y) / 35);
    const lower = smooth((y - r.hip + 4) / 44);
    for (let x = 2; x < 190; x++) {
      const k = index(x, y);
      if (gear && !idle && axleSample(gear, src, x, y, t, out, k)) continue;
      const side = (x - center) / 78,
        outer = smooth((Math.abs(side) - 0.28) * 1.4);
      let px = x,
        py = y;
      if (gear) {
        py += smooth((145 - y) / 34) * (idle ? 0.6 * breath : 1.31 * Math.sin(2 * t) + side * 1.22 * Math.cos(t));
        px += torso * (idle ? 0.3 * breath : 1.53 * Math.cos(t));
      } else if (!grounded) {
        const rear = smooth((86 - x) / 54),
          front = smooth((x - 108) / 47);
        const wing = Math.sin(t - 0.72 * outer) * (idle ? 0.61 : 1);
        const air = r.kind;
        if (air === 'rotor') {
          const tilt = smooth((y - 58) / 40);
          px += (idle ? 0.016 : 0.048) * (y - 107) * Math.sin(t + 0.3) * tilt;
          py += ((idle ? 1.7 : 2.6) * outer * Math.sin(t - 0.4 * side) + (idle ? 0.85 : 3.33) * side * breath) * tilt;
        } else if (['wings', 'bat', 'gryphon', 'glide', 'hippogryph', 'jets'].includes(air)) {
          const up = smooth((148 - y) / 52);
          const feather = rear + 0.56 * front;
          const beat = air === 'glide' ? 4 : air === 'jets' ? 6 : 17;
          py += up * beat * wing * feather + 1.5 * passing * (1 - up);
          px += up * (x - 96) * 0.09 * feather * Math.cos(2 * t + 0.2);
        } else {
          px += (idle ? 0.016 : 0.048) * (y - 107) * Math.sin(t + 0.3);
          py +=
            (idle ? 1.7 : air === 'crystal' ? 5 : 2.6) * outer * Math.sin(t - 0.4 * side) +
            (idle ? 0.85 : 3.33) * side * breath;
        }
      } else {
        const flow = smooth((center - 22 - x) / 47);
        const weight = parts ? smooth((floor - y) / 19) : smooth((floor - y) / 56);
        const counter = Math.sin(t - 0.78);
        const torque =
          (idle
            ? 0.92
            : r.kind === 'walker'
              ? 2.44
              : r.kind === 'robe' || u.roleClass === 'tank' || u.artillery
                ? 2.94
                : 3.6) * counter;
        const armDrive = (idle ? 0.72 : u.archetype === 'melee' ? 4.7 : 3.2) * arm * outer * Math.sin(t - 0.46);
        px -= armDrive * (side < 0 ? 1 : -0.66);
        py += armDrive * 0.52 * side;
        px -= weight * (torque * torso + 2.5 * stride * arm + head * 0.74 * breath);
        py += weight * (bob + 0.72 * head * breath + side * torque * 0.86 * arm);
        // Delay free ends. Heavy armor stays with the trunk.
        const follow = flow * (1 - head) * (u.roleClass === 'tank' ? 0.58 : 1);
        py += follow * (idle ? 1.62 : 3.6) * Math.sin(t * 2 - 1.9 * flow);
        px += follow * (idle ? 1 : 2.4) * Math.cos(t - 1.4 * flow);
        if (r.kind === 'robe') {
          px += lower * (idle ? 1.7 : 6.1) * Math.sin(t - 1.4 * lower);
          py += lower ** 2 * (idle ? 1.1 : 3.6) * (1 + Math.sin(2 * t + side * 3));
        }
      }
      if (parts) {
        sample(src, px, py, secondary, k);
        if (secondary[k + 3]) over(out, k, secondary, k);
        secondary[k + 3] = 0;
        sample(capey, px, py, secondary, k);
        if (secondary[k + 3]) over(out, k, secondary, k);
      } else if (rig.rotor && y < 75) {
        sample(src, px, py, secondary, k);
        if (secondary[k + 3]) over(out, k, secondary, k);
      } else sample(src, px, py, out, k);
    }
  }
  return out;
}

function buildRig(u) {
  const rig = getSource(u);
  const r = { ...skeleton(u.id), lines: legLines(u.id), id: u.id },
    base = stage(u, rig.poses[0], true);
  const parts = r.left > 0 && r.kind !== 'robe' ? cut(base, r) : undefined;
  const rotor = r.kind === 'rotor' ? splitRotor(base) : undefined;
  return { ...rig, r, base, parts, rotor };
}

import { passage } from './pose-tracking.mjs';

// Each pair is [frame on our contact clock, authored key position].
// Contact always starts on sample 6, independently of the number of source keys.
function choreography(u, s) {
  if (s.walkCols === 4)
    return [
      [0, 7],
      [4, 4],
      [5, 5],
      [6, 6],
      [9, 6],
      [13, 7],
      [15, 7],
    ];
  if (s.walkCols === 3) {
    if (u.id === 104 || u.id === 206)
      return [
        [0, -1],
        [2, 3],
        [4, 4],
        [5, 4],
        [6, 5],
        [9, 5],
        [15, -1],
      ];
    return [
      [0, -1],
      [3, 3],
      [5, 3],
      [6, 4],
      [8, 4],
      [11, 5],
      [15, -1],
    ];
  }
  if (s.cols === 9)
    return [
      [0, 1],
      [2, 3],
      [5, 4],
      [6, 5],
      [8, 6],
      [11, 7],
      [14, 8],
      [15, 1],
    ];
  if (s.cols === 6)
    return [
      [0, -1],
      [2, 1],
      [4, 2],
      [5, 2],
      [6, 3],
      [7, 4],
      [11, 5],
      [15, -1],
    ];
  return [
    [0, -1],
    [4, 1],
    [5, 1],
    [6, 2],
    [9, 2],
    [15, -1],
  ];
}

function poseShift(plate, pitch, press, reach, drift = 0) {
  const out = make();
  for (let y = 1; y <= 182; y++) {
    const ankle = smooth((floor - y) / 56),
      h = (floor - y) / 145;
    const shoulder = smooth((h - 0.13) * 2.3);
    for (let x = 0; x < 192; x++) {
      const dx = x - 96,
        gear = dx < 0 ? 0.56 : 1;
      const flow = smooth((67 - x) / 47);
      const py = y + ankle * (press + dx * pitch * 0.46 + drift * flow);
      const px = x - ankle * (pitch * (97 - y) + reach * gear * shoulder - drift * 0.56 * flow);
      sample(plate, px, py, out, index(x, y));
    }
  }
  return out;
}
function combat(u, rig) {
  const keys = choreography(u, rig.sheet),
    poses = rig.poses.map((p, i) => stage(u, p, i === 0));
  const rest = locomotion(u, rig, 0.04, true);
  const get = (i) => (i < 0 ? rest : poses[i]);
  const heavy = u.roleClass === 'tank',
    isSpell = u.archetype === 'magic',
    ranged = u.attackRange > 2;
  const curves = [];
  for (let j = 0; j < keys.length - 1; j++) {
    const [i, a] = keys[j],
      [end, b] = keys[j + 1];
    const shift = end - i > 1 && a !== b ? passage(get(a), get(b), sample) : null;
    for (let k = i; k < end; k++) {
      const f = (k - i) / (end - i);
      const v = end - i === 2 ? 0.65 : mix(f, smooth(f), 0.2);
      const frame = shift ? shift(v) : get(a);
      const anticipation = clamp(k / 5, 0, 1);
      const settle = k < 6 ? 0 : Math.cos(((k - 6) * Math.PI) / 7) * Math.exp((6 - k) * 0.28);
      const action = k < 6 ? -smooth(anticipation) : settle;
      const reach = (ranged ? -4.2 : heavy ? 6.2 : 7.8) * action;
      const rise = k < 6 ? (isSpell ? 4.3 : -3.7) * anticipation : -(heavy ? 5.8 : isSpell ? 1.9 : 3.5) * settle;
      curves.push(poseShift(frame, action * (ranged ? -0.053 : 0.074), rise, reach, 1.9 * Math.sin((k - 1) * 0.58)));
    }
  }
  curves.push(poseShift(get(keys.at(-1)[1]), 0.002, 0.26, 0.15, 0.48));
  // Match the anticipation into the release without ever moving the
  // contact frame away from the simulation tick. Recoil dissipates into the
  // next pose, rather than holding a still frame for the whole recovery.
  const snap = passage(curves[4], curves[6], sample);
  if (rig.sheet.walkCols !== 4 && u.id !== 104 && u.id !== 206) curves[5] = snap(0.45);
  if (rig.sheet.cols === 9) {
    curves[4] = passage(curves[3], curves[5], sample)(0.56);
  }
  return curves;
}
function animation(u, rig) {
  const gait = Array.from({ length: 16 }, (_, k) => locomotion(u, rig, k / 16, false));
  const attack = combat(u, rig);
  const idle = Array.from({ length: 8 }, (_, k) =>
    rig.sheet.walkCols === 4
      ? poseShift(
          stage(u, rig.poses[7], false),
          0.015 * Math.cos((k * Math.PI) / 4),
          1.75 * Math.sin((k * Math.PI) / 4),
          0,
          1.8 * Math.sin(((k - 1) * Math.PI) / 4),
        )
      : locomotion(u, rig, k / 8, true),
  );
  const hit = [
    [-0.079, -3, -5, 1],
    [-0.124, -5, -8, 3],
    [-0.056, -2, -4, 4],
    [0.021, 1, 2, 2],
  ];
  const landing = [
    [0.017, 4, -1, -5],
    [0.065, -9, 1, 4],
    [0.035, -6, 2, 3],
    [-0.012, 2, 0.65, -1],
  ];
  // The hips brake, the leading shoulder drops and the feet trade support.
  const poses = (n, fn) => Array.from({ length: n }, (_, i) => fn(i / (n - 1), i));
  const turn = poses(8, (t) => {
    const brake = Math.sin(t * Math.PI),
      twist = Math.sin(t * TAU);
    return poseShift(
      locomotion(u, rig, 0.19 + t * 0.43, false),
      -0.072 * twist - 0.003,
      -4.2 * brake,
      twist * 4.4,
      1.5 + 2 * brake,
    );
  });
  // Wind-up and strike are taken from the original authored keys. A different
  // recoil envelope per class lets casts read independently of normal attacks.
  const caster = u.archetype === 'magic',
    archer = u.archetype === 'ranged',
    heavy = u.roleClass === 'tank' || u.archetype === 'siege',
    airborne = u.isFlying;
  const cast = poses(16, (t, i) => {
    const gather = i < 6 ? Math.sin((Math.PI * i) / 11) : 0;
    const release = i < 6 ? 0 : Math.cos((i - 6) * 0.52) * Math.exp(-(i - 6) * 0.29);
    const lag = Math.sin((i - 1) * 0.54) * Math.sin(t * Math.PI);
    const accent = release - gather;
    const reach = (caster ? 4.4 : archer ? -4 : heavy ? 4.1 : 5.6) * accent;
    return poseShift(
      attack[i],
      0.006 + (caster ? 0.024 : archer ? -0.042 : 0.047) * accent,
      (caster ? 4.4 : airborne ? 2.3 : -4.1) * gather - (heavy ? 4.6 : 2) * release + 0.27,
      reach + 0.34,
      2.8 * lag + 0.51,
    );
  });
  const finish =
    u.rarity < 4
      ? []
      : poses(12, (t, i) => {
          const swing = Math.sin(t * Math.PI),
            trail = Math.sin(t * TAU);
          const key = idle[Math.floor(t * 7)];
          return poseShift(
            key,
            0.007 + (caster ? -0.034 : 0.043) * trail - 0.026 * swing,
            1.5 * trail - 2.1 * swing + 0.19,
            3.9 * swing + 0.12,
            3.8 * trail + 0.28,
          );
        });
  const appear =
    u.rarity < 5
      ? []
      : poses(16, (t, i) => {
          const weight = u.id === 144 ? 1.22 : u.id === 145 ? 1.09 : 0.84;
          const brace = Math.exp(-Math.pow((t - 0.58) / 0.16, 2));
          const spring = (1 - t) * Math.cos(t * TAU);
          return poseShift(
            idle[Math.floor(t * 7)],
            weight * (0.096 * brace - 0.052 * spring) + 0.001,
            weight * (4.6 * spring - 8.7 * brace) + 0.4,
            weight * (4 * brace - 3.6 * spring) + 0.1,
            2.8 * Math.sin(t * TAU) + 0.33,
          );
        });
  return [
    ...gait,
    ...attack,
    ...idle,
    ...[...hit, ...landing].map((q) => poseShift(idle[0], ...q)),
    ...turn,
    ...cast,
    ...finish,
    ...appear,
  ];
}
function bounds(pixels) {
  let x0 = S,
    y0 = S,
    x1 = 0,
    y1 = 0;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      if (!pixels[i + 3]) {
        if (pixels[i] || pixels[i + 1] || pixels[i + 2]) throw Error('RGB outside silhouette');
        continue;
      }
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  return { x0, y0, x1, y1 };
}

// Normalize every pose onto the same support plane without rescaling
// individual boots. Preserve the transparent edge when space is tight.
function pack(atlas, frame, i, id) {
  const b = bounds(frame);
  let dx = clamp(0, 5 - b.x0, 186 - b.x1),
    dy = floor - b.y1;
  if (b.y0 + dy < 14 || b.x0 + dx < 5 || b.y1 < 40) {
    const scale = Math.min(159 / (b.y1 - b.y0), 180 / (b.x1 - b.x0));
    if (!(scale > 0.85 && scale < 1)) throw Error('Stage ' + id + ' ' + i + ' ' + JSON.stringify(b));
    const tight = make();
    for (let y = 12; y <= floor; y++)
      for (let x = 1; x < 191; x++) sample(frame, 96 + (x - 96) / scale, b.y1 + (y - 174) / scale, tight, index(x, y));
    return pack(atlas, tight, i, id);
  }
  const ox = (i % 8) * S + dx,
    oy = (i >> 3) * S + dy;
  for (let y = b.y0; y <= b.y1; y++) {
    frame.copy(atlas.data, 4 * ((oy + y) * W + ox + b.x0), index(b.x0, y), index(b.x1 + 1, y));
  }
}
function bake(u) {
  const rig = buildRig(u);
  const atlas = new PNG({ width: W, height: H(u.rarity) });
  const cells = animation(u, rig);
  if (cells.length !== poseCount(u.rarity)) throw Error('Frame count ' + u.id);
  cells.forEach((bytes, i) => pack(atlas, bytes, i, u.id));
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

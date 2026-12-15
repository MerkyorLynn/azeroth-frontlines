// 64 mythic / 48 regular and companion poses. The input artwork and all project portraits stay intact.
// Each piece is sampled in its own bind space, then composited in depth order.
import { skeleton, legLines, hooves, axles, propLimits, footContours } from './rigs.mjs';
const S = 192,
  W = 8 * S,
  floor = 174,
  TAU = 2 * Math.PI;
const cap = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => cap(x) ** 2 * (3 - 2 * cap(x));
function getSource(sheet, row, png) {
  const poses = [];
  for (let col = 0; col < sheet.cols; ++col) {
    const pixels = new Uint8Array(S * S * 4);
    let top = S,
      bottom = 0,
      left = S,
      right = 0;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const i = 4 * ((row * S + y) * png.width + col * S + (sheet.facesRight ? x : S - 1 - x));
        if (png.data[i + 3] < 4) continue;
        pixels.set(png.data.subarray(i, i + 4), 4 * (y * S + x));
        top = Math.min(y, top);
        bottom = Math.max(y, bottom);
        left = Math.min(x, left);
        right = Math.max(x, right);
      }
    if (bottom <= top || left >= right) throw Error(sheet.name + ' source empty');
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
const make = () => new Uint8Array(S * S * 4);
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
    trunk = new Uint8Array(plate),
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
      if (!hem) pieces[joint].set(plate.subarray(k, k + 4), k);
      if (hem || step <= 1) cover.set(plate.subarray(k, k + 4), k);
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
    body = new Uint8Array(base);
  for (let y = 0; y < 62; y++)
    for (let x = 0; x < S; x++) {
      if (x >= 82 && x <= 105) continue;
      const k = index(x, y);
      blades.set(base.subarray(k, k + 4), k);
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
          // The rotor is on its own spin clock. Counter-sway the hanging
          // cockpit below the mast; the hub remains on the blade axis.
          const suspension = smooth((y - 49) / 43);
          px += (idle ? 0.016 : 0.048) * (y - 107) * Math.sin(t + 0.3) * tilt;
          px -= 4.75 * work * Math.cos(t - 0.22) * suspension;
          py += 1.6 * work * Math.sin(2 * t - 0.62) * outer * suspension;
          py += ((idle ? 1.7 : 2.6) * outer * Math.sin(t - 0.4 * side) + (idle ? 0.85 : 3.33) * side * breath) * tilt;
        } else if (['wings', 'bat', 'gryphon', 'glide', 'hippogryph', 'jets'].includes(air)) {
          const up = smooth((148 - y) / 52);
          const feather = rear + 0.56 * front;
          const beat = air === 'glide' ? 4 : air === 'jets' ? 6 : 17;
          py += up * beat * wing * feather + 1.5 * passing * (1 - up);
          px += up * (x - 96) * 0.09 * feather * Math.cos(2 * t + 0.2);
        } else {
          if (air === 'crystal' && !idle) {
            // The floating golem banks along an ellipse. Its heavy fists
            // continue travelling as the shoulder changes direction.
            const hand = smooth((y - 78) / 49) * outer;
            px -= 4.65 * Math.cos(t - 0.16) + hand * 4.1 * Math.sin(t - 1.2);
            py += hand * side * 5.2 * Math.cos(t - 0.74);
          }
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

function buildRig(u, rig) {
  const r = { ...skeleton(u.id), lines: legLines(u.id), id: u.id },
    base = stage(u, rig.poses[0], true);
  const parts = r.left > 0 && r.kind !== 'robe' ? cut(base, r) : undefined;
  const rotor = r.kind === 'rotor' ? splitRotor(base) : undefined;
  return { ...rig, r, base, parts, rotor };
}

import { passage } from './pose-tracking.mjs';

import { mageKey } from './mage-poses.mjs';
import { walkPhase, actionPhase } from './pose-phase.mjs';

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
      sample(plate, mix(x, px, smooth(Math.min(x, 191 - x) / 15)), py, out, index(x, y));
    }
  }
  return out;
}
// Every interval uses bidirectional registration of distinct painted
// poses. On the final approach prefer the wind-up before the simulation
// commits a hit; the next key is exactly the release, never a frame early.
function sequence(u, id, keys, special = false) {
  const hit = special ? (u.rarity === 5 ? 6 : 4) : (u.rarity === 5 ? 4 : 3);
  const output = [];
  for (let i = 0; i < keys.length - 1; i++) {
    const [start, a] = keys[i], [end, b] = keys[i + 1];
    if (!a || !b || a === b || start !== output.length || end <= start) throw Error('Invalid pose ' + id);
    const between = end - start > 1 ? passage(a, b, sample) : null;
    for (let k = start; k < end; k++) {
      const f = (k - start) / (end - start);
      const t = end === hit ? 0.84 * f : mix(f, smooth(f), 0.26);
      const plate = f ? between(t) : a;
      output.push(actionPhase(u, id, plate, k, sample, special));
    }
  }
  output.push(actionPhase(u, id, keys.at(-1)[1], output.length, sample, special));
  return output;
}
function walk(poses, longStep) {
  return poses.flatMap((p, i) => {
    const blend = passage(p, poses[(i + 1) % poses.length], sample);
    const steps = 16 / poses.length;
    return Array.from({ length: steps }, (_, j) => {
      // At the exact half-pose, prefer the open silhouette on the swing
      // side. The supporting shin crosses in front on the following key.
      if (longStep && j === 2) return blend(i % 2 ? 0.55 : 0.45);
      return j ? blend(j / steps) : p;
    });
  });
}
function animation(u, rig, stride, paint, cast, companion, key, cycle, action) {
  const red = u.rarity === 5;
  const readRow = (sheet, row) =>
    getSource({ cols: sheet.width / S, name: 'source', facesRight: true }, row, sheet).poses.map((p) => p.pixels);
  // Airborne alternates override grounded travel, leaving the original attack row intact.
  const march = stride
    ? readRow(stride, 0)
    : paint
      ? readRow(paint, 0)
      : companion
        ? readRow(companion, 0).slice(0, 4)
        : rig.sheet.walkCols === 4
          ? rig.poses.slice(0, 4).map((p) => p.pixels)
          : null;
  // Twenty-five independently painted / contact-registered walks arrive
  // in final cell space. The legacy row is still the bind pose for attacks.
  const authored = cycle ? Array.from({length: 16}, (_, k) => {
    const tile = make();
    for (let y = 0; y < S; y++) {
      const offset = 4 * (((k >> 3) * S + y) * W + (k % 8) * S);
      tile.set(cycle.data.subarray(offset, offset + S * 4), y * S * 4);
    }
    return tile;
  }) : undefined;
  // V33 paints use row 1 for travel and row 2 for four strike and
  // four cast poses. Use the simulation contact/release phases exactly.
  const expansion = paint && paint.v33;
  const lead = u.id === 136 || u.id === 244;
  if (lead && !authored) throw Error('Required 16-frame walk ' + key);
  const gait = expansion ? walk(march, false) : lead ? authored : march
    ? walk(march, red && march.length === 4).map((cell, k) => walkPhase(u, cell, k, sample, key))
    : Array.from({ length: 16 }, (_, k) => locomotion(u, rig, k / 16, false));
  const rest = march ? march[0] : locomotion(u, rig, 0.04, true);
  const heavy = u.roleClass === 'tank' || u.archetype === 'siege';
  let attack;
  if (expansion) {
    const [a,b,c,d] = readRow(paint, 1);
    const ready = passage(rest, a, sample)(0.39);
    const recovery = passage(d, rest, sample)(0.89);
    attack = sequence(u, key, red
      ? [[0, ready],[1,a],[3,b],[4,c],[8,d],[11,recovery]]
      : [[0,ready],[1,a],[2,b],[3,c],[6,d],[9,recovery]]);
  } else if (action) {
    const [a,b,c,d,e,f,g,h] = readRow(action, 0);
    attack = sequence(u, key, [[0,a],[1,b],[2,c],[3,d],[4,e],[5,f],[8,g],[11,h]]);
  } else if (stride?.height === 2 * S) {
    const [lift, brace, strike, settle] = readRow(stride, 1);
    attack = sequence(u, key, [[0, rest], [1, lift], [2, brace], [3, strike], [6, settle], [9, rest]]);
  } else if (paint || companion) {
    const [a, b, c, d, e, f, g, h] = paint ? readRow(paint, 1) : readRow(companion, 0).slice(4);
    attack = sequence(u, key, red
      ? [[0, a], [1, b], [2, c], [3, d], [4, e], [5, f], [8, g], [11, h]]
      : companion
        ? [[0, rest], [1, a], [2, b], [3, c], [6, d], [9, rest]]
        : [[0, a], [1, c], [2, d], [3, e], [4, f], [7, g], [9, h]]);
  } else {
    // Keep authored lift/contact/settle rather than decimating a legacy
    // sixteen-frame hit with repeated exposure on the contact painting.
    const p = rig.poses.map((art, i) => key === 244 ? mageKey(key, i, art.pixels, sample, false) : stage(u, art, i === 0));
    const s = rig.sheet;
    const beats = s.walkCols === 4
      ? [[0, p[7]], [2, p[4]], [3, p[5]], [4, p[6]], [9, p[7]], [11, rest]]
      : s.walkCols === 3
        ? (u.id === 104 || u.id === 206)
          ? [[0, rest], [1, p[3]], [2, p[4]], [3, p[5]], [9, rest]]
          : [[0, rest], [1, p[3]], [3, p[4]], [6, p[5]], [9, rest]]
        : s.cols === 9
          ? [[0, p[1]], [1, p[3]], [2, p[4]], [3, p[5]], [4, p[6]], [6, p[7]], [8, p[8]], [9, p[1]]]
          : s.cols === 6
            ? [[0, rest], [1, p[1]], [2, p[2]], [3, p[3]], [4, p[4]], [6, p[5]], [9, rest]]
            : [[0, rest], [1, p[1]], [3, p[2]], [9, rest]];
    attack = sequence(u, key, beats);
  }
  const [a, b, c, d] = (u.id === 244 ? cast.map((p, i) => mageKey(key, i, p, sample, true)) : cast) || readRow(companion, 0).slice(5, 7);
  const prepare = expansion ? passage(rest, a, sample)(0.24) : rest;
  const settle = expansion ? passage(d, rest, sample)(0.84) : rest;
  const special = sequence(u, key, red
    ? [[0, prepare], [2, a], [4, b], [6, c], [10, d], [15, settle]]
    : expansion ? [[0,prepare],[1,a],[3,b],[4,c],[7,d],[11,settle]]
      : [[0, rest], [2, a], [4, b], [11, rest]], true);
  const frames = (n, fn) => Array.from({ length: n }, (_, i) => fn(i / n, i));
  const land = frames(red ? 6 : 3, (t, k) => {
    const b = red ? [3.2, 1.5, -4, -7, -2.5, 1.2] : [2, -6, 0.8];
    return poseShift(
      rest,
      (heavy ? 0.061 : 0.038) * Math.sin(t * TAU - 0.7),
      b[k],
      -1.1 + Math.sin(t * TAU) * 2.5,
      3 * Math.cos(t * TAU),
    );
  });
  const turn = frames(red ? 4 : 2, (t, k) => {
    const twist = Math.cos(TAU * t);
    return poseShift(
      gait[red ? [3, 5, 8, 10][k] : [3, 10][k]],
      -0.047 * twist,
      -2.2 + 1.6 * twist,
      twist * 4.8,
      2.3 * twist,
    );
  });
  const idle = frames(red ? 6 : 3, (t) => {
    const p = t * TAU;
    if (!march) return locomotion(u, rig, t, true);
    return poseShift(rest, 0.013 * Math.cos(p), 2 * Math.sin(p), 0.97 * Math.cos(p - 0.76), 2.2 * Math.sin(p - 1.21));
  });
  const impact = (
    red
      ? [
          [-0.069, -3, -5, 1],
          [-0.102, -5, -6, 2],
          [-0.044, -2, -4, 3],
          [0.024, -1, 1, 2],
        ]
      : [
          [-0.097, -4, -6, 2],
          [0.018, -1, 1, 1],
        ]
  ).map((coeff) => poseShift(rest, ...coeff));
  return [...(authored || gait), ...attack, ...special, ...land, ...turn, ...idle, ...impact];
}
export function bounds(pixels) {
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

import { cleanEdges } from './contours.mjs';
// One scale per complete animation. Translations may change as boots plant,
// but a raised weapon never shrinks the torso of a single frame.
export function drawAtlas(u, sheet, row, png, stride, paint, cast, companion, key = u.id, cycle, action) {
  const rig = companion || paint ? undefined : buildRig(u, getSource(sheet, row, png));
  const cells = animation(u, rig, stride, paint, cast, companion, key, cycle, action);
  const height = (cells.length / 8) * S,
    data = new Uint8Array(W * height * 4);
  let cleaned = 0;
  const boxes = cells.map((frame, k) => {
    if (!cycle || k >= 16) cleaned += cleanEdges(frame, key, k);
    const b = bounds(frame);
    if (!b.x0 || b.x1 === 191 || b.y0 === 0 || b.y1 === 191) throw Error('Clipped ' + k + ' ' + JSON.stringify(b));
    return b;
  });

  const scale = Math.min(1, ...boxes.slice(cycle ? 16 : 0).flatMap((b) => [159 / (b.y1 - b.y0), 180 / (b.x1 - b.x0)]));
  if (scale < 0.84) throw Error('Oversize ' + u.id);
  cells.forEach((cell, i) => {
    if (cycle && i < 16) {
      for (let y = 0; y < S; y++)
        data.set(cell.subarray(y * S * 4, (y + 1) * S * 4), 4 * (((i >> 3) * S + y) * W + (i % 8) * S));
      return;
    }
    const b = boxes[i],
      tight = scale === 1 ? cell : make();
    if (scale < 1) {
      for (let y = 14; y <= floor; y++)
        for (let x = 1; x < 191; x++)
          sample(cell, 96 + (x - 96) / scale, b.y1 + (y - floor) / scale, tight, index(x, y));
      cleaned += cleanEdges(tight, key, i);
    }
    const { x0, x1, y0, y1 } = bounds(tight);
    const ox = (i % 8) * S + clamp(0, 5 - x0, 186 - x1),
      oy = (i >> 3) * S + floor - y1;
    for (let y = y0; y <= y1; y++)
      data.set(tight.subarray(index(x0, y), index(x1 + 1, y)), 4 * ((oy + y) * W + ox + x0));
  });
  return { width: W, height, data, frames: cells.length, cleaned, scale };
}

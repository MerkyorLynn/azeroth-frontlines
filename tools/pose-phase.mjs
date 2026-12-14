// Body-space choreography for the offline baker. All distances below are
// pixels on the painted 192px plates: no per-frame work is added at runtime.
const S = 192, TAU = 2 * Math.PI;
const sat = (v) => Math.max(0, Math.min(1, v));
const smooth = (v) => sat(v) ** 2 * (3 - 2 * sat(v));
const mix = (a, b, t) => a + (b - a) * t;
const idx = (x, y) => (y * S + x) * 4;
const gear = new Set([124, 131, 150, 219, 232, 246, 250]);
const mounts = new Set([110, 112, 148, 213, 218, 239, 249]);

// Tip aim, bloom color, shoulder pivot and elbow travel. Each era has its
// own socket: the hammer's low impact and the blade's high pivot differ.
// These guide the nearest painted edge, never a free-floating particle.
const sockets = {
  136: [172, 77, 0xc567ff, 102, 80, 0.08],
  1136: [171, 79, 0xeda9ff, 95, 77, 0.08],
  144: [151, 147, 0x58caff, 92, 98, 0.35],
  1144: [145, 138, 0xffd589, 101, 97, 0.37],
  145: [165, 88, 0xbdff30, 102, 92, 0.22],
  1145: [167, 74, 0xb3ff28, 96, 86, 0.21],
  244: [136, 55, 0x7adaff, 95, 86, 0.24],
  1244: [124, 43, 0xc58aff, 96, 80, 0.18],
  133: [159, 90, 0xffba48, 95, 86, 0.33],
  134: [142, 142, 0x6dd4ff, 98, 96, 0.31],
  135: [151, 145, 0xff6b38, 98, 92, 0.34],
  138: [148, 84, 0xc2ff3d, 97, 95, 0.24],
  142: [143, 81, 0xffdf82, 103, 93, 0.17],
  237: [151, 122, 0xffd587, 96, 85, 0.29],
  238: [155, 86, 0x8ef277, 102, 90, 0.21],
  240: [150, 79, 0xffca57, 102, 84, 0.2],
  243: [154, 147, 0xffcd62, 94, 89, 0.34],
  245: [158, 134, 0xffcf69, 97, 92, 0.32],
  101: [154, 137, 0xffb962, 107, 92, 0.4],
  104: [147, 82, 0xcf75ff, 105, 86, 0.085],
  114: [156, 115, 0xff9643, 110, 106, 0.14],
  204: [142, 108, 0xffd760, 98, 87, 0.13],
  206: [155, 78, 0xa1eaff, 105, 86, 0.085],
  246: [158, 74, 0xffa648, 104, 109, 0.085],
};

// Ground contact at 0/8; the down and up are deliberately offset from
// those events. The body rises *after* passing, before the next contact.
const compression = [0.08, -0.76, -1, -0.67, 0.08, 0.77, 1, 0.73];
// The four-key masters span a much longer step than the eight-key
// paintings. Register the two foot centres on each contact drawing and
// the single visible supporting foot at the two occlusions. These are
// bind-space measurements, not screen coordinates.
const feet = {
  144: [[46, 131], 79, [54, 123], 84],
  145: [[24, 170], 70, [58, 152], 108],
};
function solePath(id, frame) {
  const feetAt = feet[id];
  if (!feetAt) return null;
  const half = frame >> 3, u = frame % 8;
  const crossing = feetAt[half * 2 + 1];
  const stride = 2 * 192 / (2.73 * (id === 144 ? 3.05 : id === 145 ? 3.7 : 3.4));
  if (u >= 3 && u <= 5) {
    const desired = 94 + (4 - u) * stride / 8;
    return { a: crossing - desired, b: crossing - desired };
  }
  const [left, right] = feetAt[u < 3 ? half * 2 : 2 - half * 2];
  // Keep the expressive double-contact extension. As the support foot
  // loads, draw it back beneath the hip with the gait clock, while the
  // opposite toe rises behind it. Preserve the width of each boot by
  // concentrating the projected overlap between the two moving shins.
  const reach = Math.min((right - left) / 2, stride * 0.94) * (1 - Math.min(u, 8 - u) * 0.23);
  return { a: left - 94 + reach, b: right - 94 - reach };
}
export function walkPhase(u, pixels, frame, sample, key) {
  // The flying strips have separate saddle offsets on the wing clock.
  // Do not shift the helicopter's independent rotor or the rider saddles.
  if (u.isFlying || u.id === 248) return pixels;
  if (u.id === 136 || u.id === 244) throw Error('Painted walk required for ' + key);
  const out = new Uint8Array(pixels.length);
  const foot = solePath(key, frame);
  const t = frame * TAU / 16;
  const engine = gear.has(u.id), mount = mounts.has(u.id);
  const load = engine ? 0.34 : mount ? 0.79 : u.roleClass === 'tank' ? 0.8 : 1;
  const bob = compression[frame % 8] * 3.5 * load;
  const sway = Math.sin(t + 0.56) * load;
  const lag = Math.sin(t - 0.67) * load;
  // A quarter of a four-key stride spans the planted to passing foot.
  // The optical tracker sees occlusion near the crossed legs. A bottom-up
  // support constraint advances the contact even between painted keys.
  const step = frame % 8;
  const weight = Math.sin(step * Math.PI / 8);
  const support = foot ? 0 : (4 - step) * weight * (mount ? 0.81 : 1.9);
  for (let y = 1; y <= 185; y++) {
    const root = smooth((y - 111) / 53);
    const torso = smooth((166 - y) / 42);
    const elbow = smooth((y - 42) / 44) * smooth((143 - y) / 33);
    const free = smooth((y - 39) / 65) * smooth((168 - y) / 30);
    for (let x = 1; x < 191; x++) {
      const side = (x - 96) / 77;
      const cloak = free * smooth((77 - x) / 55);
      const wave = Math.sin(2 * t - 0.021 * (y - 80) - 1.53 * cloak);
      const tip = smooth((x - 108) / 49) * elbow;
      // The rear leg lives behind the supporting shin, then comes through
      // and picks up frontal light on take-off. No alpha-only dither.
      const leg = engine ? 0 : root * smooth((y - 124) / 32);
      const behind = smooth((92 - x) / 36);
      const toe = leg * (step < 4 ? behind : smooth((x - 110) / 44));
      const dx = torso * (2.45 * sway - 4.85 * tip * lag)
        + 4.65 * cloak * wave + leg * support * (1 - 1.6 * toe);
      const dy = torso * (bob + 1.9 * side * sway - 3.35 * tip * lag)
        + 4.95 * cloak * Math.sin(t - 1.25 * cloak) + toe * weight * 2.55;
      const k = idx(x, y);
      // A lowered blade and a drawn bow can cross the knee line.
      // Preserve those tips instead of dragging them with a moving boot.
      const mask = key === 144 ? smooth((x - 114) / 63) * smooth((167 - y) / 26) : 0;
      const offset = foot
        ? smooth((y - 109) / 55) * mix(foot.a, foot.b, smooth((x - 74) / 40)) * (1 - mask)
        : 0;
      sample(pixels, x + offset - dx * smooth(Math.min(x, 191 - x) / 14), y + dy, out, k);
      if (out[k + 3] && leg) {
        const shade = 1 - 0.19 * leg * behind * (0.39 + 0.61 * weight);
        for (let c = 0; c < 3; c++) out[k + c] = Math.round(out[k + c] * shade);
      }
    }
  }
  return out;
}

// Four independent tracks: pelvis transfer, lift, elbow arc, free ends.
// Negative lift compresses. At release hands lead; hips and cloth arrive
// 1 and 2–3 frames later. Line up release exactly with the source grid.
const redSkill = [
  [-0.08, -0.12, -0.05, 0.08], [-0.14, -0.34, -0.08, 0.22], [-0.47, -0.74, -0.18, 0.32],
  [-0.78, -0.45, -0.46, 0.1], [-1, 0.49, -0.75, -0.38], [-0.29, 1.03, 0.95, -0.9],
  [0.77, -0.15, -0.48, -0.65], [1.24, -1.1, 0.31, 0.52], [1.08, -0.58, 0.72, 1.17],
  [0.54, -0.09, 0.54, 0.86], [0.11, 0.3, 0.18, 0.22], [-0.32, 0.64, -0.38, -0.48],
  [-0.47, 0.47, -0.71, -0.65], [-0.21, -0.12, -0.4, -0.29], [0.18, -0.29, 0.2, 0.32],
  [0.02, 0.02, 0, 0.12],
];
const regularSkill = [
  [-0.11, -0.17, -0.06, 0.13], [-0.42, -0.84, -0.2, 0.35], [-1, 0.26, -0.61, -0.22],
  [-0.47, 0.96, 0.98, -0.88], [0.74, -0.16, -0.46, -0.32], [1.14, -1.07, 0.28, 0.85],
  [0.85, -0.53, 0.75, 1.04], [0.3, 0.02, 0.54, 0.41], [-0.18, 0.42, 0.07, -0.23],
  [-0.36, 0.64, -0.61, -0.51], [0.14, -0.17, 0.18, 0.27], [0.02, 0.03, 0, 0.06],
];
const redAttack = [
  [0, 0, 0, 0], [-0.32, -0.76, -0.14, 0.3], [-0.95, 0.22, -0.56, -0.19],
  [-0.39, 0.89, 0.74, -0.82], [0.77, -0.27, -0.47, -0.27], [1.1, -0.94, 0.24, 0.81],
  [0.8, -0.54, 0.67, 1], [0.3, 0.19, 0.53, 0.38], [-0.27, 0.56, 0.04, -0.45],
  [-0.42, 0.25, -0.58, -0.59], [0.15, -0.22, 0.16, 0.16], [0.01, 0.04, 0, 0.07],
];
const regularAttack = [
  [0, 0, 0, 0], [-0.83, -0.69, -0.55, 0.27], [-0.41, 0.81, 0.86, -0.64],
  [0.79, -0.25, -0.47, -0.33], [1.14, -0.98, 0.18, 0.73], [0.69, -0.39, 0.65, 0.95],
  [0.03, 0.44, 0.39, 0.06], [-0.42, 0.58, -0.48, -0.62], [0.16, -0.23, 0.21, 0.24],
  [0.01, 0.03, 0, 0.08],
];

export function actionPhase(u, key, plate, k, sample, skill) {
  const red = u.rarity === 5;
  const tracks = skill ? (red ? redSkill : regularSkill) : (red ? redAttack : regularAttack);
  if (!k && !skill && !u.isFlying) return plate;
  const [drive, lift, reach, tail] = !k && !skill ? [-0.17, 0.12, 0.14, 0.24] : tracks[k];
  const release = skill ? (red ? 6 : 4) : (red ? 4 : 3);
  const d = k - release;
  const magic = u.archetype === 'magic';
  const bow = u.archetype === 'ranged' || u.id === 145;
  const recoil = u.attackRange > 2 && !magic && u.id !== 134;
  const mech = gear.has(u.id);
  const load = mech ? 0.51 : u.roleClass === 'tank' ? 0.86 : 1;
  const gain = (skill ? 1 : 0.76) * load;
  const socket = sockets[key] ?? [
    150, u.attackRange > 2 ? 88 : 124,
    u.frost ? 0x88eaff : u.zap ? 0x91bfff : magic ? 0xb6a0ff : u.faction === 'alliance' ? 0xffde91 : 0xff9254,
    100, 94, mech || bow ? 0.08 : magic ? 0.21 : 0.26,
  ];
  const [aimX, aimY, color, jointX, jointY, swing] = socket;
  // Overhead two-handed implements move as a rigid upper link. Do not
  // distribute rotation across the width of a shaft crossing the face.
  const overhead = d < 0 && (u.id === 134 || (!bow && !magic && !mech && !u.isFlying));
  const angle = overhead ? (skill ? 1.13 : 0.72) : (skill ? 0.61 : 0.44);
  const torque = (magic && u.id !== 134 ? -1 : 1) * reach * swing * angle;
  const ca = Math.cos(torque), sa = Math.sin(torque);
  const direction = recoil ? -0.88 : 1;
  const lean = drive * direction * gain;
  const bend = lean * (bow ? 0.046 : 0.072);
  const travel = lean * (magic ? 6.1 : 8.1);
  const float = skill && u.id === 244;
  const high = float ? Math.sin(sat((k - 2) / 11) * Math.PI) : 0;
  const dy = gain * lift * (float ? 3.2 : 5.4) + high * 6.2;
  const out = new Uint8Array(plate.length);
  const clock = (k - 0.5) * (skill ? 0.91 : 1.12);
  for (let y = 1; y < 188; y++) {
    const base = smooth((173 - y) / 49);
    const trunk = smooth((163 - y) / 75);
    const cap = smooth((y - 36) / 39) * smooth((168 - y) / 30);
    const sleeve = smooth((166 - y) / 47);
    const rise = 0.93 * tail + 0.47 * Math.sin(clock - (y - 58) / 61);
    for (let x = 1; x < 191; x++) {
      // Preserve the outer sampling guard. This keeps the full sweep in
      // the 192 square without changing body scale when a tip reaches out.
      const side = smooth(Math.min(x, 191 - x) / 24);
      const room = smooth(Math.min(y, 191 - y) / 25);
      const hem = cap * smooth((84 - x) / 58) * load;
      const ripple = Math.sin(clock - 0.019 * (y - 58) - 1.35 * hem);
      // Pin the feet. Chest rotates about the pelvis, trailing material
      // follows a travelling wave with a separate delayed end constraint.
      const dx = (travel * trunk + bend * (118 - y) * base)
        - hem * (6.8 * rise - 3.4 * ripple);
      const up = base * (dy + (x - 92) * bend * 0.46)
        + hem * (5.8 * rise + 4.2 * ripple);
      const px = x - dx * side, py = y + up * room;
      // Inverse joint rotation acts rigidly on the distal weapon. Blend
      // only across the shoulder socket and where the hand meets the body.
      const rx = px - jointX, ry = py - (overhead ? jointY - 20 : jointY);
      const arm = overhead
        ? smooth((124 - py) / 67)
        : smooth((rx + 12) / 55) * sleeve;
      const sx = px + side * arm * (rx * (ca - 1) + ry * sa);
      const sy = py + room * arm * (ry * (ca - 1) - rx * sa);
      sample(plate, sx, sy, out, idx(x, y));
    }
  }
  if (skill && d >= -1 && d <= 3 && key !== 901 && key !== 902) {
    const radial = magic && u.id !== 134;
    const pose = d < 0 ? 0 : d + 1;
    const upstroke = overhead || (d < 0 && magic);
    // V24 caster shoulders rotate independently. Follow the crystal or
    // the ice crest, not the brightest highlight on the character's face.
    const crystals = key === 1244
      ? [[136,30],[164,43],[161,42],[152,40],[147,40]]
      : key === 244 ? [[151,25],[155,30],[154,30],[151,144],[151,144]] : null;
    const [x, y] = crystals?.[d + 1] ?? [upstroke ? 124 : aimX, upstroke ? 53 : aimY];
    flare(out, x, y, color, pose, radial, !radial && (bow || recoil), red || u.rarity === 4);
  }
  return out;
}

// Attach the bloom to a visible emitter. Render the soft exterior behind
// existing paint and only brighten highlights near the source, so a sword,
// halo or arrow remains legible. A single tapered quadratic is continuous
// down to its last sample and contains no detached pixels.
function flare(frame, aimX, aimY, color, phase, magic, shot, hero) {
  const r = color >> 16, g = (color >> 8) & 255, b = color & 255;
  const intensity = [0.44, 1, 0.92, 0.64, 0.29][phase] * (hero ? 1 : 0.72);
  let ax = 0, ay = 0, lowest = Infinity;
  for (let y = 23; y < 167; y++) {
    for (let x = 105; x <= 178; x++) {
      const k = idx(x, y);
      if (frame[k + 3] < 147) continue;
      const diff = Math.abs(frame[k] - r) + Math.abs(frame[k + 1] - g) + Math.abs(frame[k + 2] - b);
      const penalty = (x - aimX) ** 2 + (y - aimY) ** 2 + diff * 2.7;
      if (penalty >= lowest) continue;
      ax = x; ay = y; lowest = penalty;
    }
  }
  if (!ax || lowest > 1850) return;
  const width = hero ? 4 : 3;
  const extent = [0.42, 1, 1.11, 0.83, 0.48][phase] * (hero ? 1 : 0.72);
  const reach = Math.min(181 - ax, extent * (shot ? 31 : 22));
  const rise = Math.min(ay - 24, extent * (shot ? 2 : magic ? 33 : 62));
  const cx = ax + reach, cy = ay - rise * (shot ? 0.5 : 0.31);
  const ex = shot ? cx : ax - extent * (magic ? 19 : 4 + phase * 3), ey = ay - rise;
  const loX = Math.max(8, Math.floor(Math.min(ax, ex) - 11));
  const hiX = Math.min(184, Math.ceil(cx + 10));
  const loY = Math.max(18, Math.floor(ey - 10));
  const hiY = Math.min(172, Math.ceil(ay + 10));
  const ridge = new Float32Array((hiX - loX + 1) * (hiY - loY + 1));
  const offset = (x, y) => (y - loY) * (hiX - loX + 1) + x - loX;
  // Max coverage instead of repeated alpha over: brightness is independent
  // of the sampling density and the speed at which the curve turns.
  for (let n = 0; n <= 128; n++) {
    const t = n / 128;
    const qx = mix(mix(ax, cx, t), mix(cx, ex, t), t);
    const qy = mix(mix(ay, cy, t), mix(cy, ey, t), t);
    const radius = 0.4 + width * (1 - t) ** 0.69;
    const x0 = Math.max(loX, Math.floor(qx - radius * 2));
    const y0 = Math.max(loY, Math.floor(qy - radius * 2));
    const x1 = Math.min(hiX, Math.ceil(qx + radius * 2));
    const y1 = Math.min(hiY, Math.ceil(qy + radius * 2));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = offset(x, y);
        const f = ((x - qx) ** 2 + (y - qy) ** 2) / (radius * radius);
        ridge[u] = Math.max(ridge[u], Math.exp(-1.32 * f) * (1 - t * 0.5));
      }
    }
  }
  for (let y = loY; y <= hiY; y++) {
    for (let x = loX; x <= hiX; x++) {
      const k = idx(x, y), density = ridge[offset(x, y)];
      const d = (x - ax) ** 2 + (y - ay) ** 2;
      const glow = Math.exp(-d / 34);
      const add = Math.min(1, density + 0.32 * glow) * intensity;
      if (add < 0.02) continue;
      const alpha = frame[k + 3] / 255;
      const fill = add * (1 - alpha);
      const hot = smooth((density - 0.5) * 2);
      for (let i = 0; i < 3; i++) {
        const ink = mix(i === 0 ? r : i === 1 ? g : b, 255, hot * 0.7);
        frame[k + i] = Math.min(255, Math.round(
          (frame[k + i] * alpha + ink * fill) / (alpha + fill) + 0.51 * ink * add * alpha,
        ));
      }
      frame[k + 3] = Math.round((alpha + fill) * 255);
    }
  }
}

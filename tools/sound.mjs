// Deterministic short game cues. Modal resonances, filtered transients and
// early reflections are rendered once here instead of synthesizing in combat.
import { writeFileSync, mkdirSync } from 'node:fs';
const dir = 'public/assets/sfx/frontlines';
mkdirSync(dir, { recursive: true });
const hz = 48000,
  TAU = 2 * Math.PI;
let seed = 391127;
function noise() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2147483648 - 1;
}
const clips = new Map();
let buf;
function sound(name, duration, compose, space = 0.1) {
  buf = new Float64Array(Math.round(hz * duration));
  compose();
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    // Closely spaced, irregular taps give the metal and stone a common room.
    const v =
      buf[i] +
      space *
        ((buf[i - 1061] || 0) * 0.89 -
          (buf[i - 1583] || 0) * 0.57 +
          (buf[i - 2417] || 0) * 0.54 +
          (buf[i - 3803] || 0) * 0.37 -
          (buf[i - 5963] || 0) * 0.21);
    const t = (buf.length - i) / hz;
    buf[i] = Math.tanh(v * 1.1) * Math.min(1, t / 0.058);
    peak = Math.max(peak, Math.abs(buf[i]));
  }
  if (!Number.isFinite(peak) || peak < 0.01) throw Error(name);
  const pcm = Int16Array.from(buf, (x) => Math.round((x * 19500) / peak));
  clips.set(name, pcm);
  writeFileSync(dir + '/' + name + '.wav', wave(pcm));
}
function wave(pcm) {
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(pcm.byteLength + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(hz, 24);
  header.writeUInt32LE(hz * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([header, Buffer.from(pcm.buffer)]);
}
function layer(at, attack, life, gain, fn) {
  const start = Math.round(hz * at);
  for (let i = start; i < buf.length && i - start < (attack + life * 8) * hz; i++) {
    const t = (i - start) / hz;
    const env = t < attack ? Math.sin((t / attack) * Math.PI * 0.5) ** 2 : Math.exp((attack - t) / life);
    buf[i] += gain * env * fn(t);
  }
}
function tone(t, f, gain, tail, attack = 0.0015, ratio = 1, drop = 0.026) {
  layer(t, attack, tail, gain, (s) => Math.sin(TAU * f * (s + drop * (ratio - 1) * (1 - Math.exp(-s / drop)))));
}
function grain(t, lo, hi, gain, tail, attack = 0.001) {
  const a = 1 - Math.exp((-TAU * lo) / hz),
    b = 1 - Math.exp((-TAU * hi) / hz);
  let low = 0,
    high = 0;
  layer(t, attack, tail, gain * Math.sqrt(hz / (hi - lo)), () => {
    const dry = noise();
    low += (dry - low) * a;
    high += (dry - high) * b;
    return high - low;
  });
}
function partials(t, f, g, tail, modes, attack = 0.001) {
  modes.forEach((r, i) => tone(t + i * 0.00043, f * r, g / (1 + i * 0.75), tail / (1 + i * 0.4), attack));
}
function gem(t, f, g = 1, d = 0.095) {
  partials(t, f, g * 0.49, d, [1, 2.01, 3.04, 4.69], 0.004);
  tone(t + 0.006, f * 1.006, g * 0.18, d * 1.22, 0.007);
  grain(t, 2200, 8700, 0.071 * g, 0.019);
}
function thump(t, f, g, d = 0.08) {
  tone(t, f, g, d, 0.0028, 2.5, 0.016);
  grain(t, 75, 480, 0.52 * g, d * 0.67);
  grain(t, 710, 3800, 0.26 * g, 0.009);
}
function glint(t, f, g) {
  partials(t, f, g, 0.14, [1, 1.49, 2.67, 3.93, 5.42]);
}
function air(t, g, d) {
  grain(t, 230, 1190, g, d * 0.26, d * 0.52);
  grain(t + d * 0.31, 1500, 6200, g * 0.33, d * 0.15, d * 0.29);
  tone(t, 182, g * 0.22, d * 0.23, d * 0.5, 3.2, d * 0.37);
}
function scatter(t, n, g, d) {
  for (let k = 0; k < n; k++) {
    const dt = t + (noise() + 1) * 0.5 * d;
    const f = 370 + Math.abs(noise()) * 1740;
    grain(dt, f, f * 3, g * (1 - (dt - t) / d) * 0.6, 0.018);
    tone(dt, f * 0.58, g * 0.2, 0.016);
  }
}
sound(
  'touch',
  0.19,
  () => {
    thump(0, 225, 0.64, 0.021);
    gem(0.009, 1244, 0.38, 0.036);
  },
  0.045,
);
sound('turn', 0.29, () => {
  air(0, 0.37, 0.126);
  thump(0.054, 260, 0.56, 0.03);
  gem(0.061, 784, 0.47, 0.061);
});
sound('card', 0.25, () => {
  grain(0, 850, 6200, 0.36, 0.023, 0.018);
  grain(0.02, 410, 2400, 0.48, 0.028, 0.028);
  thump(0.049, 183, 0.69, 0.033);
  gem(0.052, 988, 0.22, 0.055);
});
sound(
  'open',
  0.82,
  () => {
    air(0, 0.34, 0.21);
    thump(0.091, 99, 0.8, 0.14);
    gem(0.079, 493.88, 0.57, 0.18);
    gem(0.135, 739.99, 0.37, 0.21);
    gem(0.22, 987.77, 0.28, 0.23);
  },
  0.23,
);
sound(
  'reward',
  0.89,
  () => {
    [659, 988, 1318.5, 1661].forEach((f, i) => gem(0.078 * i, f, 0.56, 0.148));
    scatter(0.021, 12, 0.19, 0.34);
  },
  0.15,
);
sound(
  'deny',
  0.24,
  () => {
    thump(0, 157, 0.7, 0.034);
    thump(0.079, 121, 0.5, 0.047);
  },
  0.025,
);
sound('land', 0.37, () => {
  air(0, 0.4, 0.092);
  thump(0.056, 86, 0.94);
  grain(0.066, 110, 2200, 0.35, 0.036);
  scatter(0.07, 9, 0.22, 0.138);
});
sound(
  'step',
  0.14,
  () => {
    grain(0, 135, 970, 0.44, 0.022);
    thump(0.014, 82, 0.56, 0.026);
    grain(0.029, 1650, 4900, 0.12, 0.022);
  },
  0.035,
);
sound(
  'slash',
  0.43,
  () => {
    air(0, 0.52, 0.128);
    grain(0.054, 2250, 6010, 0.33, 0.022);
    thump(0.082, 116, 0.81, 0.052);
    glint(0.08, 1610, 0.21);
    glint(0.082, 990, 0.15);
    grain(0.086, 220, 3800, 0.38, 0.047);
  },
  0.14,
);
sound(
  'heavy',
  0.58,
  () => {
    air(0, 0.35, 0.17);
    thump(0.094, 69, 0.9, 0.11);
    grain(0.09, 177, 1830, 0.55, 0.09);
    glint(0.094, 448, 0.44);
    glint(0.1, 1230, 0.22);
    scatter(0.097, 10, 0.22, 0.11);
  },
  0.18,
);
sound('bow', 0.35, () => {
  partials(0, 238, 0.5, 0.044, [1, 2.05, 3.16, 5.4]);
  tone(0.004, 420, 0.36, 0.038, 0.002, 1.8, 0.033);
  grain(0, 850, 6300, 0.43, 0.018);
  air(0.026, 0.4, 0.135);
});
sound(
  'strike',
  0.22,
  () => {
    thump(0, 134, 0.66, 0.038);
    grain(0, 340, 3700, 0.56, 0.022);
    glint(0.005, 1360, 0.14);
  },
  0.046,
);
sound(
  'siege',
  0.94,
  () => {
    grain(0.001, 290, 5240, 0.8, 0.038);
    thump(0, 51, 0.98, 0.17);
    grain(0.024, 52, 495, 0.73, 0.18);
    thump(0.065, 64, 0.4, 0.18);
    grain(0.094, 590, 3200, 0.3, 0.15);
    scatter(0.15, 19, 0.24, 0.39);
  },
  0.27,
);
sound(
  'magic',
  0.64,
  () => {
    air(0, 0.46, 0.21);
    tone(0.02, 788, 0.26, 0.122, 0.035, 0.27, 0.093);
    gem(0.082, 1108, 0.36, 0.14);
    gem(0.134, 1661, 0.19, 0.16);
    thump(0.119, 104, 0.41, 0.094);
  },
  0.25,
);
sound(
  'frost',
  0.79,
  () => {
    grain(0.009, 900, 7500, 0.2, 0.162, 0.07);
    air(0, 0.41, 0.27);
    [1850, 2469, 2772, 3700].forEach((f, i) => gem(0.062 + i * 0.028, f, 0.28, 0.139));
    scatter(0.14, 22, 0.22, 0.31);
    thump(0.145, 113, 0.42);
  },
  0.22,
);
sound(
  'storm',
  0.58,
  () => {
    for (let i = 0; i < 7; i++) grain(0.015 * i, 450, 6400, 0.45, 0.012);
    tone(0, 171, 0.48, 0.058, 0.001, 8, 0.027);
    grain(0.05, 86, 1000, 0.46, 0.107);
    thump(0.067, 62, 0.81, 0.11);
  },
  0.22,
);
sound(
  'breach',
  1.28,
  () => {
    thump(0, 54, 1, 0.27);
    grain(0, 80, 800, 0.89, 0.34);
    scatter(0.026, 51, 0.39, 0.69);
    for (let i = 0; i < 9; i++) thump(0.036 + i * i * 0.008, 70 + 20 * i, 0.55 - i * 0.043, 0.085);
    glint(0.03, 330, 0.34);
  },
  0.24,
);
function brass(t, f, g, d) {
  for (let n = 1; n <= 8; n++) {
    const phase = noise();
    layer(t, 0.042 + n * 0.002, d, g / (1 + n * 0.49), (s) =>
      Math.sin(phase + TAU * n * f * (s + 0.00051 * Math.exp(-s / 0.018) + 0.00013 * Math.sin(30 * s))),
    );
  }
  grain(t, 350, 1960, 0.05, d, 0.052);
}
sound(
  'rally',
  1.11,
  () => {
    thump(0, 66, 0.94, 0.18);
    thump(0.139, 82, 0.66, 0.14);
    air(0.02, 0.27, 0.22);
    brass(0.017, 196, 0.5, 0.12);
    brass(0.17, 293.66, 0.51, 0.29);
    brass(0.19, 392, 0.29, 0.225);
    gem(0.179, 1174, 0.33, 0.16);
  },
  0.19,
);
sound(
  'flare',
  1.19,
  () => {
    air(0, 0.69, 0.38);
    tone(0.016, 1234, 0.27, 0.148, 0.115, 0.15, 0.16);
    thump(0.4, 66, 0.85, 0.25);
    scatter(0.413, 41, 0.43, 0.42);
    gem(0.44, 880, 0.42, 0.22);
    gem(0.52, 1320, 0.28, 0.19);
  },
  0.2,
);
for (const win of [true, false])
  sound(
    win ? 'victory' : 'loss',
    1.76,
    () => {
      thump(0, 70, 0.62, 0.25);
      (win ? [293.66, 369.99, 440, 587.33] : [293.66, 220, 196, 146.83]).forEach((f, i) => {
        brass(i * 0.15, f / 2, 0.63, i === 3 ? 0.46 : 0.16);
        gem(i * 0.15, f * (win ? 2 : 1), 0.36, 0.23);
      });
      brass(0.46, win ? 369.99 : 110, 0.39, 0.41);
    },
    0.22,
  );
// Short material responses layered under individual steps at the crossing.
sound(
  'splash',
  0.57,
  () => {
    grain(0, 155, 1530, 0.56, 0.083, 0.025);
    grain(0.012, 1550, 7800, 0.32, 0.098, 0.023);
    grain(0.073, 110, 415, 0.22, 0.102, 0.039);
    for (let i = 0; i < 18; i++) {
      const at = 0.023 + Math.abs(noise()) * 0.235;
      tone(at, 460 + Math.abs(noise()) * 1460, 0.098, 0.013, 0.003, 0.54, 0.012);
      grain(at, 2100, 6100, 0.081, 0.009, 0.002);
    }
  },
  0.035,
);
sound(
  'cinder',
  0.68,
  () => {
    grain(0, 80, 320, 0.44, 0.141, 0.01);
    grain(0.024, 1100, 6800, 0.24, 0.13, 0.058);
    for (let i = 0; i < 6; i++) {
      const dt = 0.015 + 0.27 * Math.abs(noise());
      grain(dt, 680, 3950, 0.34, 0.008);
      thump(dt, 91 + Math.abs(noise()) * 56, 0.23, 0.019);
    }
  },
  0.13,
);
sound(
  'icechip',
  0.46,
  () => {
    thump(0, 142, 0.68, 0.028);
    grain(0.006, 1000, 7000, 0.53, 0.012);
    for (let i = 0; i < 6; i++) glint(0.015 * i, 800 + Math.abs(noise()) * 2500, 0.175);
    scatter(0.05, 8, 0.21, 0.126);
  },
  0.13,
);
sound(
  'volley',
  0.89,
  () => {
    air(0, 0.74, 0.18);
    for (let i = 0; i < 3; i++) {
      const dt = 0.065 + 0.049 * i;
      partials(dt, 218 + i * 12, 0.21, 0.086, [1, 2.03, 4.26, 6.8]);
      grain(dt, 570, 6050, 0.51, 0.011);
      tone(dt, 120 + i * 7, 0.19, 0.095, 0.003, 3.6, 0.043);
      air(dt, 0.33, 0.148);
    }
    tone(0.132, 390, 0.155, 0.139, 0.087, 1.39, 0.13);
    thump(0.289, 75, 0.42, 0.13);
  },
  0.23,
);
// Footfalls use short, dry attacks. The surface and equipment have different decays.
sound(
  'armor',
  0.36,
  () => {
    thump(0.001, 92, 0.64, 0.047);
    grain(0.015, 390, 1460, 0.23, 0.034);
    for (const [at, f, g] of [
      [0.009, 796, 0.2],
      [0.032, 1241, 0.15],
      [0.067, 1531, 0.082],
    ]) {
      partials(at, f, g, 0.038, [1, 1.33, 2.17, 3.67]);
      grain(at, 2800, 8100, g * 0.54, 0.012);
    }
  },
  0.074,
);
sound(
  'hoof',
  0.32,
  () => {
    for (const [t, f, g] of [
      [0, 231, 0.74],
      [0.073, 178, 0.52],
    ]) {
      thump(t, 92, g * 0.64, 0.047);
      partials(t + 0.002, f, g, 0.024, [1, 1.69, 2.92, 4.44]);
      grain(t + 0.005, 340, 2860, g * 0.49, 0.021);
    }
  },
  0.065,
);
sound('gear', 0.4, () => {
  thump(0.002, 74, 0.62, 0.049);
  for (let i = 0; i < 4; i++) {
    const at = 0.011 + i * (0.026 + 0.003 * i),
      g = 0.27 - i * 0.047;
    partials(at, 367 + 19 * i, g, 0.031, [1, 1.46, 2.82, 4.25, 6.44]);
    grain(at, 760, 4400, g * 0.6, 0.012);
  }
  tone(0.015, 96, 0.21, 0.051, 0.047, 1.9, 0.061);
});
sound(
  'timber',
  0.34,
  () => {
    thump(0.001, 81, 0.51, 0.051);
    partials(0.003, 147, 0.63, 0.052, [1, 2.14, 3.96, 5.31]);
    partials(0.022, 212, 0.25, 0.04, [1, 1.3, 3.22]);
    grain(0.014, 140, 1660, 0.28, 0.052);
  },
  0.088,
);
sound(
  'wing',
  0.48,
  () => {
    grain(0, 38, 278, 0.52, 0.091, 0.084);
    air(0.016, 0.34, 0.22);
    for (let i = 0; i < 6; i++) grain(0.045 + 0.018 * i, 590 + 150 * i, 3110, 0.046, 0.038, 0.012);
  },
  0.04,
);
sound(
  'cloth',
  0.31,
  () => {
    grain(0, 164, 880, 0.41, 0.032, 0.008);
    grain(0.013, 1470, 4060, 0.14, 0.028, 0.022);
    grain(0.061, 420, 1670, 0.21, 0.023, 0.037);
    thump(0.004, 113, 0.32, 0.038);
  },
  0.048,
);
sound(
  'ward',
  0.71,
  () => {
    thump(0.001, 118, 0.58, 0.068);
    partials(0.003, 496, 0.43, 0.107, [1, 1.5, 2, 3.03, 4.06], 0.003);
    partials(0.031, 739, 0.16, 0.149, [1, 2.02, 3.19], 0.012);
    grain(0.003, 1200, 6240, 0.11, 0.039);
    tone(0.016, 987, 0.16, 0.082, 0.017, 0.78, 0.048);
  },
  0.2,
);
// Red-card accents are baked on a fresh seed so older cues stay byte-identical.
seed = 873327;
sound(
  'surge',
  1.08,
  () => {
    grain(0, 100, 625, 0.42, 0.24, 0.092);
    grain(0.04, 720, 7200, 0.21, 0.15, 0.18);
    for (let i = 0; i < 18; i++)
      tone(0.025 + i * 0.027, 400 + Math.abs(noise()) * 1290, 0.13, 0.028, 0.009, 0.51, 0.014);
    [293.66, 440, 659.25].forEach((f, i) => gem(0.13 + i * 0.082, f, 0.45, 0.177));
  },
  0.18,
);
sound(
  'legion',
  1.27,
  () => {
    [98, 146.83, 207.65, 392].forEach((f, i) => tone(0.012 + i * 0.025, f, 0.35 / (i + 1), 0.36, 0.08, 2.1, 0.135));
    grain(0.01, 110, 1180, 0.34, 0.29, 0.08);
    for (let i = 0; i < 3; i++) {
      thump(0.145 + 0.13 * i, 91 - i * 7, 0.51);
      scatter(0.163 + 0.13 * i, 8, 0.23, 0.084);
    }
    air(0.08, 0.37, 0.54);
  },
  0.18,
);
sound(
  'blizzard',
  1.58,
  () => {
    grain(0.006, 240, 3250, 0.135, 0.46, 0.32);
    for (let i = 0; i < 3; i++) {
      const t = i * 0.46;
      air(t, 0.25, 0.29);
      thump(t + 0.025, 98 - i * 9, 0.43);
      for (let k = 0; k < 8; k++) {
        const f = 941 + Math.abs(noise()) * 2250;
        glint(t + 0.014 + k * 0.024, f, 0.095);
        grain(t + 0.015 + k * 0.024, 1320, 7900, 0.21, 0.015);
      }
      gem(t + 0.028, [784, 659.25, 523.25][i], 0.43, 0.148);
    }
  },
  0.16,
);
sound(
  'hush',
  1.09,
  () => {
    air(0.002, 0.8, 0.25);
    [196, 294, 415.3, 587].forEach((f, i) => tone(0.02 + i * 0.012, f, 0.22, 0.16, 0.089, 2.49, 0.134));
    grain(0.06, 527, 3200, 0.39, 0.17, 0.12);
    thump(0.222, 76, 0.87, 0.17);
    tone(0.241, 73.42, 0.39, 0.122, 0.035, 2, 0.068);
    glint(0.235, 764, 0.23);
  },
  0.19,
);
sound(
  'harvest',
  1.48,
  () => {
    thump(0.002, 68, 1, 0.199);
    grain(0.012, 220, 2600, 0.49, 0.072);
    partials(0.032, 159, 0.53, 0.237, [1, 2.76, 5.28, 9.09, 13.51]);
    for (let i = 0; i < 10; i++) gem(0.06 + i * 0.034, 1194 - i * 61, 0.21, 0.117);
    air(0.209, 0.4, 0.54);
    tone(0.22, 98, 0.38, 0.33, 0.16, 1.5, 0.15);
  },
  0.211,
);
sound(
  'ascend',
  1.22,
  () => {
    air(0.004, 0.58, 0.21);
    air(0.101, 0.52, 0.301);
    for (let j = 0; j < 2; j++)
      layer(0.04 + j * 0.058, 0.059, 0.19, 0.31, (s) =>
        Math.sin(TAU * (126 * s + 186 * s * s) + 1.9 * Math.sin(TAU * (61 + j * 3) * s)),
      );
    thump(0.094, 86, 0.84, 0.126);
    grain(0.14, 300, 3800, 0.27, 0.168, 0.071);
    glint(0.227, 684, 0.28);
  },
  0.16,
);
if (process.argv[2]) {
  const list = [
    'touch',
    'card',
    'open',
    'land',
    'step',
    'cloth',
    'armor',
    'hoof',
    'gear',
    'timber',
    'wing',
    'ward',
    'bow',
    'slash',
    'heavy',
    'frost',
    'storm',
    'volley',
    'splash',
    'cinder',
    'icechip',
    'siege',
    'rally',
    'breach',
    'reward',
    'surge',
    'legion',
    'blizzard',
    'hush',
    'harvest',
    'ascend',
  ];
  const out = Buffer.concat(list.map((k) => Buffer.from(clips.get(k).buffer)));
  writeFileSync(process.argv[2], wave(new Int16Array(out.buffer, out.byteOffset, out.length / 2)));
}
console.log(clips.size, 'effects at', hz, 'Hz');

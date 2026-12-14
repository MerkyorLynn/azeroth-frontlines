// Fixed crown-to-heel registration measured on the painted cast keys.
// Root scale is independent of the staff and the height of the spell.
const size = 192;
const casts = {
  // scale, horizontal pivot, bottom, angle of the arm at the shoulder
  244: [[1.22, 96, 174], [1.22, 97, 174, 0.51], [1.24, 96, 174], [1.22, 96, 174]],
  1244: [[1.42, 99, 174], [1.31, 98, 174], [1.23, 96, 174, 0.87], [1.39, 98, 174]],
};
const attacks = [[0.96, 96, 173], [1, 96, 173], [1, 96, 173], [1, 96, 173],
                 [1, 96, 173], [1.04, 96, 173], [1.18, 92, 173], [0.94, 96, 173]];
export function mageKey(id, k, src, sample, skill) {
  const [scale, cx, boot, turn = 0] = (skill ? casts[id] : attacks)[k];
  const out = new Uint8Array(src.length);
  const overlay = new Uint8Array(4);
  const arcane = id === 1244;
  const c = Math.cos(turn), s = Math.sin(turn);
  for (let y = 16; y <= 174; y++) {
    const row = boot + (y - 174) / scale;
    for (let x = 6; x <= 185; x++) {
      let px = cx + (x - 96) / scale, py = row;
      // The socket is between the closed fingers. Pivot only the distal tip.
      if (arcane && k === 1 && skill && row < 73 && px > 111) {
        const t = Math.max(0, Math.min(1, (73 - row) / 8));
        px += (px - 124) * t * 0.53;
        py = 73 + (row - 73) * 1.57;
        if (px < 111 && py > 60) continue;
      } else if (arcane && k === 2 && skill) {
        // Separate the original spiral from the shoulder. Register the
        // rear arc behind the raised gem, then composite hand and staff
        // together as a rigid foreground plane.
        const pivotX = 108, pivotY = 76;
        const dx = px - pivotX, dy = row - pivotY;
        const sx = pivotX + c * dx + s * dy, sy = pivotY - s * dx + c * dy;
        const pos = (y * size + x) * 4;
        if (y <= 45 && px < 153) {
          const ax = 47 + (px - 47) * 0.60;
          const ay = 40 + (y - 20 - Math.max(0, px - 121) ** 2 * 0.012) * (1.18 + (ax - 45) * 0.009);
          if (ay < 54 || (ax < 61 && ay < 70)) sample(src, ax, ay, out, pos);
        }
        const left = px < pivotX && row >= (px < 64 ? 72 : 56);
        const torso = row >= pivotY + 6 || (px < 115 && row >= 79);
        const edge = px >= 136 && row >= 64;
        if (left || torso || edge) sample(src, px, row, out, pos);
        if (sx >= pivotX + 1 && sy < pivotY + 8 && !(sx > 136 && sy > 56)) {
          overlay.fill(0);
          sample(src, sx, sy, overlay, 0);
          const a = overlay[3] / 255, b = out[pos + 3] / 255 * (1 - a);
          if (a > 0) {
            for (let i = 0; i < 3; i++) out[pos + i] = Math.round((a * overlay[i] + b * out[pos + i]) / (a + b));
            out[pos + 3] = Math.round((a + b) * 255);
          }
        }
        continue;
      } else if (turn && !arcane) {
        const pivotX = 107, pivotY = 80;
        // The hand and staff revolve together around the shoulder, freeing
        // space above the crown without flattening the crystal.
        if (px >= pivotX && row <= pivotY + 12) {
          const dx = px - pivotX, dy = row - pivotY;
          px = pivotX + c * dx + s * dy;
          py = pivotY - s * dx + c * dy;
          if (px < pivotX - 1 && py < pivotY - 4) continue;
        }
      }
      // Project the upper arc into the reserved sky band. The crown,
      // both wrists, neck, hip and planted heel retain the body scale.
      if (skill && id === 244 && k === 2 && row < 59) {
        py = 27 + 32 * (y - 16) / (174 - (boot - 59) * scale - 16);
        if (px > 76 && px < 130) {
          px = px < 93 ? 76 + (px - 76) * 1.94 : 109 + (px - 93) * 21 / 37;
        }
      }
      if (!skill && k === 5 && row < 42)
        py = 15 + 27 * (y - 16) / (174 - (boot - 42) * scale - 16);
      // The grounded thrust is wide. Ease in the free cape hem on the
      // left and the outer wave crest on the right, outside the limbs.
      if (!skill && k === 6) {
        if (px > 92 && row < 54) py = 26 + 28 * (y - 16) / (174 - (boot - 54) * scale - 16);
        if (px < 37) px = 37 + (px - 37) * 1.77;
        if (px > 131) px = 131 + (px - 131) * 1.49;
      }
      sample(src, px, py, out, (y * size + x) * 4);
    }
  }
  return out;
}

// Measure the warm face band, never the staff tip or a bright blue effect.
// This art-specific check is only for the two authored Jaina palettes.
export function mageHeight(cell) {
  const rows = new Uint8Array(120);
  for (let y = 15; y < 100; y++) {
    for (let x = 65; x < 125; x++) {
      const i = (y * size + x) * 4;
      const r = cell[i], g = cell[i + 1], b = cell[i + 2];
      if (cell[i + 3] > 150 && r > 165 && g > 85 && r > g + 15 && g > b + 5) rows[y]++;
    }
  }
  const start = rows.findIndex((n, y) => n >= 3 && rows[y + 1] >= 3 && rows[y + 2] >= 3);
  if (start < 0) return 0;
  let sum = 0, count = 0;
  for (let i = start; i < start + 18; i++) {
    count += rows[i];
    sum += i * rows[i];
  }
  return Math.round(174 - sum / count);
}

import { isExpansion } from '../data/units';
import { bondArtVersion, bondPortrait, isBondHero } from './BondArt';
import type { PlayerStore } from '../state/PlayerStore';

export const myths = [136, 244, 144, 145, 151, 251];
export const WINTER_KEY = 'azeroth.frontlines.winter.v1';
export const winterTitles: Record<number, string> = {
  136: '永歌冬幕', 244: '达拉然暖冬', 144: '洛丹伦冬夜', 145: '冬幕夜穹', 151: '星穹冬宴', 251: '龙眠冬幕',
};
export const hasWinter = (id: number) => myths.includes(id);

type WinterState = { seen: boolean; equipped: number[] };
let winter: WinterState | undefined;
function winterState(): WinterState {
  if (winter) return winter;
  try {
    const raw = JSON.parse(localStorage.getItem(WINTER_KEY) ?? '{}');
    winter = { seen: raw?.seen === true, equipped: myths.filter(id =>
      Array.isArray(raw?.equipped) && raw.equipped.includes(id)) };
  } catch {
    winter = { seen: false, equipped: [] };
  }
  return winter;
}
function saveWinter(state: WinterState) {
  winter = state;
  try { localStorage.setItem(WINTER_KEY, JSON.stringify(state)); } catch { /* Session only. */ }
}
export function isWinterEquipped(id: number) {
  return hasWinter(id) && winterState().equipped.includes(id);
}
export function setWinterEquipped(id: number, on: boolean) {
  if (!hasWinter(id) || isWinterEquipped(id) === on) return;
  const { seen, equipped } = winterState();
  saveWinter({ seen, equipped: on ? [...equipped, id] : equipped.filter(n => n !== id) });
}
export const isWinterGiftSeen = () => winterState().seen;
export function markWinterGiftSeen() {
  if (!isWinterGiftSeen()) saveWinter({ ...winterState(), seen: true });
}
export function toggleWinterSet() {
  saveWinter({ seen: true, equipped: myths.every(isWinterEquipped) ? [] : [...myths] });
}
const winterArt = (id: number, small = false) => './assets/winter/' + id + (small ? '-card' : '') + '.webp?v=59';

const epithets: Record<number, string> = { 136: '银月游侠', 244: '魔法学徒', 144: '圣骑王子', 145: '上古猎魔' };
const legends: Record<number, string> = {
  136: '银月城游侠将军',
  244: '达拉然魔法学徒',
  144: '洛丹伦圣骑王子',
  145: '上古猎魔者',
};
export const hasOrigin = (id: number) => legends[id] !== undefined;
const revision = (id: number, origin = false, small = false) =>
  isExpansion(id) ? '?v=' + bondArtVersion(id) :
  id === 145 ? '?v=27' :
  id === 136 && !origin ? '?v=26' :
  small || id === 136 || id === 144 ? '?v=24' : '';
export function art(id: number, origin: boolean, small = false, ignoreWinter = false) {
  if (!ignoreWinter && isWinterEquipped(id)) return winterArt(id, small);
  if (isBondHero(id)) return small ? bondPortrait(id) : './assets/ui/portraits/' + id + '.webp?v=' + bondArtVersion(id);
  origin = origin && hasOrigin(id);
  if (small) return (origin ? './assets/epochs/' : './assets/ui/retina/') + id + '-card.webp' + revision(id, origin, true);
  return (origin ? './assets/epochs/' : './assets/ui/portraits/') + id + '.webp' + revision(id, origin);
}
export const skinLabel = (id: number, origin: boolean) => (origin && hasOrigin(id) ? legends[id] : '现世');
export function skinButton(id: number, origin: boolean) {
  if (!hasOrigin(id)) return '';
  if (isWinterEquipped(id))
    return '<button class="epoch-switch" type="button" data-action="epoch" data-value="' + id +
      '">❄ 冬幕 ⇄ ' + (origin ? '起源' : '现世') + '</button>';
  return (
    '<button class="epoch-switch" type="button" data-action="epoch" data-value="' +
    id +
    '" aria-pressed="' +
    origin +
    '" aria-label="切换' +
    legends[id] +
    '皮肤">✦ ' +
    (origin ? epithets[id] + ' ⇄ 现世' : '起源 · ' + epithets[id]) +
    '</button>'
  );
}
// Top-down source UVs, independent of the viewport crop. (0, 0) disables that eye.
// [7] retains the inverse size convention (1 = radii 24 × 11 at 1024 wide).
// [8] and [9].leftWidth narrow the right and left eyes respectively (default 1).
// Other overrides use source pixels at 1024 wide for height, degrees for
// single-eye roll and local half-widths for skin sampling offsets.
export type Rig = [
  lx: number, ly: number, rx: number, ry: number, magicX: number, magicY: number, tint: number,
  eyeScale?: number, rightWidth?: number,
  details?: { leftWidth?: number; height?: number; roll?: number; skinX?: [number, number] },
];
// Place the shimmer on the plate's light source, leaving facial features unwarped.
const glow = (x: number, y: number, color: number): Rig => [0, 0, 0, 0, x, y, color];
export const rig: Record<number, Rig> = {
  // Stormwind, sentinels, Silver Hand, Sons of Lothar
  245: glow(.71, .70, 0xffa554),
  240: glow(.63, .56, 0xffd780),
  226: glow(.81, .16, 0x8ab8f0),
  238: glow(.85, .21, 0x72e9b0),
  242: glow(.87, .23, 0x9cdaff),
  227: glow(.58, .55, 0xaba5ff),
  236: glow(.60, .74, 0x54dfbf),
  243: glow(.62, .39, 0xffcf75),
  237: glow(.34, .30, 0xffbd53),
  229: glow(.52, .39, 0xffe29c),
  235: glow(.77, .46, 0x957aff),
  234: glow(.14, .21, 0x9b9dff),
  233: glow(.80, .53, 0xf5c46c),
  // Blood oath, Silvermoon, Bloodhoof, fel blood
  134: glow(.80, .46, 0x6acfff),
  135: glow(.86, .60, 0xff7a3c),
  143: glow(.81, .24, 0xffb470),
  125: glow(.83, .36, 0x91d9ff),
  133: glow(.74, .68, 0xff683f),
  142: glow(.46, .59, 0xffce63),
  139: glow(.74, .46, 0xff9358),
  127: glow(.86, .36, 0x58e4cd),
  140: glow(.79, .36, 0xffb05a),
  126: glow(.22, .17, 0xc689ff),
  138: glow(.85, .51, 0x78fb47),
  148: glow(.64, .41, 0xa5fb57),
  128: glow(.82, .62, 0xf39073),
  // Sunfire and dragonfire plates, calibrated in 1024 × 1536 source space.
  151: [470/1024, 214/1536, 548/1024, 214/1536, .823, .213, 0xffc251, 1.16],
  152: [565/1024, 173/1536, 631/1024, 185/1536, .128, .367, 0xff743b, 1.4, .8, { skinX: [1.1, 0] }],
  153: [515/1024, 212/1536, 597/1024, 220/1536, .451, .488, 0xff72bc, 1.02, .78],
  251: [478/1024, 249/1536, 576/1024, 233/1536, .171, .298, 0x72ffac, .97],
  252: [502/1024, 204/1536, 570/1024, 198/1536, .469, .324, 0xb393ff, 1.4, 1, { height: 6 }],
  253: [487/1024, 227/1536, 537/1024, 232/1536, .785, .159, 0xff824b, 1.65],
  2151: [453/1024, 305/1536, 526/1024, 304/1536, .916, .083, 0xff952a, 1.36],
  2251: [458/1024, 382/1536, 529/1024, 373/1536, .155, .112, 0xffc866, 1.26],
  136: [556/1024, 202/1536, 625/1024, 229/1536, .793, .22, 0xb769fa, 1.08, .55, { height: 11, skinX: [.22, .56] }],
  244: [396/1024, 274/1536, 493/1024, 245/1536, .956, .169, 0x74dcff, .97],
  144: [0.513, 0.199, 0.597, 0.211, 0.656, 0.724, 0x63deff],
  145: [0, 0, 0, 0, 0.492, 0.226, 0x8cf959],
  1136: [554/1024, 198/1536, 624/1024, 226/1536, .881, .326, 0x9de987, 1.08, .55, { height: 11, skinX: [0, .56] }],
  1244: [396/1024, 273/1536, 493/1024, 244/1536, .925, .208, 0xd288ff, .97],
  1144: [539/1024, 231/1536, 0, 0, .581, .86, 0xffd783, 1.36, 1, { height: 7, roll: -5 }],
  2136: [493/1024, 194/1280, 530/1024, 207/1280, .907, .167, 0xd565ff, 1.8, .42, { height: 6.5, skinX: [.76, -1.4] }],
  2244: [0, 0, 0, 0, 0.867, 0.174, 0x76dfff],
  2144: [0, 0, 0, 0, 0.713, 0.327, 0x6ebeff],
  2145: [0, 0, 0, 0, 0.536, 0.263, 0x98ff23],
  1145: [0, 0, 0, 0, 0.49, 0.228, 0x7eff29],
  // Winter Veil, 1024 × 1536. Illidan's blindfold only catches the fel light.
  3136: [494/1024, 285/1536, 588/1024, 264/1536, .135, .195, 0xf5b878, .9, .94, { height: 14, skinX: [1.18, -1.18] }],
  3244: [581/1024, 254/1536, 662/1024, 283/1536, .58, .50, 0x9ce3ff, .94, .70, { height: 12 }],
  3144: [608/1024, 257/1536, 685/1024, 271/1536, .48, .80, 0x70d8ff, 1.12, .78, { height: 8.5 }],
  3145: glow(.84, .24, 0x7eff63),
  3151: [397/1024, 334/1536, 499/1024, 344/1536, .574, .855, 0xffcf66, .96, .88, { height: 8, skinX: [-.7, .5] }],
  3251: [578/1024, 311/1536, 664/1024, 299/1536, .164, .174, 0xffd272, .84, 1, { leftWidth: .7, height: 12, skinX: [-.13, -.16] }],
};
export function epochStyle(s: PlayerStore) {
  for (const id of myths) {
    const on = s.data.origins.includes(id);
    document.documentElement.style.setProperty(
      '--skin-' + id,
      'url("' + new URL(art(id, on, true), document.baseURI).href + '")',
    );
  }
}

export type Form = 'present' | 'origin' | 'ultimate' | 'winter';
export const rigFor = (id: number, form: Form) =>
  rig[id + (form === 'winter' ? 3000 : form === 'ultimate' ? 2000 : form === 'origin' ? 1000 : 0)];
export const painting = (id: number, form: Form) =>
  form === 'winter' ? winterArt(id) :
  form === 'ultimate' ? './assets/ui/ultimates/' + id + '.webp' + revision(id) : art(id, form === 'origin', false, true);

export interface ArtStage {
  load(id: number, form: Form, image?: HTMLImageElement): void;
  dispose(): void;
}
let active: HTMLElement | undefined;
let stage: ArtStage | undefined;
let generation = 0;

export function stopArt() {
  generation++;
  stage?.dispose();
  stage = active = undefined;
}

// The renderer and its shaders are absent from both the hall and battle boot path.
export async function mountArt(
  host: HTMLElement,
  id: number,
  form: Form,
  fallback?: () => void,
  image?: HTMLImageElement,
) {
  if (host === active && stage) {
    stage.load(id, form, image);
    return;
  }
  stopArt();
  const ticket = generation;
  try {
    const { createStage } = await import('./ArtRenderer');
    if (ticket !== generation || !host.isConnected) return;
    active = host;
    stage = createStage(host, () => {
      if (ticket !== generation) return;
      stopArt();
      fallback?.();
    });
    stage.load(id, form, image);
  } catch {
    if (ticket === generation) {
      stopArt();
      fallback?.();
    }
  }
}

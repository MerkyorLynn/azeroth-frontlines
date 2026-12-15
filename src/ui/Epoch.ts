import { isExpansion } from '../data/units';
import { bondArtVersion, bondPortrait, isBondHero } from './BondArt';
import type { PlayerStore } from '../state/PlayerStore';

export const myths = [136, 244, 144, 145, 151, 251];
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
export function art(id: number, origin: boolean, small = false) {
  if (isBondHero(id)) return small ? bondPortrait(id) : './assets/ui/portraits/' + id + '.webp?v=' + bondArtVersion(id);
  origin = origin && hasOrigin(id);
  if (small) return (origin ? './assets/epochs/' : './assets/ui/retina/') + id + '-card.webp' + revision(id, origin, true);
  return (origin ? './assets/epochs/' : './assets/ui/portraits/') + id + '.webp' + revision(id, origin);
}
export const skinLabel = (id: number, origin: boolean) => (origin && hasOrigin(id) ? legends[id] : '现世');
export function skinButton(id: number, origin: boolean) {
  if (!hasOrigin(id)) return '';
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
// Normalized in the original painting, independent of the viewport crop.
// Eyes, primary light source, tint, optional eyelid scale. A zero eye disables the eyelid, not the light.
// Place the shimmer on the plate's light source, leaving facial features unwarped.
const glow = (x: number, y: number, color: number) => [0, 0, 0, 0, x, y, color];
export const rig: Record<number, number[]> = {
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
  151: [.458, .139, .536, .14, .823, .213, 0xffc251, 1.16],
  152: [.552, .1113, .615, .1198, .128, .367, 0xff743b, 1.48],
  153: [.502, .138, .583, .1426, .451, .488, 0xff72bc, 1.06],
  251: [.4668, .1628, .5625, .1517, .171, .298, 0x72ffac, .98],
  252: [.488, .132, .557, .128, .469, .324, 0xb393ff, 1.35],
  253: [.468, .149, .522, .149, .785, .159, 0xff824b, 1.11],
  2151: [.4424, .198, .514, .198, .916, .083, 0xff952a, 1.53],
  2251: [.4492, .2487, .5176, .2422, .155, .112, 0xffc866, 1.31],
  136: [0.5175, 0.12167, 0.58, 0.12417, 0.793, 0.22, 0xb769fa],
  244: [0.382, 0.181, 0.482, 0.159, 0.956, 0.169, 0x74dcff],
  144: [0.513, 0.199, 0.597, 0.211, 0.656, 0.724, 0x63deff],
  145: [0, 0, 0, 0, 0.492, 0.226, 0x8cf959],
  1136: [0.50625, 0.1175, 0.56625, 0.12083, 0.881, 0.326, 0x9de987],
  1244: [0.382, 0.181, 0.482, 0.159, 0.925, 0.208, 0xd288ff],
  1144: [0.526, 0.151, 0, 0, 0.581, 0.86, 0xffd783],
  2136: [0.52187, 0.125, 0.56458, 0.12333, 0.907, 0.167, 0xd565ff],
  2244: [0, 0, 0, 0, 0.867, 0.174, 0x76dfff],
  2144: [0, 0, 0, 0, 0.713, 0.327, 0x6ebeff],
  2145: [0, 0, 0, 0, 0.536, 0.263, 0x98ff23],
  1145: [0, 0, 0, 0, 0.49, 0.228, 0x7eff29],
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

export type Form = 'present' | 'origin' | 'ultimate';
export const painting = (id: number, form: Form) =>
  form === 'ultimate' ? './assets/ui/ultimates/' + id + '.webp' + revision(id) : art(id, form === 'origin');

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

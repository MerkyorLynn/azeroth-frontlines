import type { PlayerStore } from '../state/PlayerStore';

export const myths = [136, 244, 144, 145];
const epithets: Record<number, string> = { 136: '银月游侠', 244: '魔法学徒', 144: '圣骑王子', 145: '上古猎魔' };
const legends: Record<number, string> = {
  136: '银月城游侠将军',
  244: '达拉然魔法学徒',
  144: '洛丹伦圣骑王子',
  145: '上古猎魔者',
};
const revision = (id: number, origin = false, small = false) =>
  id === 145 ? '?v=27' :
  id === 136 && !origin ? '?v=26' :
  small || id === 136 || id === 144 ? '?v=24' : '';
export function art(id: number, origin: boolean, small = false) {
  if (small) return (origin ? './assets/epochs/' : './assets/ui/retina/') + id + '-card.webp' + revision(id, origin, true);
  return (origin ? './assets/epochs/' : './assets/ui/portraits/') + id + '.webp' + revision(id, origin);
}
export const skinLabel = (id: number, origin: boolean) => (origin ? legends[id] : '现世');
export function skinButton(id: number, origin: boolean) {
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
// Eyes, primary light source, tint. A zero eye disables the eyelid, not the light.
export const rig: Record<number, number[]> = {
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

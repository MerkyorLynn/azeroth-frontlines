import '../styles/gallery.css';
import { metrics } from '../platform/analytics';
import { UNITS } from '../data/units';
import { SKILLS } from '../data/skills';
import type { PlayerStore } from '../state/PlayerStore';
import { art, mountArt, myths, painting, skinLabel, stopArt, type Form } from './Epoch';
import { button } from './common';

type Motion = 'live2d' | 'static';
export interface GallerySelection {
  id: number;
  form: Form;
  motion: Motion;
}
export type GalleryView = ReturnType<typeof open>;
const forms = { present: '现世纪元', origin: '起源纪元', ultimate: '奥义爆发' };
const titles = ['女妖之王', '海潮统帅', '巫妖王', '恶魔猎手'];
const names = ['希尔瓦娜斯', '吉安娜', '阿尔萨斯', '伊利丹'];
const hues = ['#ae619c', '#60bbf0', '#5ba6f7', '#94d560'];

export function open(host: HTMLElement, id: number, store: PlayerStore, resume?: GallerySelection) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const selection: GallerySelection = {
    id,
    form: resume?.form ?? (store.data.origins.includes(id) ? 'origin' : 'present'),
    motion: resume?.motion ?? (reduced.matches ? 'static' : 'live2d'),
  };
  const arrow = (back: boolean) =>
    button('art-page', back ? '‹' : '›', 'art-turn', '', 'aria-label="' + (back ? '上一位' : '下一位') + '统帅"');
  const portraits = myths
    .map((hero, i) =>
      button(
        'art-hero',
        '<i></i>',
        'art-medallion',
        hero,
        'aria-label="' +
          titles[i] +
          '·' +
          names[i] +
          '" style="--avatar:url(\'' +
          new URL(art(hero, false, true), document.baseURI).href +
          '\')"',
      ),
    )
    .join('');
  const segment = (action: string, labels: Record<string, string>) =>
    Object.entries(labels)
      .map(([key, name]) => button(action, name, '', key))
      .join('');
  host.setAttribute('aria-label', '四神原画殿堂');
  host.innerHTML = `<figure class="masterwork">
    <header class="art-tools">
      <div class="art-mark"><i>✦</i> 四神原画</div>
      <div class="art-motion" role="group" aria-label="渲染模式">${segment('art-motion', { static: '静态', live2d: 'Live2D' })}</div>
      ${button('art-immerse', '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5"/></svg>纯享', 'art-pure', '', 'aria-label="纯享沉浸赏画"')}
      ${button('close', '×', 'close round', '', 'aria-label="关闭原画殿堂"')}
    </header>
    <button class="art-window" type="button" data-action="art-immerse" aria-label="轻点原画，隐藏控件"></button>
    <figcaption>
      <div class="art-caption" aria-live="polite"><small></small><strong></strong><span></span></div>
      <div class="art-heroes" role="group" aria-label="选择统帅">${arrow(true)}${portraits}${arrow(false)}</div>
      <div class="art-forms" role="group" aria-label="选择形态">${segment('art-form', forms)}</div>
      <div class="art-options">
        ${button('epoch', '', 'art-equip')}
        <small>战斗释放奥义时自动破框演出</small>
        ${button('showcase', '▷ 实战演武', 'play-hero')}
      </div>
    </figcaption>
  </figure>`;
  const find = <T extends HTMLElement = HTMLElement>(sel: string) => host.querySelector<T>(sel)!;
  const fig = find('.masterwork'),
    pane = find<HTMLButtonElement>('.art-window');
  const equip = find<HTMLButtonElement>('.art-equip');
  const pure = find<HTMLButtonElement>('.art-pure');
  let request: AbortController | undefined;
  let source = '';
  let fading: Animation | undefined;
  function clearFade() {
    fading?.cancel();
    fading = undefined;
    pane.querySelector('.art-afterimage')?.remove();
  }
  function dissolve(previous: HTMLImageElement) {
    if (reduced.matches || !previous.complete) return;
    clearFade();
    const layer = document.createElement('i');
    layer.className = 'art-afterimage';
    layer.setAttribute('aria-hidden', 'true');
    layer.append(previous);
    pane.append(layer);
    fading = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 175, easing: 'ease-out' });
    fading.onfinish = () => layer.remove();
  }
  const pressed = (action: string, key: string | number) => {
    for (const b of host.querySelectorAll('button[data-action="' + action + '"]'))
      b.setAttribute('aria-pressed', String(b.getAttribute('data-value') === String(key)));
  };
  function refreshEquip() {
    const { id, form } = selection;
    const worn = store.data.origins.includes(id) === (form === 'origin');
    equip.hidden = form === 'ultimate';
    find('.art-options small').hidden = !equip.hidden;
    equip.dataset.value = String(id);
    equip.dataset.era = form;
    equip.disabled = worn || equip.hidden;
    equip.textContent = worn ? '✓ 当前出战立绘' : '设为出战立绘';
  }
  function update() {
    const { id, form } = selection,
      i = myths.indexOf(id);
    fig.dataset.portrait = fig.dataset.epochStage = String(id);
    fig.dataset.form = form;
    fig.style.setProperty('--hue', hues[i]);
    find('.art-caption small').textContent = '0' + (i + 1) + '　/　04';
    find('.art-caption strong').textContent = names[i];
    find('.art-caption span').textContent =
      form === 'ultimate' ? SKILLS[id].name : form === 'origin' ? skinLabel(id, true) : titles[i];
    find('.play-hero').dataset.value = String(id);
    find('.art-turn:first-child').dataset.value = String(myths[(i + 3) % 4]);
    find('.art-turn:last-child').dataset.value = String(myths[(i + 1) % 4]);
    pressed('art-hero', id);
    pressed('art-form', form);
    refreshEquip();
  }
  function motion(mode: Motion) {
    selection.motion = mode;
    fig.dataset.motion = mode;
    pressed('art-motion', mode);
    if (mode === 'static') stopArt();
    else if (pane.querySelector('img') && !fig.hasAttribute('aria-busy'))
      void mountArt(fig, selection.id, selection.form, () => motion('static'), pane.querySelector('img')!);
  }
  // One request per selection. The previous plate stays up until its replacement is decoded.
  async function show() {
    request?.abort();
    clearFade();
    request = new AbortController();
    const { signal } = request;
    const { id, form } = selection;
    const url = painting(id, form);
    fig.setAttribute('aria-busy', 'true');
    let objectUrl = '';
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) throw Error('portrait');
      const blob = await res.blob();
      if (signal.aborted) return;
      const image = new Image();
      image.alt = UNITS[id].name + ' · ' + forms[form];
      image.dataset.source = url;
      image.src = objectUrl = URL.createObjectURL(blob);
      await image.decode();
      if (signal.aborted) return;
      const old = pane.querySelector('img');
      if (old) {
        old.replaceWith(image);
        if (selection.motion === 'live2d') dissolve(old);
      } else pane.prepend(image);
      if (source) URL.revokeObjectURL(source);
      source = objectUrl;
      objectUrl = '';
      fig.removeAttribute('aria-busy');
      pane.removeAttribute('data-error');
      motion(selection.motion);
    } catch {
      if (!signal.aborted) {
        stopArt();
        pane.querySelector('img')?.remove();
        fig.removeAttribute('aria-busy');
        pane.dataset.error = '未能载入原画，轻点重试';
      }
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }
  function immersive() {
    return fig.classList.contains('immersive');
  }
  function select(action: string, value: string) {
    if (action === 'art-immerse') {
      if (pane.dataset.error && !immersive()) {
        void show();
        return;
      }
      clearFade();
      const hidden = fig.classList.toggle('immersive');
      find('.art-tools').inert = find('figcaption').inert = hidden;
      pure.setAttribute('aria-pressed', String(hidden));
      pane.setAttribute('aria-label', hidden ? '轻点恢复控件，按 Escape 退出纯享' : '轻点原画，隐藏控件');
      (hidden ? pane : pure).focus({ preventScroll: true });
      return;
    }
    if (action === 'art-motion') {
      clearFade();
      if (value !== selection.motion && (value === 'static' || value === 'live2d')) motion(value);
      return;
    }
    if (action === 'art-form' && Object.hasOwn(forms, value)) {
      if (value === selection.form) return;
      selection.form = value as Form;
    } else if (myths.includes(+value) && +value !== selection.id) selection.id = +value;
    else return;
    update();
    void show();
  }
  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && immersive()) {
      select('art-immerse', '');
      return true;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return false;
    e.preventDefault();
    if (!e.repeat) {
      const turn = find(e.key === 'ArrowRight' ? '.art-turn:last-child' : '.art-turn:first-child');
      // Programmatic clicks are excluded by the trusted-input listener.
      if (e.isTrusted) metrics.artPage(Number(turn.dataset.value));
      select('art-page', turn.dataset.value!);
    }
    return true;
  }
  function dispose() {
    clearFade();
    request?.abort();
    if (source) URL.revokeObjectURL(source);
  }
  update();
  motion(selection.motion);
  void show();
  find('.close').focus({ preventScroll: true });
  return { select, selection, keydown, refreshEquip, dispose };
}

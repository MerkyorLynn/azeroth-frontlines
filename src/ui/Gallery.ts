import '../styles/gallery.css';
import { metrics } from '../platform/analytics';
import { BONDS, type HeroBond } from '../data/bonds';
import { UNITS } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';
import { art, hasOrigin, isWinterEquipped, mountArt, myths, painting, rigFor, stopArt, winterTitles, type Form } from './Epoch';
import { winterPill } from './WinterVeil';
import { shortBondName } from './BondMedals';
import { button } from './common';

type Motion = 'live2d' | 'static';
type Collection = 'myths' | HeroBond['faction'];
interface Seat {
  id: number;
  group: Collection;
  bond?: HeroBond;
}
export interface GallerySelection extends Seat {
  form: Form;
  motion: Motion;
}
interface GalleryOptions {
  resume?: GallerySelection;
  form?: Form;
  fromResult?: boolean;
  bondName?: string;
}
export type GalleryView = ReturnType<typeof open>;
const forms = { present: '现世纪元', origin: '起源纪元', ultimate: '奥义爆发', winter: '❄ 冬幕典藏' };
const originTitles = ['银月城游侠将军', '达拉然魔法学徒', '洛丹伦圣骑王子', '上古猎魔者'];
const titles = ['黑暗女王', '海潮统帅', '巫妖王', '恶魔猎手', '日怒王子', '赤龙女皇'];
const names = ['希尔瓦娜斯', '吉安娜', '阿尔萨斯', '伊利丹', '凯尔', '阿莱克丝'];
const labels = { myths: '六神统帅', alliance: '联盟羁绊', horde: '部落羁绊' };
// A commander has a separate seat in each collection, sharing the same portrait.
const bondMembers = (b: HeroBond) => [...b.ids, ...b.bonus];
const bonds = BONDS.slice().sort((a, b) => a.stage - b.stage);
const series = (side: HeroBond['faction']) => bonds.filter(b => b.faction === side);
const seats = (group: HeroBond['faction']) =>
  series(group).flatMap(bond => bondMembers(bond).map(id => ({ id, group, bond })));
const members: Record<Collection, Seat[]> = {
  myths: myths.map(id => ({ id, group: 'myths' })),
  alliance: seats('alliance'),
  horde: seats('horde'),
};
const catalogue = Object.values(members).flat();

function medallion(id: number, group: Collection) {
  const i = group === 'myths' ? myths.indexOf(id) : -1;
  const name = i < 0 ? UNITS[id].name : titles[i] + '·' + names[i];
  const thumb = new URL(art(id, false, true), document.baseURI).href;
  return button(
    'art-hero', '<i></i>' + (i < 0 ? '<span>' + shortBondName(id) + '</span>' : ''), 'art-medallion', id,
    `aria-label="${name}" style="--avatar:url('${thumb}')"`,
  );
}

export function open(host: HTMLElement, id: number, store: PlayerStore, options: GalleryOptions = {}) {
  const { resume, fromResult, bondName } = options;
  const initial = resume?.id === id ? resume :
    catalogue.find(seat => seat.id === id && (!bondName || seat.bond?.name === bondName));
  if (!initial) throw Error('Unknown gallery selection');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const recalled: Record<Collection, Seat> = {
    myths: members.myths[0], alliance: members.alliance[0], horde: members.horde[0],
  };
  function formFor({ id, group }: Seat, preferred?: Form): Form {
    if (group !== 'myths') return 'present';
    if (preferred === 'ultimate' || preferred === 'winter') return preferred;
    if (!preferred && isWinterEquipped(id)) return 'winter';
    return hasOrigin(id) && (preferred ? preferred === 'origin' : store.data.origins.includes(id)) ? 'origin' : 'present';
  }
  const selection: GallerySelection = {
    ...initial,
    form: formFor(initial, resume?.form ?? options.form),
    motion: resume?.motion ?? (reduced.matches ? 'static' : 'live2d'),
  };
  let mythForm: Form | undefined;
  const arrow = (back: boolean) =>
    button('art-page', back ? '‹' : '›', 'art-turn', '', 'aria-label="' + (back ? '上一位' : '下一位') + '英雄"');
  const groups = (Object.keys(labels) as Collection[]).map(k =>
    button('art-group', labels[k] + '<em>' + members[k].length + '</em>', '', k),
  ).join('');
  const segment = (action: string, labels: Record<string, string>) =>
    Object.entries(labels)
      .map(([key, name]) => button(action, name, '', key))
      .join('');
  host.setAttribute('aria-label', '传奇原画殿堂');
  host.innerHTML = `<figure class="masterwork">
    <header class="art-tools">
      <div class="art-mark">${fromResult ? '✦ 传奇原画' : winterPill()}</div>
      <div class="art-motion" role="group" aria-label="渲染模式">${segment('art-motion', { static: '静态', live2d: 'Live2D' })}</div>
      ${button('art-immerse', '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5"/></svg>纯享', 'art-pure', '', 'aria-label="纯享沉浸赏画"')}
      ${button('close', '×', 'close round', '', 'aria-label="关闭原画殿堂"')}
    </header>
    <button class="art-window" type="button" data-action="art-immerse" aria-label="轻点原画，隐藏控件"></button>
    <figcaption>
      <div class="art-groups" role="group" aria-label="典藏分组">${groups}</div>
      <div class="art-bonds" role="group" aria-label="选择羁绊" hidden></div>
      <div class="art-caption" aria-live="polite"><small></small><strong></strong><span></span></div>
      <div class="art-heroes" role="group" aria-label="选择英雄"></div>
      <div class="art-forms" role="group" aria-label="选择形态">${segment('art-form', forms)}</div>
      <div class="art-gain" hidden></div>
      <div class="art-options">
        ${button('epoch', '', 'art-equip')}
        <small>战斗释放奥义时自动破框演出</small>
        ${fromResult ? button('close', '‹ 返回战报', 'play-hero') : button('showcase', '▷ 实战演武', 'play-hero')}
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
    const winter = isWinterEquipped(id);
    const worn = winter ? form === 'winter' : form !== 'winter' && store.data.origins.includes(id) === (form === 'origin');
    equip.hidden = !!fromResult || !!selection.bond || form === 'ultimate' ||
      (form === 'present' && !hasOrigin(id) && !winter);
    if (!selection.bond) {
      const thumb = find('.art-medallion[data-value="' + id + '"]');
      thumb.style.setProperty('--avatar', 'url("' + new URL(art(id, false, true), document.baseURI).href + '")');
    }
    const caption = find('.art-options small');
    caption.hidden = !!fromResult || !!selection.bond || !equip.hidden;
    caption.textContent = form === 'ultimate' ? '战斗释放奥义时自动破框演出' : '切换至奥义，欣赏施法瞬间';
    equip.dataset.value = String(id);
    equip.dataset.era = form;
    equip.disabled = worn || equip.hidden;
    equip.textContent = worn ? '✓ 当前出战立绘' : '设为出战立绘';
  }
  function update() {
    const { id, form, group, bond: team } = selection;
    const all = members[group], i = all.findIndex(seat => seat.id === id && seat.bond === team);
    const palette = rigFor(id, form);
    recalled[group] = all[i];
    if (!team) mythForm = form;
    const tabs = find('.art-bonds');
    const row = find('.art-heroes');
    if (team && group !== 'myths' && fig.dataset.group !== group) {
      tabs.innerHTML = series(group).map(b => button('art-bond', b.name, '', b.ids[0])).join('');
    }
    if (fig.dataset.group !== group || fig.dataset.bond !== team?.name) {
      const focus = row.contains(document.activeElement);
      const ids = team ? bondMembers(team) : myths;
      row.innerHTML = arrow(true) + ids.map(id => medallion(id, group)).join('') + arrow(false);
      if (focus) find('.art-medallion[data-value="' + id + '"]').focus({ preventScroll: true });
    }
    if (team) fig.dataset.bond = team.name;
    else delete fig.dataset.bond;
    fig.dataset.portrait = fig.dataset.epochStage = String(id);
    fig.dataset.group = group;
    fig.dataset.form = form;
    fig.style.setProperty('--hue', '#' + palette[6].toString(16).padStart(6, '0'));
    const number = String(i + 1).padStart(2, '0');
    find('.art-caption small').textContent = number + '　/　' + String(all.length).padStart(2, '0');
    find('.art-caption strong').textContent = team ? UNITS[id].name : names[i];
    find('.art-caption span').textContent = team ? team.name : form === 'winter' ? winterTitles[id] : form === 'origin' ? originTitles[i] : titles[i];
    find('.art-forms').hidden = !!team;
    find('[data-action=art-form][data-value=origin]').hidden = !hasOrigin(id);
    tabs.hidden = find('.art-gain').hidden = !team;
    if (team) {
      const [base, full] = team.effect.split(' · 满编并肩');
      const core = team.ids.map(shortBondName).join(' × ');
      const choices = team.bonus.map(shortBondName).join(' / ');
      const plus = team.bonus.length > 1 ? `任上其一（${choices}）` : `再上${choices}`;
      find('.art-gain').innerHTML = `<div><b>核心　${core}</b>　${base}</div><div><b>${plus}</b>　满编3人${full}</div>`;
      pressed('art-bond', team.ids[0]);
    }
    if (!fromResult) find('.play-hero').dataset.value = String(id);
    find('.art-turn:first-child').dataset.value = String(all[(i + all.length - 1) % all.length].id);
    find('.art-turn:last-child').dataset.value = String(all[(i + 1) % all.length].id);
    pressed('art-group', group);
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
    pane.removeAttribute('data-error');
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
        if (source) URL.revokeObjectURL(source);
        source = '';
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
    if (action === 'art-form' && selection.group === 'myths' && Object.hasOwn(forms, value)) {
      if (value === selection.form || (value === 'origin' && !hasOrigin(selection.id))) return;
      selection.form = value as Form;
    } else {
      const next = action === 'art-group' && Object.hasOwn(recalled, value)
        ? recalled[value as Collection]
        : members[selection.group].find(seat => seat.id === +value);
      if (!next || (action === 'art-bond' && selection.bond === next.bond)) return;
      if (next.id === selection.id && next.group === selection.group) return;
      const form = formFor(next, mythForm);
      const reuse = next.id === selection.id && form === selection.form && !pane.dataset.error;
      selection.id = next.id;
      selection.group = next.group;
      selection.bond = next.bond;
      selection.form = form;
      if (reuse) return update();
    }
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
    stopArt();
    clearFade();
    request?.abort();
    if (source) URL.revokeObjectURL(source);
  }
  update();
  motion(selection.motion);
  void show();
  find(resume ? '.play-hero' : '.close').focus({ preventScroll: true });
  return { select, selection, keydown, refreshEquip, dispose };
}

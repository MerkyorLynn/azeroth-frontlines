import { embedded } from '../platform/saveTransfer';
import { isBondHero, bondPortrait } from './BondArt';
import { art } from './Epoch';
import { portraits } from '../data/sprites';
import { UNITS, isExpansion } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';

const primaryTabs = ['battle', 'deck', 'talents', 'honorShop'] as const;
export const tabs = [...primaryTabs, 'records'] as const;
export type Tab = (typeof tabs)[number];
export const button = (a: string, label: string, cls = '', value: string | number = '', attrs = '') =>
  `<button type="button" class="${cls}" data-action="${a}" data-value="${value}" ${attrs}>${label}</button>`;
// Shared by CSS portraits, PvP medallions and queued image decodes.
export function portraitUrl(id:number, origin=false) {
  const src = UNITS[id].rarity === 5 ? art(id,origin,true) :
    isExpansion(id) || isBondHero(id) ? bondPortrait(id) : './assets/ui/retina/' + id + (id === 119 ? '.webp?v=35' : '.webp?v=24');
  return new URL(src,document.baseURI).href;
}
export const portrait = (id: number, cls = '', fullBody = false) => {
  const u = UNITS[id];
  if (isExpansion(id)) {
    const url = portraitUrl(id);
    const myth = u.rarity === 5;
    const plate = myth ? `var(--skin-${id},url('${url}'))` : `url('${url}')`;
    return `<i aria-hidden="true" data-${myth ? 'portrait' : 'bust'}="${id}" class="portrait ${myth ? 'painted' : 'bust'} q${u.rarity} ${cls}" style="--painting:${plate};--portrait:url('${url}');--scale:100% 100%;--pos:0%"></i>`;
  }
  const { sheet, row } = portraits[u.kit];
  if (u.rarity === 5)
    return `<i aria-hidden="true" class="portrait painted q5 ${cls}" data-portrait="${id}" style="--painting:var(--skin-${id},url('${portraitUrl(id)}'));--portrait:var(--art-${sheet.name},none);--scale:${sheet.cols * 100}% ${sheet.rows.length * 100}%;--pos:${(row * 100) / Math.max(1, sheet.rows.length - 1)}%"></i>`;
  if (!fullBody) {
    const url = portraitUrl(id);
    return `<i aria-hidden="true" data-bust="${id}" class="portrait bust q${u.rarity} ${cls}" style="--portrait:url('${url}');--scale:100% 100%;--pos:0%"></i>`;
  }
  return `<i aria-hidden="true" data-placeholder="${u.name.slice(0, 2)}" class="portrait kit-${sheet.name} q${u.rarity} ${cls}" style="--portrait:var(--art-${sheet.name},none);--scale:${sheet.cols * 100}% ${sheet.rows.length * 100}%;--pos:${(row * 100) / Math.max(1, sheet.rows.length - 1)}%"></i>`;
};
export const galleryLink = (id: number, avatar = false) =>
  button('art-open', avatar ? portrait(id) + '<span>原画 ›</span>' : '✦ 传奇原画',
    avatar ? 'art-avatar' : 'art-link', id,
    'aria-label="' + (avatar ? '鉴赏' + UNITS[id].name + '原画' : '鉴赏三十六位英雄的传奇原画') + '"');
export const energy = (cost: number) => `<b class="cost">${cost}</b>`;
export const heading = (name: string, aside = '') => `<div class="heading"><h2>${name}</h2>${aside}</div>`;
export const bar = (n: number, cls = '') =>
  `<div class="bar ${cls}"><i style="width:${Math.max(0, Math.min(n * 100, 100))}%"></i></div>`;
export const formatTime = (sec: number) =>
  String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(Math.floor(sec % 60)).padStart(2, '0');
export const audioIcon = (mute: boolean) =>
  `<svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"><path fill="currentColor" d="M3 9h4l5-4v14l-5-4H3z"/><path d="${mute ? 'M16 9l6 6m-6 0l6-6' : 'M16 8q4 4 0 8m3-11q7 7 0 14'}"/></svg>`;
export function fullscreenButton() {
  const frame = embedded();
  if (typeof document === 'undefined' || (!frame && !document.fullscreenEnabled)) return '';
  const label = document.fullscreenElement ? '退出全屏' : '全屏';
  return button('fullscreen','<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 8V2h6m4 0h6v6m0 4v6h-6m-4 0H2v-6"/></svg>',
    'round fullscreen' + (frame ? ' embedded' : ''),'',`aria-label="${label}" title="${label}"`);
}
export const popoutButton = () => embedded() ? button('popout-carry','↗ 独立窗口续玩','popout') : '';
export const muteButton = (s: PlayerStore) =>
  button('mute', audioIcon(s.data.muted), 'round sound', '', `aria-label="${s.data.muted ? '开启' : '关闭'}声音"`);
export const relic = (n: number) =>
  `<i class="relic" aria-hidden="true" style="background-position:${((n % 4) * 100) / 3}% ${n >= 4 ? 100 : 0}%"></i>`;
export const disabled = (v: boolean) => (v ? 'disabled' : '');
export const factionButtons = (s: PlayerStore) => {
  const target = s.faction === 'horde' ? '联盟' : '部落';
  return (
    button(
      'switch',
      s.theme.name + ' ⇄ <span>' + target + '</span>',
      'switcher',
      '',
      'aria-label="切换至' + target + '"',
    ) + button('open-hall', '选阵营', 'switcher', '', 'aria-label="打开阵营择主大殿"')
  );
};
export function shell(s: PlayerStore, tab: Tab, body: string, actions = '') {
  const count = s.upgradableInDeck;
  const mark = count >= 2 ? '<span class="deck-ready">可升 ' + count + '</span>' : '';
  const d = s.data,
    labels = ['对战', '卡组', '天赋树', '荣誉商店'];
  return `<div class="home">
    <header><div class="brand">${relic(s.theme.shield)}<strong>艾泽拉斯战线</strong></div>
      ${s.canSwitch ? factionButtons(s) : button('open-guide', '首战引导', 'switcher', '', 'aria-label="继续首战引导"')}
      ${actions}<div class="wallet"><span>${relic(7)}<small>竞技点</small>${d.arenaPoints}</span>
      <span>${relic(4)}<small>天赋点</small>${d.talentPoints}</span></div>${button('tab',
        '<svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12a3 3 0 0 1 3 3v2h-4M6 4a3 3 0 0 0-3 3v2h4V7a3 3 0 0 0-1-3M7 9v7m10-9v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-1h10v1a3 3 0 0 0 1 3M10 8h4m-4 4h4"/></svg>',
        'round records-btn' + (tab === 'records' ? ' current' : ''), 'records',
        'aria-label="战报与交响留声机" title="战报与交响留声机" aria-current="' + (tab === 'records' ? 'page' : 'false') + '"'
      )}${fullscreenButton()}${muteButton(s)}</header>
    <main class="page"><div class="content ${tab}">${body}</div></main>
    <nav>${primaryTabs.map((id, i) => button('tab', relic([6, s.theme.shield, 4, 7][i]) + '<b>' + labels[i] + '</b>' + (id === 'deck' ? mark : ''), tab === id ? 'current' : '', id, 'aria-current="' + (id === tab ? 'page' : 'false') + '"')).join('')}</nav></div>`;
}

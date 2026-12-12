import './styles/main.css';
import { SymphonicAudioEngine } from './audio/SymphonicAudioEngine';
import { ALL_SHEETS, loaded, loadArt, portraits } from './data/sprites';
import { ARENAS, arenaKey, findArena, ladderArena, type ArenaId } from './data/arenas';
import { verifyPowerCeiling, tree } from './data/talents';
import { UNITS, ROSTER, archetypes, opposite } from './data/units';
import { CARD_PRICE } from './data/economy';
import { Chess } from './engine/Chess';
import { screenX, screenZ, inRiver, clampGroundPositionOutOfRiver } from './engine/geometry';
import type { BattleOptions } from './engine/CombatSim';
import { dismissBootSplash, reportBootProgress, triggerTactilePulse } from './platform/minigameAdapter';
import { playRewarded } from './platform/rewarded';
import { PlayerStore, type Placement } from './state/PlayerStore';
import type { BattleMode, BattleSettlementReport, FactionId } from './types';
import { records } from './ui/Altar';
import { BattleController } from './ui/BattleController';
import { chessView, settlement } from './ui/BattleView';
import { button, heading, shell, tabs, type Tab } from './ui/common';
import { hall, hub, preview } from './ui/Expedition';
import { detail, lineup, swapMenu, matrix, honorShop } from './ui/Lineup';
import { talents } from './ui/Stronghold';
import { verifyIntegration } from './qa/regression';

const root = document.querySelector<HTMLElement>('#app')!;
const store = new PlayerStore(),
  data = store.data;
const sound = new SymphonicAudioEngine(data.muted, data.track);
const overlay = document.createElement('div'),
  message = document.createElement('div');
overlay.id = 'overlay';
message.id = 'message';
message.setAttribute('role', 'status');
document.body.append(overlay, message);
let tab: Tab = 'battle',
  rarity = 0,
  role = '',
  mapIndex = ARENAS.indexOf(ladderArena(store.army.rating));
let swapId = 0,
  heroId = store.deck[0],
  selected = 0;
let battle: BattleController | undefined,
  pending: BattleOptions = {},
  chess: Chess | undefined;
let messageTimer = 0,
  modalType = '',
  chessTimer = 0,
  inHall = false;
function toast(text: string) {
  message.textContent = text;
  message.classList.add('show');
  clearTimeout(messageTimer);
  messageTimer = window.setTimeout(() => message.classList.remove('show'), 2300);
}
function closeModal() {
  overlay.replaceChildren();
  root.inert = false;
  modalType = '';
}
function modal(content: string, type = 'normal') {
  modalType = type;
  root.inert = true;
  overlay.innerHTML = `<div class="scrim"><section class="modal ${type}" role="dialog" aria-modal="true">
    ${type !== 'result' ? button('close', '×', 'close round', '', 'aria-label="关闭"') : ''}${content}</section></div>`;
  overlay.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true });
}
function render(reset = false) {
  document.documentElement.dataset.faction = store.faction;
  if (inHall || !data.factionChosen) {
    sound.playTrack(8);
    root.innerHTML = hall(store);
    return;
  }
  const scroll = reset ? 0 : (root.querySelector('.page')?.scrollTop ?? 0);
  const body =
    tab === 'deck'
      ? lineup(store, rarity, role)
      : tab === 'talents'
        ? talents(store, heroId)
        : tab === 'honorShop'
          ? honorShop(store, rarity, role)
          : tab === 'records'
            ? records(store)
            : hub(store, mapIndex);
  root.innerHTML = shell(store, tab, body);
  root.querySelector('.page')!.scrollTop = scroll;
}
function leaveBattle() {
  inHall = false;
  message.classList.remove('show');
  if (battle || chess) {
    battle?.destroy();
    battle = undefined;
    chess = undefined;
    clearTimeout(chessTimer);
    sound.playTrack(data.track);
  }
  closeModal();
}
function go(t: Tab) {
  leaveBattle();
  tab = t;
  rarity = 0;
  role = '';
  const tabTrack = t === 'talents' ? 2 : t === 'honorShop' ? 7 : t === 'records' ? 1 : data.track;
  sound.playTrack(tabTrack);
  render(true);
}
function switchFaction(f: FactionId) {
  if (f !== 'horde' && f !== 'alliance') return;
  leaveBattle();
  const gifted = store.switchFaction(f);
  rarity = 0;
  role = '';
  heroId = store.deck[0];
  mapIndex = ARENAS.indexOf(ladderArena(store.army.rating));
  render(true);
  if (gifted) toast(`首日${store.theme.name}王牌【${gifted.name}】已赠予入列！`);
}
const result = () => battle?.sim.result ?? chess?.result;
function finish(r: BattleSettlementReport) {
  message.classList.remove('show');
  modal(settlement(r, data.adsWatchedToday), 'result');
}
function paintChess() {
  if (!chess) return;
  root.innerHTML = chessView(chess);
  if (chess.result) {
    sound.settle(chess.result.victory);
    finish(chess.result);
  } else if (chess.side === -1)
    chessTimer = window.setTimeout(() => {
      chess?.respond();
      paintChess();
    }, 380);
}
function startBattle(opts: BattleOptions = {}) {
  leaveBattle();
  if (opts.faction) switchFaction(opts.faction);
  const mode = opts.mode ?? 'campaign';
  const stage =
    opts.stage ??
    opts.stageNumber ??
    (mode === 'campaign'
      ? store.army.stage
      : mode === 'arena'
        ? 1 + ARENAS.indexOf(ladderArena(store.army.rating)) * 10
        : 1);
  pending = { ...opts, stage, mode, arenaId: opts.arenaId ?? (mode === 'practice' ? ARENAS[mapIndex].id : undefined) };
  tab = 'battle';
  if (mode === 'chess') {
    sound.playTrack(3);
    chess = new Chess(store);
    paintChess();
    return;
  }
  battle = new BattleController(root, store, pending, sound, finish, toast);
}
function showDetail(id: number) {
  selected = id;
  modal(detail(store, id), 'details');
}
async function ad(p: Placement, id?: number) {
  const r = result();
  const status = await store.watchRewardedAd(p, { id, report: r }, () => playRewarded(p));
  if (r && r === result()) finish(r);
  if (!battle && !chess) {
    render();
    if (p === 'training' && id) showDetail(id);
  }
  toast(status.message);
}
function action(btn: HTMLButtonElement, keyboard: boolean) {
  const a = btn.dataset.action!,
    value = btn.dataset.value ?? '',
    n = Number(value);
  if (store.watching) return;
  store.daily();
  switch (a) {
    case 'close':
      closeModal();
      break;
    case 'switch':
      switchFaction(opposite(store.faction));
      break;
    case 'open-hall':
      leaveBattle();
      inHall = true;
      render(true);
      break;
    case 'choose-faction':
      inHall = false;
      sound.playTrack(data.track);
      switchFaction(value as FactionId);
      if (store.unlockAll) toast(`已统御${store.theme.name}军团 · 全 51 张卡牌（含三红）已全开可选！`);
      break;
    case 'tab':
      if (tabs.includes(value as Tab)) go(value as Tab);
      break;
    case 'mute':
      data.muted = sound.toggle();
      store.save();
      render();
      break;
    case 'track':
      data.track = n;
      if (data.muted) data.muted = sound.toggle();
      sound.playTrack(n);
      store.save();
      render();
      break;
    case 'map':
      mapIndex = n;
      render();
      break;
    case 'preview':
      modal(preview(n, store.faction), 'preview');
      break;
    case 'launch':
      startBattle({ mode: value as BattleMode });
      break;
    case 'home':
      go('battle');
      break;
    case 'again':
      if (pending.mode === 'arena') startBattle({ mode: 'arena' });
      else if (result()?.victory && pending.mode === 'campaign')
        startBattle({ mode: 'campaign', stage: result()!.stageNumber + 1 });
      else startBattle(pending);
      break;
    case 'other-red': {
      const msg = store.claimOtherStarterRed();
      if (msg) {
        sound.coins();
        toast(msg);
      }
      render();
      break;
    }
    case 'gift':
      if (!n && store.reds.every((u) => store.army.cards[u.id].owned)) {
        modal(
          heading('选择红卡专属碎片') +
            '<div class="actions">' +
            store.reds.map((u) => button('gift', u.name, 'primary', u.id)).join('') +
            '</div>',
        );
        break;
      }
      toast(store.claimGift(n) || '今日已领取');
      sound.coins();
      closeModal();
      render();
      break;
    case 'ad-arrow':
      void ad('arrow');
      break;
    case 'double':
      void ad('double');
      break;
    case 'training':
      void ad('training', n);
      break;
    case 'rarity':
      rarity = n;
      render();
      break;
    case 'role':
      role = value;
      render();
      break;
    case 'autoDeck':
      store.autoDeck();
      render();
      toast('已按兵种覆盖、费用和战力配卡');
      break;
    case 'detail':
      showDetail(n);
      break;
    case 'upgrade':
      if (store.upgrade(n)) {
        sound.coins();
        render();
        showDetail(n);
      }
      break;
    case 'equip':
      swapId = n;
      modal(swapMenu(store, n));
      break;
    case 'swap':
      if (store.equip(swapId, n)) {
        closeModal();
        render();
        toast('卡组已更新');
      }
      break;
    case 'matrix':
      modal(matrix());
      break;
    case 'tree':
      heroId = n;
      go('talents');
      break;
    case 'learn':
      if (store.learn(heroId, n)) {
        sound.play('xiu2.mp3');
        render();
      }
      break;
    case 'shards':
    case 'redeem':
    case 'talent-pack':
      if (store.redeem(a === 'shards' ? 'shards' : a === 'redeem' ? 'card' : 'talent', n)) {
        sound.coins();
        render();
        if (modalType === 'details') showDetail(n);
        toast(a === 'redeem' ? UNITS[n].name + ' 已加入军团' : a === 'shards' ? '指定碎片 +15' : '天赋点 +6');
      } else toast('未能兑换，请检查余额和卡牌状态');
      break;
    case 'square':
      if (chess?.side === 1) {
        chess.pick(n);
        paintChess();
      }
      break;
    case 'promote':
      chess?.promote(n);
      paintChess();
      break;
    case 'exit':
      if (chess) {
        chess.settle(false);
        paintChess();
      } else battle?.action(a, n);
      break;
    case 'card':
      if (keyboard) battle?.action(a, n);
      break;
    default:
      battle?.action(a, n);
  }
}
document.addEventListener('pointerdown', (e) => {
  const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-action]');
  if (!btn || btn.disabled) return;
  triggerTactilePulse();
  sound.play(btn.classList.contains('primary') ? 'btn.mp3' : 'click.mp3');
});
document.addEventListener('click', (e) => {
  const el = e.target as HTMLElement,
    btn = el.closest<HTMLButtonElement>('button[data-action]');
  if (btn && !btn.disabled) action(btn, e.detail === 0);
  else if (el.classList.contains('scrim') && modalType !== 'result') closeModal();
});
document.addEventListener('change', (e) => {
  if (e.target instanceof HTMLSelectElement && e.target.id === 'hero') {
    heroId = Number(e.target.value);
    render();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalType !== 'result') closeModal();
});
window.addEventListener('storage', () => {
  if (!store.watching && !battle && !chess) {
    store.refresh();
    closeModal();
    render();
  }
});
function getState() {
  const s = battle?.sim;
  const snapshot = s
    ? {
        mode: s.mode,
        stage: s.stage,
        stageNumber: s.stage,
        phase: s.phase,
        playerFaction: s.factions[0],
        enemyFaction: s.factions[1],
        elapsed: s.elapsed,
        energy: s.energy,
        hand: s.queue.slice(0, 4),
        next: s.queue[4],
        crowns: s.crowns,
        usedSkyArrowThisMatch: s.usedSkyArrowThisMatch,
        arenaId: s.arena.id,
        graphics: battle!.graphics(),
        towers: s.towers.map((a) => ({
          type: a.type,
          side: a.side,
          x: a.x,
          z: a.z,
          u: screenX(a.x),
          v: screenZ(a.z),
          hp: a.hp,
          active: a.active,
        })),
        units: s.units.map((a) => ({
          id: a.unit!.id,
          faction: a.unit!.faction,
          x: a.x,
          z: a.z,
          hp: a.hp,
          level: a.level,
          isFlying: a.isFlying,
          inRiver: inRiver(a),
          charged: a.charged,
          companion: a.summonName,
        })),
        result: s.result ?? null,
      }
    : chess
      ? { mode: 'chess', board: chess.pos.board, ply: chess.ply, side: chess.side, result: chess.result }
      : null;
  return structuredClone({
    faction: store.faction,
    playerFaction: store.faction,
    unitCounts: { horde: ROSTER.horde.length, alliance: ROSTER.alliance.length },
    currentTab: tab,
    tab,
    deck: store.deck,
    modal: modalType,
    arenaPoints: data.arenaPoints,
    talentPoints: data.talentPoints,
    heroShards: Object.fromEntries(store.roster.map((u) => [u.id, store.army.cards[u.id].shards])),
    owned: store.owned.map((u) => u.id),
    rating: store.army.rating,
    stage: store.army.stage,
    loginDays: data.loginDays,
    day: store.day,
    daily: store.getDailyAdStatus(),
    arenaId: ARENAS[mapIndex].id,
    battle: snapshot,
    activeBattle: snapshot,
    fps: battle?.fps ?? 0,
    loadedArenas: ARENAS.filter((a) => loaded.has(arenaKey(a.id, store.faction))).map((a) => a.id),
    loadedSpriteSheets: ALL_SHEETS.filter((sh) => loaded.has(sh.name)).map((sh) => sh.name),
  });
}
const debug = {
  getState,
  switchFaction,
  startBattle,
  go,
  verifyIntegration,
  verifyPowerCeiling,
  tree,
  getRoster: () =>
    Object.values(UNITS).map((u) => ({ ...u, sheet: portraits[u.kit].sheet.name, row: portraits[u.kit].row })),
  getArenas: () => structuredClone(ARENAS),
  archetypes: [...archetypes],
  prices: [...CARD_PRICE],
  getDailyAdStatus: () => store.getDailyAdStatus(),
  getHistory: () => structuredClone(data.history),
  setArena: (id: ArenaId) => {
    mapIndex = ARENAS.indexOf(findArena(id));
    if (battle) return battle.switchMap(id);
    if (!chess) render();
  },
  clampGroundPositionOutOfRiver,
  deploy: (slot: number, x: number, z: number) => battle?.deploy(slot, x, z),
  fireSkyArrow: () => {
    const ok = battle?.sim.fireSkyArrow();
    if (ok) sound.playTrack(6);
    return ok;
  },
  forceSettleBattle: (win: boolean) => {
    if (chess) {
      chess.settle(win, '测试结算');
      paintChess();
    } else battle?.settle(win);
    return structuredClone(result());
  },
};
declare global {
  interface Window {
    __AZEROTH_DEBUG__: typeof debug;
  }
}
window.__AZEROTH_DEBUG__ = debug;
reportBootProgress(60, '集结远征军团');
loadArt();
const params = new URLSearchParams(location.search);
const faction = params.get('faction');
if (faction === 'horde' || faction === 'alliance') store.switchFaction(faction);
else if (params.get('autostart') === '1') store.switchFaction(store.faction);
heroId = store.deck[0];
render();
if (params.get('autostart') === '1')
  startBattle({
    mode: params.get('mode') as BattleMode,
    stage: Number(params.get('stage') || 1),
    arenaId: params.has('arena') ? findArena(params.get('arena')!).id : undefined,
  });
setInterval(() => {
  if (store.daily() && !battle && !chess) render();
}, 1000);
reportBootProgress(100, '军团已集结');
dismissBootSplash();

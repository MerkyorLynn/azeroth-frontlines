import { dailyBounty, TIERS } from './data/rivals';
import {metrics,privacyEntry,privacyPanel,feedback,isMetricsKey} from './platform/analytics';
import './styles/insights.css';
import { rehearsal, startRehearsal } from './ui/Rehearsal';
import './styles/main.css';
import './styles/frontlines.css';
import './styles/rehearsal.css';
import './styles/first-battle.css';
import './styles/mythic.css';
import './styles/cards.css';
import './styles/landing.css';
import './styles/legacy.css';
import './styles/progression.css';
import './styles/bonds.css';
import { applyBond, undoBond, bondGuide, allowedBond, bondStage } from './ui/BondLineup';
import { bountyBridge, bountyPanel, offerRecovery, rivalSettlement } from './ui/Rivals';
import { epochStyle, mountArt, stopArt } from './ui/Epoch';
import { cardStage, mythicStage, playStage, heroes } from './ui/MythicStage';
import type { GallerySelection, GalleryView } from './ui/Gallery';
import { briefing, talentLesson } from './ui/FirstBattle';
import { warmMotion } from './engine/motion';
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
import { memoryStore, PlayerStore, type Placement } from './state/PlayerStore';
import type { BattleMode, BattleSettlementReport, FactionId } from './types';
import { records, reflectPlayback } from './ui/Altar';
import { BattleController } from './ui/BattleController';
import { chessView, rewardDrops, settlement, victoryPromotion } from './ui/BattleView';
import { button, heading, shell, tabs, type Tab } from './ui/common';
import { hall, hub, preview } from './ui/Expedition';
import { detail, lineup, swapMenu, matrix, honorShop } from './ui/Lineup';
import { talents } from './ui/Stronghold';
import { verifyIntegration } from './qa/regression';

const root = document.querySelector<HTMLElement>('#app')!;
const store = new PlayerStore(),
  data = store.data;
const params = new URLSearchParams(location.search);
let rapid = store.unlockAll && params.get('pace') === 'quick';
const direct = params.get('autostart') === '1' || params.has('faction') || params.has('motion');
let inHall = !direct && (data.firstStep === 'choose' || (params.get('hall') === '1' && store.canSwitch));
const sound = new SymphonicAudioEngine(data.muted, data.factionChosen && !inHall ? 0 : 8);
sound.onPlayback = (playing) => reflectPlayback(root, playing);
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
let cycleUndo: { before:number[]; after:string; faction:FactionId } | undefined;
function cycleAvailable() {
  return cycleUndo?.faction === store.faction && cycleUndo.after === store.deck.join(',');
}
let swapId = 0,
  heroId = store.deck[0],
  selected = 0;
let battle: BattleController | undefined,
  pending: BattleOptions = {},
  chess: Chess | undefined;
let messageTimer = 0,
  modalType = '',
  chessTimer = 0;
function toast(text: string) {
  message.textContent = text;
  message.classList.add('show');
  clearTimeout(messageTimer);
  messageTimer = window.setTimeout(() => message.classList.remove('show'), battle ? 1350 : 2300);
}
let stopStudy: (() => void) | undefined;
function endStudy() {
  stopStudy?.();
  stopStudy = undefined;
}
let gallery: GalleryView | undefined;
let viewed: GallerySelection | undefined;
let fromDetail = 0;
async function openGallery(id: number, resume = false) {
  if (battle || chess || UNITS[id]?.rarity !== 5) return;
  if (!resume) {
    fromDetail = modalType === 'details' ? id : 0;
    viewed = undefined;
  }
  modal('<span role="status">正在展开原画…</span>', 'gallery');
  const host = overlay.querySelector<HTMLElement>('.modal.gallery')!;
  try {
    const { open } = await import('./ui/Gallery');
    if (!host.isConnected) return;
    gallery = open(host, id, store, resume ? viewed : undefined);
    viewed = gallery.selection;
  } catch {
    if (!host.isConnected) return;
    dismissModal();
    toast('原画载入失败，请稍后重试');
  }
}
function releaseGallery() {
  stopArt();
  gallery?.dispose();
  gallery = undefined;
}
let previewFromHall = false;
const partnerTrail: number[] = [];
function dismissModal() {
  if (modalType === 'showcase' && (previewFromHall || overlay.querySelector('[data-example]'))) closeModal();
  else if (modalType === 'showcase' && overlay.querySelector('.practice-card')) showDetail(selected);
  else if (modalType === 'details' && partnerTrail.length) showDetail(partnerTrail.pop()!);
  else if (modalType === 'showcase')
    { const hero=Number(overlay.querySelector<HTMLElement>('.showcase-body')!.dataset.hero);
      void openGallery(hero, true); }
  else if (modalType === 'gallery' && fromDetail) showDetail(fromDetail);
  else closeModal();
}
function closeModal() {
  endStudy();
  releaseGallery();
  viewed = undefined;
  partnerTrail.length = 0;
  overlay.replaceChildren();
  root.inert = false;
  modalType = '';
  queueMicrotask(mountPageArt);
}
function modal(content: string, type = 'normal') {
  endStudy();
  modalType = type;
  releaseGallery();
  root.inert = true;
  overlay.innerHTML = `<div class="scrim"><section class="modal ${type}" role="dialog" aria-modal="true">
    ${type !== 'result' ? button('close', '×', 'close round', '', 'aria-label="关闭"') : ''}${content}</section></div>`;
  overlay.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true });
}
const discovered = new Set<string>();
function mountPageArt() {
  if (battle || chess || modalType || inHall || !data.factionChosen) return;
  const stage = root.querySelector<HTMLElement>('[data-epoch-stage]');
  const id = Number(stage?.dataset.epochStage);
  if (stage && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    void mountArt(stage, id, data.origins.includes(id) ? 'origin' : 'present');
  else stopArt();
  const toggle = root.querySelector<HTMLElement>('.muster-leader .epoch-switch, .forge-bar .epoch-switch');
  if (!toggle) return;
  const surface = toggle.closest('.forge-bar') ? 'deck' : 'muster';
  if (!discovered.has(surface)) {
    discovered.add(surface);
    toggle.classList.add('discover-era');
  }
}
function render(reset = false, receipt = '') {
  epochStyle(store);
  document.documentElement.dataset.faction = store.faction;
  if (inHall || !data.factionChosen) {
    stopArt();
    sound.playTrack(8);
    root.innerHTML = hall(store); root.querySelector('.hall')?.insertAdjacentHTML('beforeend',privacyEntry());
    return;
  }
  queueMicrotask(mountPageArt);
  if (['red', 'deck', 'ready'].includes(data.firstStep)) {
    root.innerHTML = briefing(store, receipt, rapid);
    root.querySelector<HTMLElement>('#order-title')?.focus({ preventScroll: true });
    return;
  }
  const scrollPane = () => root.querySelector('.talent-coach + .sanctuary') ?? root.querySelector('.page')!;
  const scroll = reset ? 0 : (scrollPane()?.scrollTop ?? 0);
  const body =
    tab === 'deck'
      ? lineup(store, rarity, role, cycleAvailable())
      : tab === 'talents'
        ? talents(store, heroId)
        : tab === 'honorShop'
          ? honorShop(store, rarity, role)
          : tab === 'records'
            ? records(store)
            : hub(store, mapIndex, rapid);
  root.innerHTML = shell(store, tab, body);
  if (tab === 'battle') warmMotion(store.deck,store.data.origins);
  if (tab === 'records') {
    reflectPlayback(root,sound.playingIndex);
    root.querySelector('.content')?.insertAdjacentHTML('afterbegin',privacyEntry());
  }
  scrollPane().scrollTop = scroll;
}
function leaveBattle() {
  document.querySelector('.forge-toast')?.remove();
  metrics.leave();
  inHall = false;
  message.classList.remove('show');
  if (battle || chess) {
    battle?.destroy();
    battle = undefined;
    chess = undefined;
    clearTimeout(chessTimer);
  }
  closeModal();
}
function go(t: Tab) {
  leaveBattle();
  tab = t;
  rarity = 0;
  role = '';
  const tabTrack = t === 'talents' ? 2 : t === 'honorShop' ? 7 : t === 'records' ? 1 : 0;
  sound.playTrack(tabTrack);
  render(true);
}
function switchFaction(f: FactionId) {
  if (f !== 'horde' && f !== 'alliance') return;
  leaveBattle();
  sound.playTrack(0);
  cycleUndo = undefined;
  const gifted = store.switchFaction(f);
  rarity = 0;
  role = '';
  heroId = store.deck[0];
  mapIndex = ARENAS.indexOf(ladderArena(store.army.rating));
  render(true);
  if (gifted) toast(`首日${store.theme.name}王牌【${gifted.name}】已赠予入列！`);
}
const result = () => battle?.sim.result ?? chess?.result;
// The same settlement can be repainted by the optional double reward.
const forgeOffered = new WeakSet<BattleSettlementReport>();
const forged = new WeakSet<BattleSettlementReport>();
function promotionCount(r: BattleSettlementReport) {
  const wins = data.horde.wins + data.alliance.wins;
  if(forged.has(r))return 0;
  if(!r.victory)return offerRecovery(r) ? store.upgradableInDeck : 0;
  if (wins < 2 ||
      (r.mode === 'campaign' && r.stageNumber === 1 && data.firstStep === 'talent')) return 0;
  const count = store.upgradableInDeck;
  return count >= 2 ? count : 0;
}
function recordForgeOffer(r: BattleSettlementReport, available: number) {
  if (available && !forgeOffered.has(r)) {
    forgeOffered.add(r);
    metrics.forgeOffer(available);
  }
}
// A lineup change is not a second settlement. Preserve the player's vote,
// reward, expanded details and any already-completed promotion receipt.
function refreshResultBond(panel: HTMLElement, r: BattleSettlementReport) {
  const overview = panel.closest<HTMLElement>('.outcome-overview')!;
  if (!forged.has(r)) {
    const available = promotionCount(r);
    if (r.victory) {
      overview.classList.toggle('double-offer', !!r.rapidOffer && available > 0);
      overview.querySelector('.promotion')?.remove();
      if (available) panel.insertAdjacentHTML('afterend', victoryPromotion(available));
    } else {
      const advice = overview.querySelector('.rival-advice');
      if (advice) advice.outerHTML = rivalSettlement(r, store, available).html;
    }
    recordForgeOffer(r,available);
  }
  panel.outerHTML = bondGuide(store,bondStage(r));
}
function finish(r: BattleSettlementReport) {
  message.classList.remove('show');
  const lesson = data.firstStep === 'talent' && r.mode === 'campaign' && r.stageNumber === 1;
  metrics.finish(r, lesson && r.victory && data.stage2Lesson === r.playerFaction);
  const available = promotionCount(r);
  modal(settlement(r, data.adsWatchedToday, lesson && !offerRecovery(r) ? talentLesson(store) : '', store, available), 'result');
  recordForgeOffer(r,available);
  overlay.querySelector('.outcome h2')?.insertAdjacentHTML('afterend', feedback());
  if (r.mode === 'campaign' && r.stageNumber === 1 && r.reason !== '认输' && store.unlockAll) {
    const other = r.playerFaction === 'horde' ? '联盟' : '部落';
    overlay.querySelector('.outcome-scroll')?.insertAdjacentHTML('beforeend',
      '<p class="switch-tip">返回大厅，点顶部 ⇄ 体验' + other + '的 51 张牌</p>');
  }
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
function startBattle(opts: BattleOptions = {}, guided = false, invited = false, fromTalent = false) {
  leaveBattle();
  if (opts.faction) switchFaction(opts.faction);
  stopArt();
  const mode = opts.mode ?? 'campaign';
  const stage =
    opts.stage ??
    opts.stageNumber ??
    (mode === 'campaign'
      ? store.army.stage
      : mode === 'arena'
        ? 1 + ARENAS.indexOf(ladderArena(store.army.rating)) * 10
        : 1);
  pending = { ...opts, rapid:opts.rapid ?? rapid, stage, mode, arenaId: opts.arenaId ?? (mode === 'practice' ? ARENAS[mapIndex].id : undefined) };
  tab = 'battle';
  if (mode === 'chess') {
    sound.playTrack(3);
    chess = new Chess(store);
    metrics.begin('chess','chess',stage);
    paintChess();
    return;
  }
  battle = new BattleController(root, store, pending, sound, finish, toast, guided);
  const sim=battle.sim;
  if(sim.enemy.rival){
    const rival=sim.enemy.rival;
    toast('敌军情报 · '+UNITS[rival.leader].name+' · '+rival.warning);
  }
  metrics.begin(sim.rapid?'rapid':sim.sigils?'sigils':sim.hasBanners?'banners':sim.boss?'boss':mode,sim.arena.id,stage,sim,invited);
  if (mode === 'campaign' && stage === 2 && store.endStage2Coach())
    metrics.talent('joined', fromTalent ? 'direct' : 'other');
  if (invited) pending = { ...pending, rapid }; // One round only. Preserve the player's default.
}
function showStage(id: number, fromHall = false) {
  if (battle || chess || !UNITS[id]) return;
  // Changing heroes keeps the original return path, even on a fresh deep link.
  if (modalType !== 'showcase') previewFromHall = fromHall;
  if (modalType !== 'gallery' && modalType !== 'showcase') viewed = undefined;
  metrics.preview(id);
  if (!heroes.includes(id)) {
    const preview = new PlayerStore(undefined, memoryStore(), true);
    preview.switchFaction(UNITS[id].faction);
    modal(cardStage(preview, id, true), 'showcase');
    stopStudy = playStage(overlay, id, sound, preview.faction, 0, 0, 1, data.origins);
    return;
  }
  if (modalType !== 'gallery' && modalType !== 'showcase') fromDetail = 0;
  const enlist = previewFromHall && store.unlockAll && data.firstStep === 'choose' && (id === 136 || id === 244);
  modal(mythicStage(id, enlist, data.origins.includes(id)), 'showcase');
  stopStudy = playStage(overlay, id, sound, undefined, 0, 0, 1, data.origins);
}
function showStudy(id: number, origins = data.origins) {
  if (!UNITS[id] || battle || chess) return;
  modal(rehearsal(id), 'study');
  stopStudy = startRehearsal(overlay, id, sound, origins);
}
function showDetail(id: number) {
  selected = id;
  modal(
    (partnerTrail.length
      ? button('pair-back', '‹ 返回' + UNITS[partnerTrail[partnerTrail.length - 1]].name, 'pair-back')
      : '') + detail(store, id),
    'details',
  );
}
async function ad(p: Placement, trusted: boolean, id?: number) {
  const r = result();
  const receipt = metrics.incentive(p, id, trusted);
  let started = false, completed = false, cancelled = false;
  const status = await store.watchRewardedAd(p, { id, report: r }, async () => {
    started = true;
    receipt?.('start');
    completed = await playRewarded(p);
    if (completed) receipt?.('complete');
    else cancelled = true;
    return completed;
  });
  receipt?.(status.ok ? 'paid' : !started ? 'blocked' : completed ? 'grant-error' : cancelled ? 'cancel' : 'error');
  if (r && r === result()) {
    if (p === 'double' && status.ok) metrics.reward();
    finish(r);
  }
  if (!battle && !chess) {
    render();
    if (p === 'training' && id) showDetail(id);
  }
  toast(status.message);
}
function clearHallLink() {
  if (params.get('hall') === '1') {
    const url = new URL(location.href);
    url.searchParams.delete('hall');
    history.replaceState(null, '', url);
  }
}
function enterFaction(faction: typeof store.faction) {
  clearHallLink();
  store.beginGuide(faction);
  mapIndex = ARENAS.indexOf(ladderArena(store.army.rating));
  heroId = store.commander.id;
}
function action(btn: HTMLButtonElement, click: MouseEvent) {
  const a = btn.dataset.action!,
    value = btn.dataset.value ?? '',
    n = Number(value);
  if (store.watching) return;
  if (gallery && a.startsWith('art-')) return gallery.select(a, value);
  store.daily();
  switch (a) {
    case 'epoch': {
      if (battle || chess) break;
      if (btn.dataset.era && (btn.dataset.era === 'origin') === data.origins.includes(n)) break;
      store.toggleOrigin(n);
      if (inHall) epochStyle(store);
      else render();
      gallery?.refreshEquip();
      if (modalType === 'details') {
        const top = overlay.querySelector('.details')?.scrollTop ?? 0;
        showDetail(n);
        overlay.querySelector('.details')!.scrollTop = top;
        overlay.querySelector<HTMLButtonElement>('.era-option[aria-pressed=true]')?.focus({preventScroll:true});
      }
      break;
    }
    case 'pace':
      if (store.unlockAll && !battle && !chess) {
        rapid = !rapid;
        render();
        root.querySelector<HTMLButtonElement>('[data-action="pace"]')?.focus({preventScroll:true});
      }
      break;
    case 'privacy': modal(privacyPanel(),'privacy'); break;
    case 'privacy-change': metrics.toggle(); closeModal();render();break;
    case 'feedback':
      if(modalType==='result'){metrics.vote(value);const block=overlay.querySelector('.af-feedback');if(block)block.outerHTML=feedback()}
      break;
    case 'card-demo':
      if (modalType !== 'details' || n !== selected) break;
      metrics.preview(n);
      modal(cardStage(store, n), 'showcase');
      stopStudy = playStage(
        overlay,
        n,
        sound,
        store.faction,
        store.army.cards[n].mask,
        store.army.command,
        store.level(n),
        data.origins,
      );
      break;
    case 'showcase':
      showStage(n, !!btn.closest('.hall'));
      break;
    case 'art-open':
      void openGallery(n);
      break;
    case 'close':
      dismissModal();
      break;
    case 'switch':
      if (store.canSwitch) switchFaction(opposite(store.faction));
      break;
    case 'open-hall':
      if (!store.canSwitch) break;
      leaveBattle();
      inHall = true;
      render(true);
      break;
    case 'choose-faction':
      if (value !== 'horde' && value !== 'alliance') break;
      if (store.introduced || data.firstStep === 'paused' || (data.firstStep !== 'choose' && value === store.faction)) {
        clearHallLink();
        tab = 'battle';
        switchFaction(value);
        root.querySelector('.home')?.classList.add('arriving');
        break;
      }
      enterFaction(value);
      go('battle');
      break;
    case 'preview-sortie':
    case 'guide-sortie': {
      if (!store.unlockAll || battle || chess || (n !== 136 && n !== 244)) break;
      if (a === 'preview-sortie') {
        if (!previewFromHall || modalType !== 'showcase' || data.firstStep !== 'choose' ||
            !btn.closest('.showcase-body[data-hero="'+n+'"]')) break;
        enterFaction(UNITS[n].faction);
      }
      if (data.firstStep !== 'red' || store.commander.id !== n) break;
      const reward = store.acceptCommander();
      if (store.commander.id !== n || store.data.firstStep !== 'deck') break;
      store.autoDeck();
      store.pauseGuide();
      document.documentElement.dataset.faction=store.faction;
      if (reward) sound.coins();
      startBattle({ mode: 'campaign', stage: 1 }, true);
      if (reward) toast('统帅入列 · 专属碎片 +45 · 天赋点 +12');
      break;
    }
    case 'open-guide':
      store.beginGuide(store.faction);
      go('battle');
      break;
    case 'skip-guide':
      store.pauseGuide();
      go('battle');
      break;
    case 'guide-red': {
      if (data.firstStep !== 'red') break;
      const reward = store.acceptCommander();
      if (reward) sound.coins();
      render(true, reward && store.unlockAll ? '已领取 · 专属碎片 +45 · 天赋点 +12' : reward);
      break;
    }
    case 'guide-deck':
      if (data.firstStep !== 'deck') break;
      store.autoDeck();
      heroId = store.commander.id;
      sound.play('magic');
      warmMotion(store.deck,store.data.origins);
      render(true);
      break;
    case 'guide-fight':
      if (data.firstStep !== 'ready') break;
      store.pauseGuide();
      startBattle({ mode: 'campaign', stage: 1 }, true);
      break;
    case 'guide-talents':
      heroId = store.commander.id;
      go('talents');
      root.querySelector<HTMLElement>('.first-upgrade button:not(:disabled)')?.focus({ preventScroll: true });
      break;
    case 'talent-stage2':
      if (!battle && !chess && tab === 'talents' && store.stage2Ready)
        startBattle({ mode: 'campaign', stage: 2 }, false, false, true);
      break;
    case 'talent-study':
      if (tab === 'talents' && store.stage2Ready && store.endStage2Coach()) render();
      break;
    case 'lesson-later':
      if (data.firstStep === 'talent') {
        data.firstStep = 'done';
        data.stage2Lesson = undefined;
        store.save();
        go('battle');
      }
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
      modal(preview(n, store.faction, store.unlockAll), 'preview');
      break;
    case 'banners-only':
      startBattle({ mode: 'practice', banners: true });
      break;
    case 'classic':
      startBattle({ mode: 'practice', banners: false });
      break;
    case 'launch':
      startBattle(
        value === 'campaign' && !store.introduced
          ? { mode: 'campaign', stage: 1 }
          : { mode: value as BattleMode, sigils: value === 'practice' },
      );
      break;
    case 'result-bounty':
    case 'rival-bounty': {
      const prior = result();
      if (modalType !== 'result' || !prior || !overlay.contains(btn)) break;
      store.refresh();
      if (bountyBridge(prior, store)?.action !== a) break;
      go('battle');
      shownDay = store.bountyDate();
      modal(bountyPanel(store), 'bounties');
      const fight = overlay.querySelector<HTMLButtonElement>('.bounty-fight');
      fight?.focus({preventScroll:true});
      fight?.scrollIntoView({block:'nearest'});
      break;
    }
    case 'bounties':
      if (!battle && !chess) {
        store.refresh();
        modal(bountyPanel(store),'bounties');
      }
      break;
    case 'bounty': {
      if(modalType!=='bounties'||battle||chess||!Number.isInteger(n)||!TIERS[n])break;
      store.refresh();
      const today=dailyBounty(store);
      if (today.date!==shownDay||n>today.stars) {
        shownDay=today.date;
        modal(bountyPanel(store),'bounties');
        break;
      }
      startBattle({mode:'bounty',stage:1,tier:n});
      break;
    }
    case 'rival-deck':
      if(modalType==='result' && offerRecovery(result())) go('deck');
      break;
    case 'rival-talents':
      if(modalType==='result' && offerRecovery(result())) {
        const next=store.affordableTalent;
        if (!next) break;
        heroId=next.id;
        go('talents');
        const node=root.querySelector<HTMLButtonElement>('.branches [data-action=learn][data-value="'+next.index+'"]:enabled');
        node?.focus({preventScroll:true});
        node?.scrollIntoView({block:'center'});
      }
      break;
    case 'home':
      go('battle');
      break;
    case 'try-rapid': {
      const prior = result();
      if (modalType !== 'result' || !store.unlockAll || !prior?.rapidOffer || prior.rapidOffer !== n ||
          prior.playerFaction !== store.faction || prior.mode !== 'campaign' || n % 5 === 0) break;
      startBattle({mode:'campaign', stage:n, rapid:true}, n===1, true);
      break;
    }
    case 'again':
      if (pending.mode === 'bounty' && result()?.bounty) {
        const b=result()!.bounty!;
        if(b.date!==store.bountyDate()){
          go('battle');shownDay=store.bountyDate();modal(bountyPanel(store),'bounties');
        } else startBattle({...pending,tier:b.reward&&TIERS[b.tier+1]?b.tier+1:b.tier});
      } else if (pending.mode === 'arena') startBattle({ mode: 'arena' });
      else if (result()?.victory && pending.mode === 'campaign')
        startBattle({ mode: 'campaign', stage: result()!.stageNumber + 1 });
      else startBattle(pending);
      break;
    case 'other-red': {
      if (!store.canSwitch) break;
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
      void ad('arrow', click.isTrusted);
      break;
    case 'double':
      void ad('double', click.isTrusted);
      break;
    case 'training':
      void ad('training', click.isTrusted, n);
      break;
    case 'rarity':
      rarity = n;
      render();
      break;
    case 'role':
      role = value;
      render();
      break;
    case 'bond':
    case 'bond-undo': {
      const panel = btn.closest<HTMLElement>('.bond-guide,.bond-rack');
      if (!panel || panel.dataset.faction !== store.faction) break;
      const rack = panel.classList.contains('bond-rack');
      const post = modalType === 'result';
      const report = post ? result() : undefined;
      const stage = report ? bondStage(report) : store.army.stage;
      const choose = a === 'bond';
      if (choose && !/^[0-3]$/.test(value)) break;
      if (post) {
        if (rack || !overlay.contains(panel) || !report || report.playerFaction !== store.faction ||
            report.mode !== 'campaign' || !panel.closest('.outcome-overview')) break;
      } else if (modalType || battle || chess || inHall || !root.contains(panel) ||
          (rack ? tab !== 'deck' : tab !== 'battle' || !store.introduced)) break;
      if (!rack && (Number(panel.dataset.stage) !== stage || !allowedBond(stage, choose ? n : undefined))) break;
      if (!(choose ? applyBond(store,n) : undoBond(store))) break;
      cycleUndo = undefined;
      if (report) refreshResultBond(panel,report);
      else render();
      // The hub already preloads its active deck in render().
      if (report || rack) warmMotion(store.deck,store.data.origins);
      const scope = report ? overlay : root;
      const next = scope.querySelector<HTMLElement>(rack ? '.bond-rack' : '.bond-guide');
      const action = choose ? '.bond-back' : '.bond-choice:not(:disabled)';
      next?.querySelector<HTMLButtonElement>(action)?.focus({preventScroll:true});
      toast(choose ? '羁绊编队已上阵 · 核心英雄同场激活' : '已恢复原卡组');
      break;
    }
    case 'cycle': {
      const plan = store.cyclePlan(), before = store.deck.slice();
      if (tab === 'deck' && plan?.changes.length && store.applyDeck(plan.deck)) {
        cycleUndo = { before, after:store.deck.join(','), faction:store.faction };
        render();
      }
      break;
    }
    case 'cycle-undo':
      if (tab === 'deck' && cycleUndo && cycleAvailable() && store.applyDeck(cycleUndo.before)) {
        cycleUndo = undefined;
        render();
      }
      break;
    case 'autoDeck': {
      if (tab !== 'deck' || battle || chess || modalType || inHall) break;
      cycleUndo = undefined;
      const plan = store.autoDeck();
      render();
      const bond = plan?.bond;
      const avg = (store.deck.reduce((sum,id) => sum + UNITS[id].elixirCost,0) / 8).toFixed(2);
      const tag = !plan ? '已按兵种覆盖、费用和战力配卡'
        : !bond ? '高战力双红均衡编队'
        : bond.stage === store.army.stage ? '第 ' + bond.stage + ' 关克制羁绊【' + bond.name + '】'
        : '【' + bond.name + '】' + (bond.bonus.some(id => store.deck.includes(id)) ? '三人' : '双人') + '羁绊';
      const notice = root.querySelector<HTMLElement>('.deck-notice');
      if (notice && plan) {
        notice.textContent = '✦ 已配装' + tag + '\n均费 ' + avg + (plan.alternatives ? ' · 再点切换流派' : '');
      } else toast(tag);
      break;
    }
    case 'study':
      showStudy(n);
      break;
    case 'guide-pair':
      if (modalType !== 'details' || !store.army.cards[n]) break;
      if (partnerTrail.includes(n)) partnerTrail.length = partnerTrail.indexOf(n);
      else partnerTrail.push(selected);
      showDetail(n);
      break;
    case 'pair-back':
      if (partnerTrail.length) showDetail(partnerTrail.pop()!);
      break;
    case 'detail':
      partnerTrail.length = 0;
      showDetail(n);
      break;
    case 'forge-result':
    case 'forge-deck':
    case 'forge-max':
    case 'upgrade': {
      const post = a === 'forge-result', all = post || a === 'forge-deck';
      const report = post ? result() : undefined;
      if (post) {
        if (!report || modalType !== 'result' || !forgeOffered.has(report) || !promotionCount(report)) break;
      } else if (battle || chess || (all ? tab !== 'deck' : modalType !== 'details' || selected !== n)) break;
      const changes = store.forge(all ? store.deck : [n], a === 'upgrade');
      if (!changes.length) break;
      if (report) forged.add(report);
      const sum = store.deck.reduce((total, id) => total + store.level(id), 0);
      metrics.forge(post ? 'result' : all ? 'deck' : a === 'upgrade' ? 'upgrade' : 'max', changes.length, sum);
      sound.play('siege',.26,0,.01);sound.play('reward',.4,0,0,.115);sound.play('open',.19,0,0,.26);
      if (!report) {
        render();
        if (!all) showDetail(n);
      }
      document.querySelector('.forge-toast')?.remove();
      const receipt=document.createElement('div');
      receipt.className='forge-toast';
      receipt.setAttribute('role','status');
      const cost=changes.reduce((sum,c)=>sum+c.cost,0);
      if(all)receipt.textContent=changes.length+' 张强化完成 · 消耗 '+cost+' 碎片';
      if (report) {
        receipt.className='promotion-done';
        const stats = document.createElement('span');
        const hp = changes.reduce((n,c) => n + c.hp, 0);
        const atk = changes.reduce((n,c) => n + c.atk, 0);
        stats.textContent = '全队合计　生命 +' + hp + '　攻击 +' + atk;
        receipt.append(stats);
        overlay.querySelector('.promotion,.rival-forge')!.replaceWith(receipt);
        overlay.querySelector('.rival-power .forge-copy')?.remove();
        if (!store.affordableTalent && !store.upgradableInDeck)
          overlay.querySelector('[data-action="rival-bounty"]')?.classList.add('primary');
        overlay.querySelector('.drops-grid')!.innerHTML = rewardDrops(report, store).join('');
        overlay.querySelector<HTMLButtonElement>('[data-action=again]')?.focus({preventScroll:true});
        break;
      }
      for (const c of changes) {
        const row=document.createElement('span');
        row.textContent=UNITS[c.id].name+'  Lv.'+c.from+' → '+c.to+'　生命 +'+c.hp+'　攻击 +'+c.atk;
        receipt.append(row);
      }
      document.body.append(receipt);
      window.setTimeout(()=>receipt.remove(),all?3200:2200);
      break;
    }
    case 'equip':
      swapId = n;
      modal(swapMenu(store, n));
      break;
    case 'swap':
      if (store.equip(swapId, n)) {
        cycleUndo = undefined;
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
    case 'learn-first':
    case 'learn': {
      const first = data.firstStep === 'talent' && heroId === store.commander.id;
      if (a === 'learn-first' && (!first || tab !== 'talents')) break;
      if (store.learn(heroId, n)) {
        if (first && !store.stage2Ready)
          toast(`${store.commander.name} · ${tree(heroId)[n].name}已点亮，${tree(heroId)[n].desc}。顶部可切换阵营`);
        if (first && store.stage2Ready) metrics.talent('learned');
        sound.play('magic');
        render();
        const card = first && store.stage2Ready && root.querySelector('.stage2-ready');
        if (card) {
          root.querySelector('.branches')?.scrollIntoView({ block: 'start', behavior: 'instant' });
          card.querySelector<HTMLElement>('.primary')?.focus({ preventScroll: true });
          metrics.talent('shown');
        }
      }
      break;
    }
    case 'shards':
    case 'redeem':
    case 'talent-pack': {
      const quantity = Number(btn.dataset.qty ?? 1);
      const before = data.arenaPoints;
      if (store.redeem(a === 'shards' ? 'shards' : a === 'redeem' ? 'card' : 'talent', n, quantity)) {
        sound.coins();
        render();
        if (modalType === 'details') showDetail(n);
        const grant = a === 'shards' ? UNITS[n].name + '碎片 +' + 15 * quantity : '天赋点 +' + 6 * quantity;
        toast(a === 'redeem' ? UNITS[n].name + ' 已加入军团' : grant + ' · 消耗 ' + (before - data.arenaPoints) + ' 竞技点');
      } else toast('未能兑换，请检查余额和卡牌状态');
      break;
    }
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
      if (click.detail === 0) battle?.action(a, n);
      break;
    default:
      battle?.action(a, n);
  }
}
document.addEventListener('pointerdown', (e) => {
  const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-action]');
  if (!btn || btn.disabled) return;
  triggerTactilePulse();
  sound.ui(btn.dataset.action!);
});
document.addEventListener('click', (e) => {
  const el = e.target as HTMLElement,
    btn = el.closest<HTMLButtonElement>('button[data-action]');
  if (btn && !btn.disabled) action(btn, e);
  else if (el.classList.contains('scrim') && modalType !== 'result') dismissModal();
});
document.addEventListener('change', (e) => {
  if (e.target instanceof HTMLSelectElement && e.target.id === 'hero') {
    heroId = Number(e.target.value);
    render();
  }
});
document.addEventListener('keydown', (e) => {
  if (gallery?.keydown(e)) return;
  if (e.key === 'Escape' && modalType !== 'result') dismissModal();
  if (
    modalType === 'showcase' &&
    !overlay.querySelector('.practice-card') &&
    ['ArrowLeft', 'ArrowRight'].includes(e.key)
  ) {
    e.preventDefault();
    if (e.repeat) return;
    const i = heroes.indexOf(Number(overlay.querySelector<HTMLElement>('.showcase-body')!.dataset.hero));
    showStage(heroes[(i + (e.key === 'ArrowRight' ? 1 : 3)) % 4]);
    return;
  }

});
window.addEventListener('storage', e => {
  if(isMetricsKey(e.key)) return;
  if (!store.watching && !battle && !chess) {
    store.refresh();
    if (!store.introduced && data.firstStep !== 'choose') inHall = false;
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
        rapid: s.rapid,
        sigils: s.sigils
          ? {
              round: s.sigils.round,
              next: s.sigils.next,
              until: s.sigils.until,
              pair: s.sigils.pair,
              claimed: s.sigils.claimed,
              counts: s.sigils.counts,
            }
          : undefined,
        banners: s.hasBanners ? s.banners : undefined,
        hand: s.queue.slice(0, 4),
        variant:s.matchVariant,
        opening:[s.deck,s.enemy.deck],
        commander:s.enemy.rival?.leader,
        next: s.queue[4],
        crowns: s.crowns,
        usedSkyArrowThisMatch: s.usedSkyArrowThisMatch,
        itemUsed: s.itemUsed,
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
    firstStep: data.firstStep,
    canSwitch: store.canSwitch,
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
    audio: sound.snapshot(),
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
const faction = params.get('faction');
if (
  (faction === 'horde' || faction === 'alliance') &&
  (store.canSwitch || data.firstStep === 'choose' || faction === store.faction)
)
  store.switchFaction(faction);
else if (params.get('autostart') === '1') store.switchFaction(store.faction);
heroId = store.deck[0];
metrics.init(()=>modalType||(battle?'field':chess?'chess':inHall||!data.factionChosen?'hall':['red','deck','ready'].includes(data.firstStep)?'intro-'+data.firstStep:tab),
 ()=>data.factionChosen?store.faction:'');
render();
if (params.get('autostart') === '1')
  startBattle({
    mode: params.get('mode') as BattleMode,
    stage: Number(params.get('stage') || 1),
    arenaId: params.has('arena') ? findArena(params.get('arena')!).id : undefined,
  });
if (params.has('showcase')) showStage(Number(params.get('showcase')));
else if (params.has('motion') && !battle && !chess) {
  const key = Number(params.get('motion'));
  if ([1136, 1144, 1145, 1244].includes(key)) showStudy(key - 1000, [key - 1000]);
  else showStudy(key);
}
let shownDay=store.bountyDate();
setInterval(() => {
  const next=store.bountyDate(), changed=next!==shownDay;
  shownDay=next;
  if ((store.daily()||changed) && !battle && !chess){
    render();
    if(modalType==='bounties')modal(bountyPanel(store),'bounties');
  }
}, 1000);
const cover = new Image();
cover.src =
  data.factionChosen && !inHall
    ? './assets/ui/' + (mapIndex ? ARENAS[mapIndex].id : 'twin-bridges') + '.webp'
    : './assets/ui/commanders-' + (matchMedia('(max-aspect-ratio: 1/1)').matches ? 'tall' : 'wide') + '.webp?v=26';
Promise.race([cover.decode().catch(() => {}), new Promise((done) => setTimeout(done, 2600))]).then(() => {
  reportBootProgress(100, '准备就绪');
  dismissBootSplash();
  mountPageArt();
});

// Delegate to the root since both a deck edit and a play replace the hand.
let tilted: HTMLElement | undefined;
const motionAllowed = matchMedia('(prefers-reduced-motion:no-preference)');
function clearTilt() {
  if (!tilted) return;
  for(const property of ['--tilt-x','--tilt-y','--raise','--foil-x','--foil-y','--shift-x','--shift-y'])
    tilted.style.removeProperty(property);
  tilted.removeAttribute('data-lit');
  tilted = undefined;
}
function lightCard(e:PointerEvent){
  if(!motionAllowed.matches || !e.isPrimary)return clearTilt();
  const card=(e.target as Element).closest<HTMLElement>('button.hs-card:not(.ghost):not(.locked)');
  if(card!==tilted)clearTilt();
  if(!card)return;
  const r=card.getBoundingClientRect();
  const x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
  if(Math.min(x,y)<0||Math.max(x,y)>1)return clearTilt();
  tilted=card;
  const style=card.style;
  style.setProperty('--tilt-x',(x-0.5)*16+'deg');
  style.setProperty('--tilt-y',(0.5-y)*14+'deg');
  if(!card.closest('.hand'))style.setProperty('--raise','-4px');
  card.dataset.lit='';
  style.setProperty('--foil-x',100*x+'%');
  style.setProperty('--foil-y',100*y+'%');
  style.setProperty('--shift-x',(x-0.5)*5+'%');
  style.setProperty('--shift-y',(y-0.5)*4+'%');
}
root.addEventListener('pointermove', e=>{ if(!e.buttons || !e.target || !(e.target as Element).closest('.hand'))lightCard(e);else clearTilt() },{passive:true});
root.addEventListener('pointerdown', lightCard, {passive:true});
root.addEventListener('pointerleave', clearTilt);
window.addEventListener('pointerup',clearTilt);
window.addEventListener('pointercancel',clearTilt);
window.addEventListener('blur',clearTilt);
motionAllowed.addEventListener?.('change',clearTilt);

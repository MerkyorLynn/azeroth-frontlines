import type { ChallengeSelection } from './engine/ChampionDuel';
import { PvpBeacon } from './ui/PvpBeacon';
import { dialogHost } from './ui/DialogHost';
import { bindInput } from './ui/AppInput';
import { launchRoute, clearHallLink, playable } from './ui/Launch';
import { duty } from './data/veteran';
import { championIndex } from './data/champions';
import { dispatchPanel, dispatchUpdate } from './ui/Dispatch';
import { canAdopt, decodeSave, embedded, encodeSave, progressSummary, takeCarry } from './platform/saveTransfer';
import { createReleaseWatcher } from './platform/releaseCheck';
import { giftOptions } from './ui/Veteran';
import { dailyBounty, tacticalPreview, TIERS } from './data/rivals';
import {metrics,privacyEntry,privacyPanel,isMetricsKey} from './platform/analytics';
import './styles/insights.css';
import './styles/main.css';
import './styles/frontlines.css';
import './styles/first-battle.css';
import './styles/mythic.css';
import './styles/cards.css';
import './styles/landing.css';
import './styles/legacy.css';
import './styles/progression.css';
import './styles/bonds.css';
import './styles/bond-art.css';
import './styles/first-command.css';
import { isBondHero } from './ui/BondArt';
import { applyBond, undoBond, resultBondGuide, allowedBond, bondStage } from './ui/BondLineup';
import { bountyBridge, bountyPanel, offerRecovery, rivalSettlement } from './ui/Rivals';
import { art, epochStyle, hasOrigin, hasWinter, isWinterEquipped, markWinterGiftSeen, mountArt,
  setWinterEquipped, skinButton, stopArt, toggleWinterSet } from './ui/Epoch';
import { winterGift, winterPill, winterToggleLabel } from './ui/WinterVeil';
import './styles/winter.css';
import { cardStage, mythicStage, playStage, heroes } from './ui/MythicStage';
import type { GallerySelection, GalleryView } from './ui/Gallery';
import { briefing, talentLesson, firstNode, starterPreview } from './ui/FirstBattle';
import { warmMotion } from './engine/motion';
import { SymphonicAudioEngine } from './audio/SymphonicAudioEngine';
import { ALL_SHEETS, loaded, loadArt, portraits } from './data/sprites';
import { ARENAS, arenaKey, findArena, ladderArena, stageArena, type ArenaId } from './data/arenas';
import { verifyPowerCeiling, tree } from './data/talents';
import { UNITS, ROSTER, archetypes, opposite } from './data/units';
import { CARD_PRICE } from './data/economy';
import { screenX, screenZ, inRiver, clampGroundPositionOutOfRiver } from './engine/geometry';
import { type BattleOptions } from './engine/CombatSim';
import { dismissBootSplash, reportBootProgress } from './platform/minigameAdapter';
import { choices } from './state/DeckPlanner';
import { memoryStore, PlayerStore } from './state/PlayerStore';
import type { BattleMode, BattleSettlementReport, FactionId } from './types';
import { records, reflectPlayback } from './ui/Altar';
import { BattleController } from './ui/BattleController';
import { rewardDrops, settlement, victoryPromotion } from './ui/BattleView';
import { audioIcon, button, heading, shell, tabs, type Tab } from './ui/common';
import { hall, hub, skyline, supplyUpdate } from './ui/Expedition';
import './styles/expedition.css';
import './styles/veteran.css';
import './styles/dispatch.css';
import { detail, lineup, swapMenu, matrix, honorShop } from './ui/Lineup';
import { talents } from './ui/Stronghold';
import { verifyIntegration } from './qa/regression';

const carry = takeCarry();
let receiving = carry !== null;
const root = document.querySelector<HTMLElement>('#app')!;
const store = new PlayerStore(),
  data = store.data;
const route = launchRoute(store, receiving ? '' : location.search);
let { rapid, inHall } = route;
const sound = new SymphonicAudioEngine(data.muted, data.factionChosen && !inHall ? 0 : 8);
function syncSoundButton() {
  const button = root.querySelector<HTMLButtonElement>('button.sound[data-action="mute"]');
  if (!button) return;
  const paused = sound.playingIndex < 0;
  const label = paused ? '开启声音' : '关闭声音';
  button.title = label;
  if (button.getAttribute('aria-label') !== label) {
    button.setAttribute('aria-label', label);
    button.innerHTML = audioIcon(paused);
  }
}
sound.onPlayback = (playing) => {
  reflectPlayback(root, playing);
  syncSoundButton();
};
const dialogs = dialogHost(root);
const { overlay } = dialogs;
const message = document.createElement('div');
message.id = 'message';
message.setAttribute('role', 'status');
document.body.append(message);
let tab: Tab = 'battle',
  rarity = 0,
  mapIndex = ARENAS.indexOf(ladderArena(store.army.rating));
let cycleUndo: { before:number[]; after:string; faction:FactionId } | undefined;
function cycleAvailable() {
  return cycleUndo?.faction === store.faction && cycleUndo.after === store.deck.join(',');
}
let swapId = 0,
  heroId = store.deck[0],
  selected = 0;
let battle: BattleController | undefined,
  pending: BattleOptions = {};
let rematch: ChallengeSelection|undefined;
let messageTimer = 0;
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
let savedResult: { panel: Element; button: HTMLButtonElement; scroll: HTMLElement; top: number } | undefined;
let mvpObserver: IntersectionObserver | undefined;
const exposed = new WeakSet<BattleSettlementReport>();
function trackMvp(r: BattleSettlementReport) {
  mvpObserver?.disconnect();
  mvpObserver = undefined;
  const row = overlay.querySelector<HTMLElement>('[data-mvp]');
  if (!row || exposed.has(r) || typeof IntersectionObserver === 'undefined') return;
  mvpObserver = new IntersectionObserver((entries, watcher) => {
    if (!row.isConnected || result() !== r || exposed.has(r) ||
        !entries.some(e => e.intersectionRatio >= .75)) return;
    exposed.add(r);
    metrics.resultBridge('mvp', Number(row.dataset.mvp));
    watcher.disconnect();
  }, { threshold: .75 });
  mvpObserver.observe(row);
}
async function openGallery(id: number, resume = false, bondName?: string, winter = false) {
  if ((battle && !savedResult) || (UNITS[id]?.rarity !== 5 && !isBondHero(id))) return;
  if (!resume) {
    if (!winter || !viewed) fromDetail = dialogs.kind === 'details' ? id : 0;
    viewed = undefined;
  }
  modal('<span role="status">正在展开原画…</span>', 'gallery');
  const host = overlay.querySelector<HTMLElement>('.modal.gallery')!;
  try {
    const { open } = await import('./ui/Gallery');
    if (!host.isConnected) return;
    gallery = open(host, id, store, { resume: resume ? viewed : undefined, fromResult: !!savedResult,
      bondName, form: winter ? 'winter' : undefined });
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
let previewFromTalents = false;
const partnerTrail: number[] = [];
function dismissModal() {
  if ((dialogs.kind === 'gallery' || dialogs.kind === 'dispatch') && savedResult && result()) {
    // Keep the same DOM tree, including details, upgrades and reward state.
    const { panel, button, scroll, top } = savedResult;
    savedResult = viewed = undefined;
    modal('', 'result');
    overlay.replaceChildren(panel);
    resultNetwork(result()!);
    scroll.scrollTop = top;
    button.focus({ preventScroll: true });
    if (button.dataset.action === 'result-art') metrics.resultBridge('back', Number(button.dataset.value));
    trackMvp(result()!);
    return;
  }
  if (dialogs.kind === 'winter-gift' && viewed) {
    void openGallery(viewed.id, true).then(() =>
      overlay.querySelector<HTMLButtonElement>('.art-tools .winter-pill')?.focus({ preventScroll: true }));
    return;
  }
  if (dialogs.kind === 'showcase' && viewed) {
    void openGallery(viewed.id, true);
    return;
  }
  if (dialogs.kind === 'showcase' && (previewFromHall || previewFromTalents || overlay.querySelector('[data-example]'))) closeModal();
  else if (dialogs.kind === 'showcase' && overlay.querySelector('.practice-card')) showDetail(selected);
  else if (dialogs.kind === 'details' && partnerTrail.length) showDetail(partnerTrail.pop()!);
  else if (dialogs.kind === 'showcase')
    { const hero=Number(overlay.querySelector<HTMLElement>('.showcase-body')!.dataset.hero);
      void openGallery(hero, true); }
  else if (dialogs.kind === 'gallery' && fromDetail) {
    viewed = undefined;
    showDetail(fromDetail);
    overlay.querySelector<HTMLButtonElement>('.bond-portrait-open,.era-gallery')?.focus();
  }
  else closeModal();
}
function closeModal() {
  pendingImport = undefined;
  savedResult = undefined;
  mvpObserver?.disconnect();
  mvpObserver = undefined;
  endStudy();
  releaseGallery();
  viewed = undefined;
  partnerTrail.length = 0;
  previewFromTalents = false;
  dialogs.close();
  queueMicrotask(()=>beacon.refresh());
  queueMicrotask(mountPageArt);
}
function modal(content: string, type = 'normal') {
  endStudy();
  releaseGallery();
  dialogs.show(content, type);
  queueMicrotask(()=>beacon.refresh());
}
const discovered = new Set<string>();
function mountPageArt() {
  if((net&&!net.background)||netOpening)return;
  if (battle || dialogs.kind || inHall || !data.factionChosen) return;
  const stage = root.querySelector<HTMLElement>('[data-epoch-stage]');
  const id = Number(stage?.dataset.epochStage);
  if (stage && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    void mountArt(stage, id, isWinterEquipped(id) ? 'winter' : data.origins.includes(id) ? 'origin' : 'present');
  else stopArt();
  const toggle = root.querySelector<HTMLElement>('.muster-leader .epoch-switch, .forge-bar .epoch-switch');
  if (!toggle) return;
  const surface = toggle.closest('.forge-bar') ? 'deck' : 'muster';
  if (!discovered.has(surface)) {
    discovered.add(surface);
    toggle.classList.add('discover-era');
  }
}
// Keep the page and its dialog trigger mounted when a portrait changes.
function refreshPortraits() {
  epochStyle(store);
  const id = store.commander.id, origin = data.origins.includes(id);
  const toggle = root.querySelector<HTMLElement>('.muster-leader .epoch-switch, .forge-bar .epoch-switch');
  if (toggle) toggle.outerHTML = skinButton(id, origin);
  const plate = root.querySelector<HTMLElement>('.muster-portrait');
  if (plate) plate.style.backgroundImage = 'url("' + new URL(art(id, origin), document.baseURI).href + '")';
  gallery?.refreshEquip();
}
function showDispatch() {
  store.markDispatchSeen();
  if (data.bounties[store.bountyDate()]) root.querySelector('.dispatch-entry')?.classList.remove('unread');
  modal(dispatchPanel(store, updateReady && releaseIdle(), !!savedResult), 'dispatch');
}
function autoDispatch() {
  if (receiving) return;
  if (!battle && !inHall && data.factionChosen && tab === 'battle' && !dialogs.kind &&
      !net && !netOpening && !route.battle && route.showcase === null && route.motion === null &&
      !netLink.has('room') && !netLink.has('replay') && store.shouldAutoDispatch()) showDispatch();
}
function render(reset = false, receipt = '') {
  queueMicrotask(()=>{net?.placeFlag();beacon.refresh();syncSoundButton()});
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
      ? lineup(store, rarity, cycleAvailable())
      : tab === 'talents'
        ? talents(store, heroId)
        : tab === 'honorShop'
          ? honorShop(store, rarity)
          : tab === 'records'
            ? records(store)
            : hub(store, rapid, updateReady && releaseIdle());
  root.innerHTML = shell(store, tab, body, tab === 'battle' && store.pastIntro ? winterPill() : '');
  if (tab === 'battle' && battleArtStarted) warmMotion(store.deck,store.data.origins);
  if (tab === 'records') {
    reflectPlayback(root,sound.playingIndex);
    root.querySelector('.content')?.insertAdjacentHTML('afterbegin',privacyEntry());
  }
  scrollPane().scrollTop = scroll;
  autoDispatch();
}
function leaveBattle() {
  document.querySelector('.forge-toast')?.remove();
  metrics.leave();
  inHall = false;
  message.classList.remove('show');
  battle?.destroy();
  battle = undefined;
  rematch = undefined;
  closeModal();
}
function go(t: Tab) {
  leaveBattle();
  tab = t;
  rarity = 0;
  const tabTrack = t === 'talents' ? 2 : t === 'honorShop' ? 7 : t === 'records' ? 1 : 0;
  sound.playTrack(tabTrack);
  render(true);
}
function switchFaction(f: FactionId) {
  if (f !== 'horde' && f !== 'alliance') return;
  leaveBattle();
  sound.playTrack(0);
  const gifted = store.switchFaction(f);
  syncLineup();
  render(true);
  if (gifted) toast(`首日${store.theme.name}王牌【${gifted.name}】已赠予入列！`);
}
const result = () => battle?.sim.result;
// Local lineup changes may repaint the same settlement.
const catchUpMessage = '羁绊编队已上阵 · 补发三位核心名将各 +15 碎片';
const learned = new WeakMap<BattleSettlementReport, string>();
const forgeOffered = new WeakSet<BattleSettlementReport>();
const forged = new WeakMap<BattleSettlementReport, HTMLElement>();
function promotionCount(r: BattleSettlementReport) {
  if(forged.has(r))return 0;
  if(!r.victory)return offerRecovery(r) ? store.upgradableInDeck : 0;
  const count = store.upgradableInDeck;
  if (r.mode === 'campaign' && r.stageNumber <= 2) return count;
  return count >= 2 ? count : 0;
}
function recordForgeOffer(r: BattleSettlementReport, available: number) {
  if (available && !forgeOffered.has(r)) {
    forgeOffered.add(r);
    metrics.forgeOffer(available);
  }
}
// A lineup change is not a second settlement. Preserve the player's
// reward, expanded details and any already-completed promotion receipt.
// Keep a single equip action. On a retry it belongs beside the other remedies.
function placeRecovery(r: BattleSettlementReport) {
  const tools = overlay.querySelector('.bond-guide .bond-tools');
  if (tools) {
    if (overlay.querySelector('.promotion,.rival-forge')) tools.querySelector('.bond-forge')?.remove();
    if (overlay.querySelector('.rival-links [data-action=rival-talents]')) tools.querySelector('.bond-talent')?.remove();
    if (!tools.childElementCount) tools.remove();
  }
  if (r.mode !== 'campaign' || r.stageNumber !== 2 || r.victory) return;
  const links = overlay.querySelector('.rival-links');
  if (!links) return;
  links.querySelector('.restore-core')?.remove();
  const equip = overlay.querySelector<HTMLButtonElement>('.starter-guide .restore-core');
  if (!equip || equip.disabled) return;
  equip.textContent = '✦ 一键启用主力羁绊';
  links.insertBefore(equip,links.querySelector('[data-action=rival-deck]'));
}
function refreshResultBond(panel: HTMLElement, r: BattleSettlementReport) {
  const overview = panel.closest<HTMLElement>('.outcome-overview')!;
  if (!forged.has(r)) {
    const available = promotionCount(r);
    if (r.victory) {
      overview.querySelector('.promotion')?.remove();
      if (available) panel.insertAdjacentHTML('afterend',victoryPromotion(available));
    } else {
      const advice = overview.querySelector('.rival-advice');
      if (advice) advice.outerHTML = rivalSettlement(r, store, available).html;
    }
    recordForgeOffer(r,available);
  }
  const lesson = overview.querySelector('.command-lesson');
  if (lesson) lesson.outerHTML = talentLesson(store,learned.get(r));
  panel.outerHTML = resultBondGuide(store,r);
  placeRecovery(r);
}
function finish(r: BattleSettlementReport) {
  message.classList.remove('show');
  const lesson = (data.firstStep === 'talent' || learned.has(r)) && r.mode === 'campaign' && r.stageNumber === 1;
  metrics.finish(r, lesson && r.victory && data.stage2Lesson === r.playerFaction);
  const available = promotionCount(r);
  modal(settlement(r, lesson && !offerRecovery(r) ? talentLesson(store, learned.get(r)) : '', store, available), 'result');
  resultNetwork(r);
  placeRecovery(r);
  const receipt = forged.get(r);
  if (receipt && r.victory) {
    const overview = overlay.querySelector('.outcome-overview')!;
    overview.append(receipt);
  }
  recordForgeOffer(r,available);
  trackMvp(r);
}
function resultNetwork(r:BattleSettlementReport){
  const actions=overlay.querySelector('.outcome > .actions');
  if(!actions)return;
  actions.parentElement!.querySelectorAll('.net-answer,.net-icebreaker,.net-flag-status').forEach(el=>el.remove());
  if(net?.background){
    actions.insertAdjacentHTML('beforebegin',`<div class="net-flag-status">
      <span>● 求战旗已挂起<small>继续单机，匹配成功自动切入</small></span>
      <button type="button" data-action="withdraw-flag">撤旗</button></div>`);
    return;
  }
  const campaign=r.mode==='campaign';
  if(campaign&&(r.stageNumber<2||(r.stageNumber===2&&!r.victory)))return;
  actions.insertAdjacentHTML('beforebegin',
    '<button type="button" class="net-answer" data-action="network" data-value="match" data-pvp="match-now" hidden></button>');
  const next=campaign?(r.victory?'下一关':'本关'):'下一局';
  actions.insertAdjacentHTML('beforebegin',`<div class="net-icebreaker" hidden>
    <button type="button" data-action="network" data-pvp="queue-next" title="匹配成功时自动切入真人对决，未结束的单机局不计负并返还用箭">⚔ 挂旗求战 · 边打${next}</button>
    <button type="button" data-action="network" data-pvp="friend-now" data-value="create">好友约战 ↗</button></div>`);
}
function startBattle(opts: BattleOptions = {}, source?: 'talent', selection?:ChallengeSelection) {
  if (opts.mode != null && !playable(opts.mode)) return;
  if((net&&!net.background)||netOpening)return;
  beacon.stop();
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
  pending = { ...opts, rapid:opts.rapid ?? rapid, stage, mode, arenaId: opts.arenaId ?? (mode==='practice'||mode==='arena' ? tacticalPreview(store,mode==='practice').arena.id : undefined) };
  tab = 'battle';
  rematch=selection;
  const challenge=selection?.create(store,selection.index);
  battle = new BattleController(root,store,pending,sound,report=>{
    if(challenge) {
      if(report.victory)store.clearChampion(challenge.index);
      report.stageTitle='巅峰守擂台 · '+challenge.name+(report.victory?' · 已破擂':'');
    }
    finish(report);
  },toast,challenge);
  if(challenge) toast('巅峰守擂台 · '+challenge.name+' · Lv.9 满天赋');
  net?.placeFlag();
  const sim=battle.sim;
  if(sim.enemy.rival){
    const rival=sim.enemy.rival;
    toast('敌军情报 · '+UNITS[rival.leader].name+' · '+rival.warning);
  }
  metrics.begin(sim.rapid?'rapid':sim.sigils?'sigils':sim.hasBanners?'banners':sim.boss?'boss':mode,sim.arena.id,stage,sim);
  if (mode === 'campaign' && stage === 2 && store.endStage2Coach())
    metrics.talent('joined', source === 'talent' ? 'direct' : 'other');
}
// The field guide is large and never needed on the welcome screen. A closed
// or replaced loading dialog invalidates the pending continuation.
let guide: typeof import('./data/fieldGuide').fieldGuide | undefined;
async function loadGuide(resume: () => void) {
  modal('<span role="status">正在载入战术手册…</span>', 'loading');
  const token = overlay.firstElementChild!;
  try {
    guide = (await import('./data/fieldGuide')).fieldGuide;
  } catch {
    if (token.isConnected) { closeModal(); toast('手册载入失败，请重新打开'); }
    return;
  }
  if (token.isConnected && !battle) resume();
}
function showStage(id: number, fromHall = false) {
  if (battle || !UNITS[id]) return;
  // Changing heroes keeps the original return path, even on a fresh deep link.
  if (dialogs.kind !== 'showcase') {
    previewFromHall = fromHall;
    previewFromTalents = !dialogs.kind && tab === 'talents';
  }
  if (dialogs.kind !== 'gallery' && dialogs.kind !== 'showcase') {
    viewed = undefined;
    fromDetail = 0;
  }
  metrics.preview(id);
  if (!heroes.includes(id)) {
    if (!guide) { void loadGuide(() => mountExample(id)); return; }
    mountExample(id);
    return;
  }
  const enlist = previewFromHall && store.unlockAll && data.firstStep === 'choose' && (id === 136 || id === 244);
  modal(mythicStage(id, enlist, data.origins.includes(id)), 'showcase');
  stopStudy = playStage(overlay, id, sound, undefined, 0, 0, 1, data.origins);
}

// The return route is captured once, before awaiting the guide.
function mountExample(id: number) {
  if (!guide) return;
  const preview = new PlayerStore(undefined, memoryStore(), true);
  preview.switchFaction(UNITS[id].faction);
  modal(cardStage(preview, id, guide, true), 'showcase');
  stopStudy = playStage(overlay, id, sound, preview.faction, 0, 0, 1, data.origins);
}
async function showStudy(id: number, origins = data.origins) {
  if (!UNITS[id] || battle) return;
  modal('<span role="status">正在载入动作…</span>', 'study');
  const host = overlay.querySelector('.modal.study')!;
  let module: typeof import('./ui/Rehearsal');
  try { module = await import('./ui/Rehearsal'); }
  catch {
    host.querySelector('span[role=status]')!.textContent = '动作载入失败，请关闭后重试';
    return;
  }
  if (!host.isConnected || battle) return;
  const { rehearsal, startRehearsal } = module;
  modal(rehearsal(id), 'study');
  stopStudy = startRehearsal(overlay, id, sound, origins);
}
function showDetail(id: number) {
  if (!guide) { void loadGuide(() => showDetail(id)); return; }
  selected = id;
  modal(
    (partnerTrail.length
      ? button('pair-back', '‹ 返回' + UNITS[partnerTrail[partnerTrail.length - 1]].name, 'pair-back')
      : '') + detail(store, id, guide),
    'details',
  );
}
function enterFaction(faction: typeof store.faction) {
  clearHallLink();
  store.beginGuide(faction);
  mapIndex = ARENAS.indexOf(ladderArena(store.army.rating));
  heroId = store.commander.id;
}
function nextBattle(){
  if (pending.mode === 'bounty' && result()?.bounty) {
    const b=result()!.bounty!;
    if(b.date!==store.bountyDate()){
      go('battle');shownDay=store.bountyDate();modal(bountyPanel(store),'bounties');
    } else startBattle({...pending,tier:b.reward&&TIERS[b.tier+1]?b.tier+1:b.tier});
  } else if (pending.mode === 'arena') startBattle({ mode: 'arena' });
  else if (result()?.victory && pending.mode === 'campaign')
    startBattle({ mode: 'campaign', stage: result()!.stageNumber + 1 });
  else startBattle(pending,undefined,rematch);
}
function syncLineup() {
  cycleUndo = undefined;
  rarity = 0;
  heroId = store.deck[0];
  mapIndex = ARENAS.indexOf(ladderArena(store.army.rating));
}
function startDuty(stars: number, dutyId?: number) {
  syncLineup();
  document.documentElement.dataset.faction = store.faction;
  epochStyle(store);
  startBattle({mode:'bounty',stage:1,tier:Math.min(stars,TIERS.length-1),dutyId});
}
function rememberResult(button: HTMLButtonElement) {
  const scroll = button.closest<HTMLElement>('.outcome-scroll')!;
  savedResult = { panel: overlay.firstElementChild!, button, scroll, top: scroll.scrollTop };
  mvpObserver?.disconnect();
}
function nudgeSortie() {
  const button = root.querySelector<HTMLElement>('[data-action=guide-sortie]');
  if (!button) return;
  button.classList.remove('sortie-nudge');
  void button.offsetWidth;
  button.classList.add('sortie-nudge');
}
async function challengeToday(button: HTMLButtonElement) {
  try {
    const { championDuel } = await import('./engine/ChampionDuel');
    if (!button.isConnected || netOpening || (net && !net.background)) return;
    startBattle({mode:'practice'}, undefined, {index:championIndex(store.bountyDate()), create:championDuel});
    if (!net && navigator.onLine) void network('queue-next');
  } catch {
    toast('守擂台加载失败，请稍后再试');
  }
}
let pendingImport: PlayerStore['data'] | undefined;
function adoptSave(incoming: PlayerStore['data']) {
  if (!store.adoptTransfer(incoming)) {
    closeModal();
    return toast('存储空间不足，未能导入进度');
  }
  syncLineup();
  if (sound.muted !== data.muted) sound.setMuted(data.muted);
  receiving = true;
  go('battle');
  receiving = false;
  toast('✓ 已同步远征进度');
}
async function receiveSave(code: string, trigger?: HTMLElement) {
  const incoming = await decodeSave(code,store.unlockAll,store.today);
  if (trigger && (!trigger.isConnected || dialogs.kind || battle || net || netOpening)) return;
  if (!incoming) return toast('存档码无效或不完整，已保留本机存档');
  store.refresh();
  if (canAdopt(data,incoming)) return adoptSave(incoming);
  pendingImport = incoming;
  modal(`<h2>选择要保留的远征进度</h2>
    <section><h3>当前设备存档</h3><p>${progressSummary(data)}</p></section>
    <section><h3>携入存档</h3><p>${progressSummary(incoming)}</p></section>
    <p>导入会替换本机的两个阵营，无法撤销。</p>
    <div>${button('keep-save','保留本机存档')}${button('confirm-import','确认导入覆盖','primary')}</div>`, 'save-confirm');
}
async function exportSave(trigger: HTMLElement, popout: boolean) {
  store.save();
  const code = await encodeSave(data);
  if (!trigger.isConnected) return;
  if (!code) return toast('无法生成完整迁移码，请换用支持压缩的浏览器');
  if (popout) {
    const url = new URL('./',location.href);
    url.hash = 'carry=' + code;
    try { window.open(url.href,'_blank','noopener'); }
    catch { toast('无法打开新窗口，请在战报页复制存档码'); }
    return;
  }
  const field = root.querySelector<HTMLTextAreaElement>('#save-code')!;
  field.value = code;
  try {
    await navigator.clipboard.writeText(code);
    toast('✓ 已复制存档迁移码');
  } catch {
    if (!field.isConnected) return;
    field.focus();
    field.select();
    toast('已选中存档码，请手动复制');
  }
}
document.addEventListener('fullscreenchange', () => {
  const label = document.fullscreenElement ? '退出全屏' : '全屏';
  for (const button of root.querySelectorAll<HTMLButtonElement>('.fullscreen')) {
    button.setAttribute('aria-label',label);
    button.title = label;
  }
});
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { toast('当前窗口不支持全屏'); }
}
function action(btn: HTMLButtonElement, click: MouseEvent) {
  const a = btn.dataset.action!,
    value = btn.dataset.value ?? '',
    n = Number(value);
  if (store.watching) return;
  if (gallery && a.startsWith('art-')) return gallery.select(a, value);
  if (a === 'winter-gift') {
    const entry = gallery || dialogs.kind === 'dispatch'
      ? overlay.contains(btn) : !dialogs.kind && data.factionChosen && root.contains(btn);
    if (!entry || battle || savedResult || !click.isTrusted) return;
    markWinterGiftSeen();
    root.querySelector('.winter-pill')?.classList.remove('unread');
    modal(winterGift(), 'winter-gift');
    return;
  }
  if (dialogs.kind === 'winter-gift') {
    if (!overlay.contains(btn)) return;
    if (a === 'winter-open' && hasWinter(n)) void openGallery(n, false, undefined, true);
    else if (a === 'winter-equip-all') {
      toggleWinterSet();
      refreshPortraits();
      btn.textContent = winterToggleLabel();
    } else if (a === 'close') dismissModal();
    return;
  }
  if (a === 'epoch' && btn.dataset.era === 'winter') {
    if (!battle && gallery && overlay.contains(btn) && hasWinter(n)) {
      setWinterEquipped(n, true);
      refreshPortraits();
    }
    return;
  }
  store.daily();
  switch (a) {
    case 'fullscreen':
      void toggleFullscreen();
      break;
    case 'popout-carry':
    case 'export-save':
      if (root.contains(btn) && (a === 'export-save' || embedded())) void exportSave(btn,a === 'popout-carry');
      break;
    case 'import-save':
      if (net || netOpening) return toast('请先退出联机或撤旗');
      void receiveSave(root.querySelector<HTMLTextAreaElement>('#save-code')!.value.trim(),btn);
      break;
    case 'keep-save':
      if (dialogs.kind === 'save-confirm') closeModal();
      break;
    case 'confirm-import':
      if (dialogs.kind === 'save-confirm' && pendingImport && overlay.contains(btn)) adoptSave(pendingImport);
      break;
    case 'reload-update':
      if (click.isTrusted && updateReady && releaseIdle()) {
        store.save();
        location.reload();
      }
      break;
    case 'dispatch':
      if (dialogs.kind === 'result' && result() && overlay.contains(btn)) rememberResult(btn);
      else if (battle || dialogs.kind || !root.contains(btn)) break;
      showDispatch();
      break;
    case 'dispatch-close':
      if (dialogs.kind === 'dispatch') dismissModal();
      break;
    case 'dispatch-switch':
    case 'dispatch-switch-leap':
    case 'dispatch-duty':
    case 'dispatch-champion': {
      const fromShop = tab === 'honorShop' && !battle && !dialogs.kind && root.contains(btn) &&
        btn.closest('.cross-supply-banner') && (a === 'dispatch-switch' || a === 'dispatch-switch-leap');
      const fromDialog = overlay.contains(btn) && (dialogs.kind === 'dispatch' || dialogs.kind === 'result');
      if ((!fromShop && !fromDialog) || netOpening || (net && !net.background)) break;
      store.refresh();
      if (a === 'dispatch-switch') {
        if (store.canSwitch) switchFaction(opposite(store.faction));
      } else if (a === 'dispatch-switch-leap') {
        const notice = store.switchAndLeap();
        if (notice) {
          syncLineup();
          go(fromShop ? 'honorShop' : 'battle');
          toast(notice);
        }
      } else if (a === 'dispatch-champion') {
        void challengeToday(btn);
      } else {
        const today = dailyBounty(store), ids = duty(today.date);
        if (today.date === value && ids.length === 1 && store.prepareDutyLoan(ids[0], today.date)) {
          startDuty(today.stars, ids[0]);
        } else {
          if (battle) go('battle');
          shownDay = today.date;
          modal(bountyPanel(store), 'bounties');
        }
      }
      break;
    }
    case 'withdraw-flag':
      if(dialogs.kind==='result'&&overlay.contains(btn))net?.cancelBackground();
      break;
    case 'network':
      if(btn.dataset.pvp && btn.dataset.pvp!=='open'){
        if(dialogs.kind!=='result'||!result()||!overlay.contains(btn)||btn.closest('[hidden]')||net||netOpening)return;
        if(btn.dataset.pvp==='queue-next'){
          metrics.pvp('queue-next');
          nextBattle();
          void network('queue-next');
          break;
        }
        go('battle');
      }
      void network(btn.classList.contains('net-demand')?'match':value);
      break;
    case 'epoch': {
      if (battle || !hasWinter(n)) break;
      const winter = isWinterEquipped(n);
      if (winter) setWinterEquipped(n, false);
      const change = btn.dataset.era ? (btn.dataset.era === 'origin') !== data.origins.includes(n) : !winter;
      if (change && hasOrigin(n)) store.toggleOrigin(n);
      else if (!winter) break;
      if (inHall || gallery) refreshPortraits();
      else render();
      if (dialogs.kind === 'details') {
        const top = overlay.querySelector('.details')?.scrollTop ?? 0;
        showDetail(n);
        overlay.querySelector('.details')!.scrollTop = top;
        overlay.querySelector<HTMLButtonElement>('.era-option[aria-pressed=true]')?.focus({preventScroll:true});
      }
      break;
    }
    case 'pace':
      if (store.unlockAll && !battle) {
        rapid = !rapid;
        render();
        nudgeSortie();
        root.querySelector<HTMLButtonElement>('[data-action="pace"]')?.focus({preventScroll:true});
      }
      break;
    case 'privacy': modal(privacyPanel(),'privacy'); break;
    case 'privacy-change': metrics.toggle(); closeModal();render();break;
    case 'card-demo':
      if (!guide || dialogs.kind !== 'details' || n !== selected) break;
      metrics.preview(n);
      modal(cardStage(store, n, guide), 'showcase');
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
    case 'result-art': {
      const r = result();
      if (!r?.victory || dialogs.kind !== 'result' || !overlay.contains(btn)) break;
      if (r.damageStats.some(v => v.key === r.mvpKey && v.unitId === n)) {
        rememberResult(btn);
        void openGallery(n);
      }
      break;
    }
    case 'art-page':
      if (dialogs.kind === 'showcase' && (heroes.includes(n) || isBondHero(n))) {
        if (!viewed && btn.closest('.practice-card:not([data-example])')) fromDetail = n;
        void openGallery(n, true);
      }
      break;
    case 'art-open':
      void openGallery(n, false, btn.dataset.artBond);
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
    case 'starter-bond': {
      const panel = btn.closest<HTMLElement>('.muster-deck');
      if (!battle && panel && root.contains(panel) && store.selectStarterBond(n)) {
        panel.innerHTML = starterPreview(store);
        nudgeSortie();
        panel.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true});
      }
      break;
    }
    case 'preview-sortie':
    case 'guide-sortie': {
      if (!store.unlockAll || battle || (n !== 136 && n !== 244)) break;
      if (a === 'preview-sortie') {
        if (!previewFromHall || dialogs.kind !== 'showcase' || data.firstStep !== 'choose' ||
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
      startBattle({ mode: 'campaign', stage: 1 });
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
      startBattle({ mode: 'campaign', stage: 1 });
      break;
    case 'quick-talent': {
      const r = result();
      const panel = btn.closest<HTMLElement>('.command-lesson');
      if (!r?.victory || dialogs.kind !== 'result' || r.mode !== 'campaign' || r.stageNumber !== 1 ||
          r.playerFaction !== store.faction || !panel || !overlay.contains(panel) || learned.has(r)) break;
      const node = firstNode(store);
      if (!node || node.index !== n || !store.learn(store.commander.id,n)) break;
      learned.set(r,node.name+' · '+node.desc);
      sound.play('magic');
      panel.outerHTML = talentLesson(store,learned.get(r));
      overlay.querySelector<HTMLButtonElement>('[data-action=forge-result],.study-tree')?.focus({preventScroll:true});
      break;
    }
    case 'guide-talents':
      heroId = store.commander.id;
      go('talents');
      root.querySelector<HTMLElement>('.first-upgrade button:not(:disabled)')?.focus({ preventScroll: true });
      break;
    case 'talent-stage2':
      if (!battle && tab === 'talents' && store.stage2Ready)
        startBattle({ mode: 'campaign', stage: 2 }, 'talent');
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
    case 'sigils':
      startBattle({ mode: 'practice', sigils: true });
      break;
    case 'launch':
      startBattle(
        value === 'campaign' && !store.introduced
          ? { mode: 'campaign', stage: 1 }
          : { mode: value as BattleMode },
      );
      break;
    case 'result-bounty':
    case 'rival-bounty': {
      const prior = result();
      if (dialogs.kind !== 'result' || !prior || !overlay.contains(btn)) break;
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
    case 'veteran-leap':
      if (!battle && !dialogs.kind && tab==='battle') {
        const message=store.leapSecondaryFaction();
        if(message){ cycleUndo=undefined; render(); toast(message); }
      }
      break;
    case 'reroll-preview':
      if(!battle && tab==='records') {
        store.rerollTacticalFoe();
        render();
        root.querySelector<HTMLElement>('[data-action=reroll-preview]')?.focus();
      }
      break;
    case 'reroll-next':
      if(dialogs.kind==='result' && result() && (pending.mode==='arena'||pending.mode==='practice')) {
        store.rerollTacticalFoe(battle?.sim.arena.id);
        const next=rematch && {...rematch,index:(rematch.index+1)%6};
        startBattle({mode:pending.mode,sigils:pending.sigils,banners:pending.banners},undefined,next);
      }
      break;
    case 'duty-pick':
    case 'duty-start': {
      if(dialogs.kind!=='bounties'||battle||!overlay.contains(btn))break;
      store.refresh();
      const today=dailyBounty(store);
      if(today.date!==shownDay || a==='duty-pick' || !store.prepareDutyLoan(n,shownDay)) {
        shownDay=today.date;
        modal(bountyPanel(store,n),'bounties');
        overlay.querySelector<HTMLElement>('[data-action=duty-pick][aria-pressed=true]')?.focus();
        break;
      }
      startDuty(today.stars, n);
      break;
    }
    case 'bounties':
      if (!battle) {
        store.refresh();
        shownDay=store.bountyDate();
        modal(bountyPanel(store),'bounties');
      }
      break;
    case 'bounty': {
      if(dialogs.kind!=='bounties'||battle||!Number.isInteger(n)||!TIERS[n])break;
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
      if(dialogs.kind==='result' && offerRecovery(result())) go('deck');
      break;
    case 'bond-talent':
    case 'rival-talents':
      if(a === 'bond-talent' ? !!btn.closest('.bond-tools') && store.pastIntro &&
          (dialogs.kind === 'result' ? overlay.contains(btn) : !battle && !dialogs.kind && root.contains(btn)) :
          dialogs.kind==='result' && offerRecovery(result())) {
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
    case 'again': nextBattle();break;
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
            '<div class="gift-options">' + giftOptions(store) +
            '</div>',
        );
        break;
      }
      toast(store.claimGift(n) || '今日已领取');
      sound.coins();
      closeModal();
      render();
      break;
    case 'rarity':
      rarity = n;
      render();
      break;
    case 'bond-fit':
    case 'bond':
    case 'bond-undo': {
      const panel = btn.matches('.rival-links .restore-core') && overlay.contains(btn)
        ? overlay.querySelector<HTMLElement>('.starter-guide')
        : btn.closest<HTMLElement>('.bond-guide,.bond-rack');
      if (!panel || panel.dataset.faction !== store.faction) break;
      const rack = panel.classList.contains('bond-rack');
      const post = dialogs.kind === 'result';
      const report = post ? result() : undefined;
      const stage = report ? bondStage(report,store) : store.army.stage;
      const choose = a !== 'bond-undo';
      const gifted = store.army.starterBondGranted;
      if (choose && (String(n) !== value || !choices(store)[n])) break;
      if (post) {
        if (rack || !overlay.contains(panel) || !report || report.playerFaction !== store.faction ||
            !stage || !panel.closest('.outcome-overview')) break;
      } else if (dialogs.kind || battle || inHall || !root.contains(panel) ||
          (rack ? tab !== 'deck' : tab !== 'battle' || (!store.pastIntro && stage < 2))) break;
      if (!rack && (Number(panel.dataset.stage) !== stage || !allowedBond(stage, choose ? n : undefined))) break;
      if (!(choose ? applyBond(store,n) : undoBond(store))) break;
      cycleUndo = undefined;
      if (report) refreshResultBond(panel,report);
      else render();
      // The hub already preloads its active deck in render().
      if (report || rack) warmMotion(store.deck,store.data.origins);
      const scope = report ? overlay : root;
      const next = scope.querySelector<HTMLElement>(rack ? '.bond-rack' : '.bond-guide');
      const action = choose ? '.bond-back' : '.restore-core:enabled,summary,.bond-choice:not(:disabled)';
      next?.querySelector<HTMLButtonElement>(action)?.focus({preventScroll:true});
      toast(!gifted && store.army.starterBondGranted ? catchUpMessage : choose ? '羁绊编队已上阵 · 核心英雄同场激活' : '已恢复原卡组');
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
      if (tab !== 'deck' || battle || dialogs.kind || inHall) break;
      cycleUndo = undefined;
      const gifted = store.army.starterBondGranted;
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
      if (!gifted && store.army.starterBondGranted) toast(catchUpMessage);
      break;
    }
    case 'study':
      showStudy(n);
      break;
    case 'guide-pair':
      if (dialogs.kind !== 'details' || !store.army.cards[n]) break;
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
    case 'bond-forge': {
      const report = dialogs.kind === 'result' ? result() : undefined;
      const panel = btn.closest<HTMLElement>('.bond-guide');
      if (!panel || !store.pastIntro || panel.dataset.faction !== store.faction ||
          (report ? !overlay.contains(panel) || report.playerFaction !== store.faction :
           battle || dialogs.kind || tab !== 'battle' || !root.contains(panel))) break;
      const changes = store.forge(store.deck);
      if (!changes.length) break;
      const total = (field:'hp'|'atk') => changes.reduce((sum,c)=>sum+c[field],0);
      metrics.forge(report ? 'result' : 'deck',changes.length,store.deck.reduce((n,id)=>n+store.level(id),0));
      sound.play('reward',.4,0,0,.1);
      if (report) {
        refreshResultBond(panel,report);
        overlay.querySelector('.drops-grid')!.innerHTML = rewardDrops(report,store).join('');
      } else render();
      toast(changes.length+' 张强化完成 · 全队生命 +'+total('hp')+' · 攻击 +'+total('atk'));
      break;
    }
    case 'forge-result':
    case 'forge-deck':
    case 'forge-max':
    case 'upgrade': {
      const post = a === 'forge-result', all = post || a === 'forge-deck';
      const report = post ? result() : undefined;
      if (post) {
        if (!report || dialogs.kind !== 'result' || !forgeOffered.has(report) || !promotionCount(report)) break;
      } else if (battle || (all ? tab !== 'deck' : dialogs.kind !== 'details' || selected !== n)) break;
      const changes = store.forge(all ? store.deck : [n], a === 'upgrade');
      if (!changes.length) break;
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
        forged.set(report,receipt);
        overlay.querySelector('.promotion,.rival-forge')!.replaceWith(receipt);
        overlay.querySelector('.rival-power .forge-copy')?.remove();
        if (!store.affordableTalent && !store.upgradableInDeck)
          overlay.querySelector('[data-action="rival-bounty"]')?.classList.add('primary');
        overlay.querySelector('.drops-grid')!.innerHTML = rewardDrops(report, store).join('');
        overlay.querySelector<HTMLButtonElement>('[data-action=again]')?.focus({preventScroll:true});
        break;
      }
      if (all) receipt.textContent += ' · 全队生命 +'+changes.reduce((n,c)=>n+c.hp,0)+' · 攻击 +'+changes.reduce((n,c)=>n+c.atk,0);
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
        if (dialogs.kind === 'details') showDetail(n);
        const grant = a === 'shards' ? UNITS[n].name + '碎片 +' + 15 * quantity : '天赋点 +' + 6 * quantity;
        toast(a === 'redeem' ? UNITS[n].name + ' 已加入军团' : grant + ' · 消耗 ' + (before - data.arenaPoints) + ' 竞技点');
      } else toast('未能兑换，请检查余额和卡牌状态');
      break;
    }
    case 'card':
      if (click.detail === 0) battle?.action(a, n);
      break;
    default:
      battle?.action(a, n);
  }
}
bindInput(root, {
  ui: name => sound.ui(name),
  action,
  canDismiss: () => !!dialogs.kind && dialogs.kind !== 'result',
  dismissModal,
  selectHero(id) { heroId = id; render(); },
});
document.addEventListener('keydown', (e) => {
  if (gallery?.keydown(e)) return;
  if (dialogs.trapTab(e)) return;
  if (e.key === 'Escape' && dialogs.kind && dialogs.kind !== 'result') {
    e.preventDefault();
    if (!e.repeat) dismissModal();
    return;
  }
  if (
    dialogs.kind === 'showcase' &&
    !overlay.querySelector('.practice-card') &&
    ['ArrowLeft', 'ArrowRight'].includes(e.key)
  ) {
    e.preventDefault();
    if (e.repeat) return;
    const current=Number(overlay.querySelector<HTMLElement>('.showcase-body')!.dataset.hero);
    const i = heroes.indexOf(current);
    showStage(heroes[(i + (e.key === 'ArrowRight' ? 1 : heroes.length-1)) % heroes.length]);
    return;
  }

});
window.addEventListener('storage', e => {
  if(isMetricsKey(e.key)) return;
  if (!store.watching && !battle) {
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
    : null;
  return structuredClone({
    faction: store.faction,
    playerFaction: store.faction,
    unitCounts: { horde: ROSTER.horde.length, alliance: ROSTER.alliance.length },
    currentTab: tab,
    tab,
    deck: store.deck,
    modal: dialogs.kind,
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
let net:import('./ui/PvpLobby').PvpLobby|undefined;
let netOpening=false;
let updateReady = false;
const releaseIdle = () => store.pastIntro && !inHall && data.factionChosen &&
  !battle && !net && !netOpening && (!dialogs.kind || dialogs.kind === 'dispatch');
const watcher = createReleaseWatcher({
  bootAsset: document.querySelector<HTMLScriptElement>('script[type="module"][src*="assets/index-"]')?.getAttribute('src') ?? '',
  bootDay: store.bountyDate(),
  isIdle: releaseIdle,
  onUpdateReady() {
    updateReady = true;
    // Preserve the current nodes, scroll position and keyboard focus.
    root.querySelector('.supplies .dispatch-entry')?.insertAdjacentHTML('beforebegin', supplyUpdate);
    overlay.querySelector('.dispatch > header')?.insertAdjacentHTML('afterend', dispatchUpdate);
  },
});
function checkOnWake() {
  if (!document.hidden) void watcher.maybeCheck(store.bountyDate());
}
document.addEventListener('visibilitychange', checkOnWake);
window.addEventListener('pageshow', checkOnWake);
const beacon=new PvpBeacon(()=>{
  if(net||netOpening)return;
  if(dialogs.kind==='result')return overlay.querySelector<HTMLElement>('[data-pvp=match-now]')??undefined;
  if(!battle&&!dialogs.kind&&tab==='battle')return root.querySelector<HTMLElement>('.hub [data-pvp=open]')??undefined;
});
async function network(initial=''){
  if(net?.background){net.expand();return}
  const flag=initial==='queue-next';
  if(net||netOpening||(battle&&!flag))return;
  netOpening=true;beacon.stop();
  try{
    const {PvpLobby}=await import('./ui/PvpLobby');
    if(battle&&!flag)return;
    if(!flag){closeModal();stopArt()}
    net=new PvpLobby(store,sound,background=>{
      net=undefined;
      if(!background)render();
      else {
        const r=result();if(r&&dialogs.kind==='result')resultNetwork(r);
        beacon.refresh();mountPageArt();
      }
    },initial,(active,matched)=>{
      if(active){
        if(matched&&battle){
          battle.sim.releaseForMatch();
          leaveBattle();
          root.replaceChildren();
          sound.playTrack(0);
        }else closeModal();
        stopArt();
      }
      else mountPageArt();
      beacon.refresh();
    },selection=>startBattle({mode:'practice'},undefined,selection));
    if(flag&&result()&&dialogs.kind==='result')resultNetwork(result()!);
  }catch{toast('暂时无法打开联机，请稍后重试')}
  finally{netOpening=false;beacon.refresh()}
}
const debug = {
  pvp:()=>net?.snapshot(),
  getState,
  switchFaction,
  startBattle,
  go,
  verifyIntegration,
  verifyPowerCeiling,
  tree,
  getRoster: () =>
    Object.values(UNITS).map((u) => {
      const frame = portraits[u.kit];
      return { ...u, sheet: frame.sheet.name, row: frame.row };
    }),
  getArenas: () => structuredClone(ARENAS),
  archetypes: [...archetypes],
  prices: [...CARD_PRICE],
  getDailyAdStatus: () => store.getDailyAdStatus(),
  getHistory: () => structuredClone(data.history),
  setArena: (id: ArenaId) => {
    mapIndex = ARENAS.indexOf(findArena(id));
    if (battle) return battle.switchMap(id);
    render();
  },
  clampGroundPositionOutOfRiver,
  deploy: (slot: number, x: number, z: number) => battle?.deploy(slot, x, z),
  fireSkyArrow: () => {
    const ok = battle?.sim.fireSkyArrow();
    return ok;
  },
  forceSettleBattle: (win: boolean) => {
    battle?.settle(win);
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
let battleArtStarted = false;
const { faction } = route;
if (
  (faction === 'horde' || faction === 'alliance') &&
  (store.canSwitch || data.firstStep === 'choose' || faction === store.faction)
)
  store.switchFaction(faction);
else if (route.battle) store.switchFaction(store.faction);
heroId = store.deck[0];
const netLink=new URLSearchParams(receiving ? '' : location.search);
// The initial session header samples the current dialog, including a quick dismissal.
autoDispatch();
metrics.init(()=>dialogs.kind||(battle?'field':inHall||!data.factionChosen?'hall':['red','deck','ready'].includes(data.firstStep)?'intro-'+data.firstStep:tab),
 ()=>data.factionChosen?store.faction:'');
render();
if (carry !== null) {
  root.inert = true;
  void receiveSave(carry).finally(() => {
    receiving = false;
    root.inert = !!dialogs.kind;
  });
}
// Allow the first hub beacon and visible artwork to get ahead of the large
// static battlefield sheets and deck. Direct battle and replay links start now.
const bootHub = !!root.querySelector('.hub [data-pvp=open]');
function primeBattleArt() {
  battleArtStarted = true;
  loadArt();
  if (!battle && !net && root.querySelector('.hub [data-pvp=open]'))
    warmMotion(store.deck, store.data.origins);
}
if (bootHub && !route.battle && route.motion === null && route.showcase === null &&
    !netLink.has('room') && !netLink.has('replay')) window.setTimeout(primeBattleArt, 500);
else primeBattleArt();
if(netLink.has('room')||netLink.has('replay'))void network();
else if (route.battle) startBattle(route.battle);
if (route.showcase !== null) showStage(Number(route.showcase));
else if (route.motion !== null && !battle) {
  const key = Number(route.motion);
  if ([1136, 1144, 1145, 1244].includes(key)) showStudy(key - 1000, [key - 1000]);
  else showStudy(key);
}
let shownDay=store.bountyDate();
setInterval(() => {
  const next=store.bountyDate(), changed=next!==shownDay;
  shownDay=next;
  if ((store.daily()||changed) && !battle){
    render();
    if(dialogs.kind==='bounties')modal(bountyPanel(store),'bounties');
    if(changed && dialogs.kind==='dispatch' && data.dispatchSeenDate !== next) showDispatch();
    if (changed) void watcher.maybeCheck(next, true);
  }
}, 1000);
const cover = new Image();
cover.src =
  data.factionChosen && !inHall
    ? skyline(ARENAS.indexOf(stageArena(store.introduced ? store.army.stage : 1)))
    : './assets/ui/commanders-' + (matchMedia('(max-aspect-ratio: 1/1)').matches ? 'tall' : 'wide') + '.webp?v=26';
Promise.race([cover.decode().catch(() => {}), new Promise((done) => setTimeout(done, 2600))]).then(() => {
  reportBootProgress(100, '准备就绪');
  dismissBootSplash();
  mountPageArt();
});

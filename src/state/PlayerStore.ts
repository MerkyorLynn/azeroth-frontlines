import { deckPlans, choices, starterDeck } from './DeckPlanner';
import { dutyDeck, duty, factionReds, mythics, needsRedShards, order, shardBalance } from '../data/veteran';
import type { ArenaId } from '../data/arenas';
import { CARD_ORDER, COMMAND_ORDER, coreNodes, tacticalPreview, TIERS } from '../data/rivals';
import { FACTION_THEMES } from '../config/brand';
import {
  STARTERS,
  opposite,
  ROSTER,
  UNITS,
  NEUTRAL_IDS,
  FACTION_STARTER_RED,
  FACTION_TRIAL_RED,
  isExpansion,
  FIRST_BATTLE_DECK,
  DAY2_RED_ID,
  DAY3_RED_ID,
  archetypes,
} from '../data/units';
import { CARD_PRICE, MAX_LEVEL, SHARD_PRICE, TALENT_PRICE, fromLegacy, shardCost } from '../data/economy';
import { combatStats, countLit, FULL_CARD, FULL_COMMAND, levelAt, lit, tree } from '../data/talents';
import { clamp } from '../engine/geometry';
import { storageGet, storageSet } from '../platform/minigameAdapter';
import type { BattleSettlementReport as Report, FactionId, MatchRewards } from '../types';

export const DAILY_AD_LIMIT = 10,
  ARROW_CAP = 2,
  PLAYABLE_UNLOCK_ALL = true,
  KEY = 'azeroth.frontlines.v4';
export const AD_LIMIT_MESSAGE = '今日激励已达 10/10，明日零点重置。继续对战仍可获得全部基础奖励。';
export type Placement = 'arrow' | 'double' | 'training';
export const firstSteps = ['choose', 'red', 'deck', 'ready', 'paused', 'talent', 'done'] as const;
export type FirstStep = (typeof firstSteps)[number];
// Retired modes remain readable in old saves but cannot start new battles.
type StoredReport = Omit<Report, 'mode'> & { mode: Report['mode'] | 'chess'; date: string };
type Context = { id?: number; report?: Report };
type Day = {
  date: string;
  ads: number;
  arrow: boolean;
  arrowsUsed: number;
  gift: boolean;
  matches: number;
  wins: number;
  arenaPoints: number;
  talentPoints: number;
  heroShards: number;
};
export type ForgeChange = {id:number; from:number; to:number; cost:number; hp:number; atk:number};
type Card = { legacyFloor?: number; owned: boolean; level: number; mask: number; shards: number };
type Storage = { get: typeof storageGet; set: typeof storageSet };
export function memoryStore() {
  const mem = new Map<string, string>();
  return {
    get: (k: string) => mem.get(k) ?? null,
    set: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
}
export function localDate(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join(
    '-',
  );
}
const num = (v: unknown, max = Number.MAX_SAFE_INTEGER, fallback = 0) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? Math.min(max, v) : fallback;
function army(f: FactionId, old: any, legacy: boolean, unlockAll: boolean, scaled: boolean) {
  const cards: Record<number, Card> = {};
  const previous: number[] = Array.isArray(old?.deck) ? old.deck : [];
  for (const { id } of ROSTER[f]) {
    const c = old?.cards?.[id] ?? old?.heroes?.[id];
    const owned =
      unlockAll ||
      STARTERS[f].includes(id) ||
      !!c?.owned ||
      (legacy && (previous.includes(id) || c?.xp > 0 || c?.mask > 0 || c?.level > 0));
    const oldLevel = Math.max(1, num(c?.level, scaled ? MAX_LEVEL : 30, levelAt(num(c?.xp))));
    const exact = scaled ? oldLevel : fromLegacy(oldLevel);
    const level = Math.round(exact);
    // Keep fractional power only when rounding down, until the next normal upgrade.
    const floor = scaled ? Number(c?.legacyFloor) : exact;
    cards[id] = {
      owned,
      shards: num(c?.shards),
      level,
      ...(floor > level && floor <= level + .5 ? { legacyFloor: floor } : {}),
      mask: num(c?.mask, 4095),
    };
  }
  const deck = [...new Set([...previous, ...STARTERS[f]])]
    .filter((id) => Number.isInteger(id) && cards[id]?.owned)
    .slice(0, 8);
  return {
    deck,
    cards,
    starterBond: Number.isInteger(old?.starterBond) && old.starterBond >= 0 && old.starterBond < 4 ? Number(old.starterBond) : 0,
    starterBondGranted: old?.starterBondGranted === true,
    command: num(old?.command, 0x3ffff),
    stage: Math.max(1, num(old?.stage, Number.MAX_SAFE_INTEGER - 1, 1)),
    rating: num(old?.rating, 1e7),
    ladderRuns: num(old?.ladderRuns),
    wins: num(old?.wins),
    matches: num(old?.matches),
  };
}
function restore(storage: Storage, unlockAll: boolean, migrated?:()=>void) {
  let s: any = {};
  const current = storage.get(KEY);
  try {
    s = JSON.parse(
      current ??
        storage.get('azeroth.frontlines.v3') ??
        storage.get('azeroth.frontlines.v2') ??
        storage.get('azeroth.frontlines.v1') ??
        '{}',
    );
  } catch {}
  if (!s || typeof s !== 'object') s = {};
  if (s.levelScale !== MAX_LEVEL && (s.horde || s.alliance)) migrated?.();
  const loginDays = Math.max(num(s.loginDays), Array.isArray(s.days) ? s.days.length : 0);
  const horde = army('horde', s.horde, !current, unlockAll, s.levelScale === MAX_LEVEL);
  const alliance = army('alliance', s.alliance, !current, unlockAll, s.levelScale === MAX_LEVEL);
  // A same-day load bypasses daily(). Grant only the newly earned cards and
  // leave today's receipts, existing levels and deck order untouched.
  for (const [f, a] of [['horde', horde], ['alliance', alliance]] as const) {
    const red = FACTION_TRIAL_RED[f];
    if (loginDays >= 4) a.cards[red].owned = true;
    if (s[f]?.cards && !s[f].cards[red]) migrated?.();
  }
  const veteran = s.deployCount == null && s.deployTaught == null &&
    (num(s.horde?.wins) > 0 || num(s.alliance?.wins) > 0 || (Array.isArray(s.days) && s.days.some((d:Day)=>num(d?.wins)>0)));
  const deployCount = s.deployTaught === true || veteran ? 2 : num(s.deployCount, 2);
  return {
    dispatchSeenDate: String(s.dispatchSeenDate ?? ''),
    championsCleared: num(s.championsCleared,63),
    tacticalOffset: num(s.tacticalOffset,23),
    matchVariant: num(s.matchVariant,0xffffffff),
    lastOpponents: (Array.isArray(s.lastOpponents)?s.lastOpponents:[])
      .filter((key:unknown)=>typeof key==='string' && /^\d{3}(,\d{3}){7}$/.test(key)).slice(-8) as string[],
    deployCount, deployTaught: deployCount === 2,
    levelScale: MAX_LEVEL,
    bounties: Object.fromEntries(Object.entries(s.bounties ?? {})
      .filter(([k]) => /^\d{4}-\d{2}-\d{2}$/.test(k))
      .sort().slice(-30).map(([k,v]) => [k,num(v,3)])) as Record<string,number>,
    origins: [136,144,145,244].filter(id => Array.isArray(s.origins) && s.origins.includes(id)),
    faction: (s.faction === 'alliance' ? 'alliance' : 'horde') as FactionId,
    factionChosen: !!s.factionChosen,
    firstStep: (firstSteps.includes(s.firstStep) ? s.firstStep : 'choose') as FirstStep,
    muted: !!s.muted,
    track: num(s.track, 9),
    loginDays, horde, alliance,
    arenaPoints: num(s.arenaPoints),
    talentPoints: num(s.talentPoints ?? s.talentTomes),
    introMatches: num(s.introMatches, 2),
    introIncome: num(s.introIncome, 280),
    skyArrowCount: num(s.skyArrowCount, unlockAll ? Number.MAX_SAFE_INTEGER : ARROW_CAP),
    stage2Lesson: (s.firstStep === 'talent' && (s.stage2Lesson === 'horde' || s.stage2Lesson === 'alliance')
      ? s.stage2Lesson : undefined) as FactionId | undefined,
    postTalentStage2: (s.postTalentStage2 === 'alliance' || s.postTalentStage2 === 'horde'
      ? s.postTalentStage2 : undefined) as FactionId | undefined,
    arrowTaught: !!s.arrowTaught || (Array.isArray(s.days) && s.days.some((day: Day) => day?.arrowsUsed > 0)),
    date: String(s.date ?? ''),
    dailyFreeArrowClaimedDate: String(s.dailyFreeArrowClaimedDate ?? ''),
    dailyAdArrowClaimedDate: String(s.dailyAdArrowClaimedDate ?? ''),
    adsWatchedToday: num(s.adsWatchedToday, 10),
    totalAdsWatched: num(s.totalAdsWatched),
    days: (Array.isArray(s.days) ? s.days : []) as Day[],
    history: (Array.isArray(s.history) ? s.history.filter((r: unknown) => r && typeof r === 'object') : []) as StoredReport[],
  };
}

export class PlayerStore {
  readonly data: ReturnType<typeof restore>;
  private busy = false;
  constructor(
    readonly today = localDate,
    private storage: Storage = { get: storageGet, set: storageSet },
    readonly unlockAll = PLAYABLE_UNLOCK_ALL,
  ) {
    let migrated = false;
    this.data = restore(storage, unlockAll, ()=>{ migrated = true });
    this.syncNeutrals();
    const alreadyToday = this.data.date === this.today() && this.day?.arrowsUsed != null;
    this.daily();
    if (migrated && alreadyToday) this.save();
  }
  // Bounties rotate together at midnight in Shanghai, even on devices abroad.
  // Keep the pre-existing local daily rewards and their migration untouched.
  bountyDate() {
    return this.today === localDate ? new Date(Date.now()+28800000).toISOString().slice(0,10) : this.today();
  }
  shouldAutoDispatch() {
    return this.introduced && this.data.factionChosen && this.data.loginDays >= 2 &&
      this.data.dispatchSeenDate !== this.bountyDate();
  }
  markDispatchSeen() {
    const date = this.bountyDate();
    if (this.data.dispatchSeenDate === date) return;
    this.data.dispatchSeenDate = date;
    this.save();
  }
  get faction() {
    return this.data.faction;
  }
  get army() {
    return this.data[this.faction];
  }
  get theme() {
    return FACTION_THEMES[this.faction];
  }
  get roster() {
    return ROSTER[this.faction];
  }
  get deck() {
    return this.army.deck;
  }
  get day() {
    return this.data.days[0];
  }
  get watching() {
    return this.busy;
  }
  get owned() {
    return this.roster.filter((u) => this.army.cards[u.id].owned);
  }
  private syncNeutrals(source: FactionId = this.faction) {
    const other: FactionId = source === 'horde' ? 'alliance' : 'horde';
    for (const id of NEUTRAL_IDS) {
      const a = this.data[source].cards[id],
        b = this.data[other].cards[id];
      if (!a || !b || a === b) continue;
      const merged: Card = {
        owned: a.owned || b.owned,
        level: Math.max(a.level, b.level),
        shards: Math.max(a.shards, b.shards),
        mask: a.mask | b.mask,
      };
      const floor = Math.max(a.legacyFloor || 0, b.legacyFloor || 0);
      if (floor > merged.level) merged.legacyFloor = floor;
      this.data[source].cards[id] = this.data[other].cards[id] = merged;
    }
  }
  rerollTacticalFoe(previous?:ArenaId) {
    this.data.matchVariant=(this.data.matchVariant+1)>>>0;
    // Six maps and eight doctrines repeat together after 24 advances.
    this.data.tacticalOffset=(this.data.tacticalOffset+1)%24;
    // Losing a rank can cancel the first map advance.
    if(previous && tacticalPreview(this).arena.id===previous)
      this.data.tacticalOffset=(this.data.tacticalOffset+1)%24;
    this.save();
  }
  takeVariant(deck:number[]) {
    this.data.lastOpponents=[...this.data.lastOpponents.slice(-7),deck.slice().sort().join()];
    const seed=this.data.matchVariant;
    this.data.matchVariant=(seed+1)>>>0;
    this.save();
    return seed;
  }
  recordDeployment() {
    if (this.data.deployTaught) return false;
    this.data.deployTaught = ++this.data.deployCount >= 2;
    this.save();
    return this.data.deployTaught;
  }
  save() {
    this.syncNeutrals();
    this.storage.set(KEY, JSON.stringify(this.data));
  }
  // The candidate has already passed restore() in a separate memory store.
  // A quota failure can leave the old, readable value in localStorage.
  adoptTransfer(candidate: PlayerStore['data']) {
    const json = JSON.stringify(candidate);
    this.storage.set(KEY,json);
    if (this.storage.get(KEY) !== json) return false;
    Object.assign(this.data,candidate);
    return true;
  }
  refresh() {
    Object.assign(this.data, restore(this.storage, this.unlockAll));
    this.syncNeutrals();
    this.daily();
  }
  daily() {
    const d = this.data,
      date = this.today();
    if (d.date === date && this.day?.date === date && this.day.arrowsUsed != null) return false;
    const prior = d.days.find((t) => t.date === date);
    const arrow = !!prior?.arrow || d.dailyAdArrowClaimedDate === date;
    const same = d.date === date;
    const day: Day = {
      date,
      arrow,
      ads: Math.max(num(prior?.ads, 10), same ? d.adsWatchedToday : 0),
      arrowsUsed: num(prior?.arrowsUsed, this.unlockAll ? Number.MAX_SAFE_INTEGER : ARROW_CAP, same ? Math.max(0, 1 + Number(arrow) - d.skyArrowCount) : 0),
      gift: !!prior?.gift,
      matches: num(prior?.matches),
      wins: num(prior?.wins),
      arenaPoints: num(prior?.arenaPoints),
      talentPoints: num(prior?.talentPoints),
      heroShards: num(prior?.heroShards),
    };
    d.days = [day, ...d.days.filter((t) => t.date !== date)].slice(0, 30);
    if (!prior) d.loginDays = Math.max(d.loginDays + 1, d.days.length);
    else if (d.loginDays < d.days.length) d.loginDays = d.days.length;
    if (d.loginDays >= 3 && !d.horde.cards[DAY2_RED_ID].owned) {
      d.horde.cards[DAY2_RED_ID].owned = true;
      d.alliance.cards[DAY2_RED_ID].owned = true;
    }
    if (d.loginDays >= 4) {
      d.horde.cards[FACTION_STARTER_RED.horde].owned = true;
      d.alliance.cards[FACTION_STARTER_RED.alliance].owned = true;
      d.horde.cards[DAY3_RED_ID].owned = true;
      d.alliance.cards[DAY3_RED_ID].owned = true;
      d.horde.cards[FACTION_TRIAL_RED.horde].owned = true;
      d.alliance.cards[FACTION_TRIAL_RED.alliance].owned = true;
    }
    if (this.unlockAll) {
      if (!prior && d.dailyFreeArrowClaimedDate !== date) d.skyArrowCount++;
    } else d.skyArrowCount = Math.max(0, 1 + Number(arrow) - day.arrowsUsed);
    d.adsWatchedToday = day.ads;
    d.date = d.dailyFreeArrowClaimedDate = date;
    d.dailyAdArrowClaimedDate = arrow ? date : '';
    this.save();
    return !prior;
  }
  getDailyAdStatus() {
    this.daily();
    const {
      date,
      skyArrowCount,
      adsWatchedToday,
      totalAdsWatched,
      dailyAdArrowClaimedDate,
      dailyFreeArrowClaimedDate,
    } = this.data;
    return {
      date,
      skyArrowCount,
      adsWatchedToday,
      totalAdsWatched,
      dailyAdArrowClaimedDate,
      dailyFreeArrowClaimedDate,
      remaining: DAILY_AD_LIMIT - adsWatchedToday,
      limit: DAILY_AD_LIMIT,
      canClaimArrow: !this.day.arrow && adsWatchedToday < 10 && (this.unlockAll || skyArrowCount < ARROW_CAP),
    };
  }
  get canSwitch() {
    return this.unlockAll || this.introduced;
  }
  get introduced() {
    return this.data.firstStep === 'talent' || this.data.firstStep === 'done';
  }
  get commander() {
    return UNITS[FACTION_STARTER_RED[this.faction]];
  }
  beginGuide(f: FactionId) {
    if (this.introduced || (!this.unlockAll && this.data.firstStep !== 'choose' && f !== this.faction)) return;
    this.data.faction = f;
    this.data.factionChosen = true;
    this.data.firstStep = 'red';
    this.save();
  }
  selectStarterBond(slot: number) {
    if (!Number.isInteger(slot) || slot < 0 || slot > 3 || this.data.firstStep !== 'red' || this.army.starterBondGranted) return false;
    this.army.starterBond = slot;
    this.save();
    return true;
  }
  private muster(skip: boolean, keepDeck = false) {
    const a = this.army;
    if (skip && !a.starterBondGranted) a.starterBond = 0;
    const bond = choices(this)[a.starterBond];
    a.cards[this.commander.id].owned = true;
    for (const id of [...bond.ids, bond.bonus[0]]) {
      a.cards[id].owned = true;
      if (!a.starterBondGranted) a.cards[id].shards += 15;
    }
    if (!skip && !this.unlockAll && !a.starterBondGranted) {
      // The progressive day-one gift unlocks the other commander, not shards.
      a.cards[this.commander.id].shards += 45;
      this.data.talentPoints += 12;
    }
    a.starterBondGranted = true;
    if (!keepDeck) a.deck = starterDeck(this);
  }
  acceptCommander() {
    const faction = this.faction;
    this.refresh();
    if (this.faction !== faction || this.data.firstStep !== 'red') return '';
    const { id, name } = this.commander;
    const owned = this.army.cards[id].owned;
    // Only the all-cards trial uses the daily shards. In progression the
    // day-one general gift would otherwise grant the OTHER faction's leader.
    let reward = '';
    if (this.unlockAll && !this.day.gift) reward = this.claimGift(id);
    else if (!owned) {
      this.army.cards[id].owned = true;
      reward = name + ' 已加入军团';
    }
    this.muster(false);
    this.data.firstStep = 'deck';
    this.save();
    return reward;
  }
  pauseGuide() {
    if (!['red', 'deck', 'ready'].includes(this.data.firstStep)) return;
    // Skipping still honors the day-one starter, without spending the daily gift.
    if (!this.army.starterBondGranted) this.muster(this.data.firstStep === 'red');
    this.data.firstStep = 'paused';
    this.save();
  }
  private selectFaction(f: FactionId, keepDeck = false) {
    if (this.unlockAll && f !== this.faction && ['red', 'deck', 'ready'].includes(this.data.firstStep))
      this.data.firstStep = 'red';
    if (this.data.firstStep === 'talent' && f !== this.faction) this.data.firstStep = 'done';
    this.data.faction = f;
    this.data.factionChosen = true;
    const redId = FACTION_STARTER_RED[f];
    const gifted = !this.data[f].cards[redId].owned ? UNITS[redId] : undefined;
    this.data[f].cards[redId].owned = true;
    // Only an untouched roster gets a fallback on switching away from onboarding.
    if ((this.introduced || this.data.firstStep === 'paused') && this.army.stage === 1 &&
        !this.army.starterBondGranted && STARTERS[f].every((id,i)=>this.deck[i]===id))
      this.muster(true, keepDeck);
    return gifted;
  }
  switchFaction(f: FactionId, keepDeck = false) {
    const gifted = this.selectFaction(f, keepDeck);
    this.save();
    return gifted;
  }
  private targetFor(f: FactionId) {
    const stage = this.data[opposite(f)].stage;
    if (!this.introduced || this.data[f].stage > 4 || stage < 6) return 0;
    return stage >= 13 ? 9 : 5;
  }
  get leapTarget() {
    return this.targetFor(this.faction);
  }
  get switchLeapTarget() {
    return this.targetFor(opposite(this.faction));
  }
  get canSwitchAndLeap() {
    return this.switchLeapTarget > 0;
  }
  switchAndLeap() {
    if (!this.canSwitchAndLeap) return '';
    // Only leapSecondaryFaction persists, after both the deck and stage are ready.
    this.selectFaction(opposite(this.faction));
    return this.leapSecondaryFaction();
  }
  leapSecondaryFaction() {
    const target=this.leapTarget;
    if (!target) return '';
    const a=this.army;
    if (!a.starterBondGranted) this.muster(true);
    a.stage=target;
    a.deck=this.recommendedDeck();
    const bond=choices(this).find(b=>b.ids.every(id=>a.deck.includes(id)));
    this.save();
    return '老兵直通第 '+target+' 关 · 已配装'+(bond?'【'+bond.name+'】':'')+'主力编队';
  }
  claimOtherStarterRed() {
    const other: FactionId = this.faction === 'horde' ? 'alliance' : 'horde';
    const redId = FACTION_STARTER_RED[other];
    if (this.data[other].cards[redId].owned) return '';
    this.data[other].cards[redId].owned = true;
    this.save();
    return `首日${FACTION_THEMES[other].name}王牌【${UNITS[redId].name}】已同步入列！`;
  }
  equip(id: number, slot: number) {
    if (!this.army.cards[id]?.owned || this.deck.includes(id) || !Number.isInteger(slot) || slot < 0 || slot >= 8)
      return false;
    this.deck[slot] = id;
    this.save();
    return true;
  }
  recommendedDeck() {
    if (this.data.firstStep === 'red') return starterDeck(this);
    return deckPlans(this)[0]?.deck ?? this.openingDeck();
  }
  private openingDeck() {
    if (this.army.stage < 5 && this.army.starterBondGranted) return starterDeck(this);
    const opening = FIRST_BATTLE_DECK[this.faction];
    const has = (id:number) => this.army.cards[id]?.owned;
    const melee = [DAY2_RED_ID, DAY3_RED_ID].find(has);
    const core = opening.map(id => id === DAY2_RED_ID && melee ? melee : id);
    if (core.every(has)) return core;
    const candidates = this.owned
      .filter(u => this.army.stage >= 11 || !isExpansion(u.id))
      .map((u) => {
        const s = this.stats(u.id);
        const score = Math.sqrt((s.finalHp * s.finalAtk * u.spawnCount) / s.interval) / Math.pow(u.elixirCost, 0.72);
        return { u, score };
      })
      .sort((a, b) => b.score - a.score || a.u.id - b.u.id);
    const cards: typeof this.roster = [];
    const pick = (test: (unit: (typeof cards)[number]) => boolean) => {
      if (cards.length >= 8) return;
      const next = candidates.find(({ u }) => !cards.includes(u) && test(u));
      if (next) cards.push(next.u);
    };
    // CombatSim deals in order. The green starters guarantee a playable
    // front + back line within the initial five elixir in either faction.
    pick((u) => u.roleClass === 'tank' && u.archetype === 'melee' && u.elixirCost <= 3);
    pick((u) => u.canTargetAir && u.archetype === 'ranged' && u.elixirCost <= 2);
    pick((u) => u.archetype === 'siege' && u.elixirCost <= 3);
    if (cards.length < 3) pick(u=>u.elixirCost<=2 && u.id!==this.commander.id);
    pick((u) => u.id === this.commander.id);
    if (melee) pick(u=>u.id===melee);
    for (const type of archetypes) {
      if (!cards.some((u) => u.archetype === type)) pick((u) => u.archetype === type && u.elixirCost <= 5);
    }
    if (!cards.some((u) => u.roleClass === 'support')) pick((u) => u.roleClass === 'support' && u.elixirCost <= 4);
    // Reserve a cheap cycle slot. Progression can lack flyers and support.
    for (const cap of [3, 4, Infinity]) {
      for (const { u } of candidates) {
        if (cards.length >= 8) break;
        if (u.elixirCost <= cap && !cards.includes(u)) cards.push(u);
      }
    }
    return cards.map((u) => u.id);
  }
  // Preserve every red/gold slot. Only recommend cheaper cards from this army.
  cyclePlan() {
    const deck = this.deck.slice();
    const cost = () => deck.reduce((n, id) => n + UNITS[id].elixirCost, 0);
    if (cost() / 8 < 4.6) return;
    const changes: { slot: number; from: number; to: number }[] = [];
    const cheap = this.owned.filter(u => u.elixirCost <= 3 && !u.buildingOnly && (this.army.stage >= 11 || !isExpansion(u.id)));
    const front = (id: number) => UNITS[id].archetype === 'melee' && UNITS[id].roleClass === 'tank';
    const air = (id: number) => UNITS[id].canTargetAir;
    const low = (id: number) => UNITS[id].elixirCost <= 3;
    const pick = (slots: number[]) => {
      let best: { slot: number; from: number; to: number; score: number } | undefined;
      for (const slot of slots) {
        const from = deck[slot], old = UNITS[from];
        if (low(from)) continue;
        const rest = deck.filter(id => id !== from);
        for (const u of cheap) {
          if (deck.includes(u.id)) continue;
          // Value a live first hand and avoid sacrificing the only answer to a threat.
          const score = 4 * (old.elixirCost - u.elixirCost) + (slot < 4 ? 3 : 0) +
            (front(u.id) && !rest.some(front) ? 14 : 0) + (air(u.id) && !rest.some(air) ? 14 : 0) +
            (u.archetype === old.archetype ? 2 : 0) + (u.tankTaunt ? 1 : 0) +
            (rest.some(id => UNITS[id].archetype === old.archetype) ? 3 : 0) -
            (old.buildingOnly && !rest.some(id => UNITS[id].buildingOnly) ? 12 : 0) +
            Math.min(1, this.level(u.id) / MAX_LEVEL);
          if (!best || score > best.score) best = {slot, from, to:u.id, score};
        }
      }
      return best;
    };
    const slots = deck.map((_,i)=>i);
    while (deck.filter(low).length < 3 && (deck.filter(low).length < 2 || cost()/8 >= 4.6)) {
      const next = pick(slots.filter(i=>UNITS[deck[i]].rarity < 4));
      if (!next) break;
      deck[next.slot] = next.to;
      changes.push(next);
    }
    return { deck, changes, average: cost()/8, manual: pick(slots)?.to };
  }
  // V1–V37 armies share the first-muster receipt. Only an explicit complete
  // plan qualifies, never a preview, undo, partial pair or a manual swap.
  private catchUpBond(slot: number) {
    if (this.army.starterBondGranted || !this.pastIntro) return;
    const b = choices(this)[slot];
    const third = b?.bonus.find(id => this.deck.includes(id));
    if (!third || !b.ids.every(id => this.deck.includes(id))) return;
    for (const id of [...b.ids, third]) this.army.cards[id].shards += 15;
    this.army.starterBondGranted = true;
  }
  get pastIntro() {
    return this.introduced || this.data.firstStep === 'paused';
  }
  applyDeck(ids: number[], bondSlot?: number) {
    if (ids.length !== 8 || new Set(ids).size !== 8 || !ids.every(id=>this.owned.some(u=>u.id===id))) return false;
    this.army.deck = ids.slice();
    if (bondSlot !== undefined) this.catchUpBond(bondSlot);
    this.save();
    return true;
  }
  // A manual edit, faction switch or new chapter must not carry a stale cursor.
  private rotation?: { stage: number; deck: number[] };
  autoDeck() {
    const plans = deckPlans(this);
    const rotating = this.rotation?.deck === this.deck && this.rotation.stage === this.army.stage;
    const index = plans.findIndex(plan => plan.deck.every((id,i) => this.deck[i] === id));
    const next = plans.length && ((index === 0 && this.army.stage >= 5) || (rotating && index >= 0)) ? (index + 1) % plans.length : 0;
    const plan = plans[next];
    this.army.deck = plan?.deck ?? this.openingDeck();
    if (plan?.bond) {
      const slot = choices(this).indexOf(plan.bond);
      if (this.army.stage < 5) this.army.starterBond = slot;
      this.catchUpBond(slot);
    }
    this.rotation = plan ? { stage:this.army.stage, deck:this.deck } : undefined;
    if (this.data.firstStep === 'deck') this.data.firstStep = 'ready';
    this.save();
    if (plan) return { bond:plan.bond, alternatives:plans.length > 1 };
  }
  level(id: number) {
    const u = UNITS[id];
    return (u.isNeutral ? this.army : this.data[u.faction]).cards[id].level;
  }
  powerLevel(id:number) {
    const u = UNITS[id], c=(u.isNeutral ? this.army : this.data[u.faction]).cards[id];
    return c.legacyFloor ?? c.level;
  }
  toggleOrigin(id:number) {
    if (![136,144,145,244].includes(id)) return;
    const a=this.data.origins, i=a.indexOf(id);
    if (i<0) a.push(id); else a.splice(i,1);
    this.save();
  }
  stats(id: number) {
    const u = UNITS[id],
      a = u.isNeutral ? this.army : this.data[u.faction];
    return combatStats(u, this.powerLevel(id), a.cards[id].mask, a.command);
  }
  mask(id: number) {
    return id ? this.army.cards[id].mask : this.army.command;
  }
  get affordableTalent() {
    if(!this.data.talentPoints)return;
    const roster=new Set([this.commander.id,0,...this.deck]);
    for(const id of roster) {
      if(id && !this.army.cards[id]?.owned)continue;
      const mask=this.mask(id);
      const node=tree(id).find(n=>!lit(mask,n.index) && n.cost<=this.data.talentPoints &&
        (n.tier===1 || lit(mask,n.index-1)));
      if(node)return {id,index:node.index,name:node.name};
    }
  }
  get upgradableInDeck() {
    return this.deck.filter(id => this.upgradePlan(id, true)).length;
  }
  upgradePlan(id:number, once=false) {
    const card=this.army.cards[id];
    if (!card?.owned) return;
    let to=card.level, cost=0;
    while (to<MAX_LEVEL) {
      const next=shardCost(to, UNITS[id].rarity);
      if (cost+next>card.shards) break;
      cost+=next; to++;
      if(once) break;
    }
    if (to===card.level) return;
    return {id,from:card.level,to,cost};
  }
  forge(ids:readonly number[], once=false): ForgeChange[] {
    const changes:ForgeChange[]=[];
    for(const id of new Set(ids)){
      const plan=this.upgradePlan(id,once);
      if(!plan)continue;
      const card=this.army.cards[id],before=this.stats(id);
      card.shards-=plan.cost;
      card.level=plan.to;
      delete card.legacyFloor;
      const after=this.stats(id);
      changes.push({...plan,hp:Math.round(after.finalHp)-Math.round(before.finalHp),atk:Math.round(after.finalAtk)-Math.round(before.finalAtk)});
    }
    if(changes.length)this.save();
    return changes;
  }
  upgrade(id:number) {return this.forge([id],true).length===1}
  redeem(kind: 'card' | 'shards' | 'talent', id = 0, quantity = 1) {
    if (!Number.isSafeInteger(quantity) || quantity < 1 || (kind === 'card' && quantity !== 1)) return false;
    if (kind === 'card' && UNITS[id]?.rarity === 5) return false;
    const card = this.army.cards[id],
      d = this.data;
    if (kind !== 'talent' && (!card || card.owned !== (kind === 'shards'))) return false;
    const cost =
      kind === 'card'
        ? CARD_PRICE[UNITS[id].rarity]
        : kind === 'shards'
          ? SHARD_PRICE
          : kind === 'talent'
            ? TALENT_PRICE
            : 0;
    const total = cost * quantity;
    if (!cost || !Number.isSafeInteger(total) || d.arenaPoints < total) return false;
    if (kind === 'shards' && !Number.isSafeInteger(card.shards + 15 * quantity)) return false;
    if (kind === 'talent' && !Number.isSafeInteger(d.talentPoints + 6 * quantity)) return false;
    d.arenaPoints -= total;
    if (kind === 'card') card.owned = true;
    if (kind === 'shards') card.shards += 15 * quantity;
    if (kind === 'talent') d.talentPoints += 6 * quantity;
    this.save();
    return true;
  }
  get reds() {
    return [UNITS[FACTION_STARTER_RED[this.faction]], UNITS[DAY2_RED_ID], UNITS[DAY3_RED_ID], UNITS[FACTION_TRIAL_RED[this.faction]]];
  }
  prepareDutyLoan(id: number, date: string) {
    if (date !== this.bountyDate() || !duty(date).includes(id)) return;
    const { faction } = order(id, this.faction);
    const deck = dutyDeck(id, faction);
    if (!deck.every(k => this.data[faction].cards[k]?.owned)) return;
    if (faction !== this.faction) {
      if (!this.canSwitch) return;
      // A first visit may grant the starter bond, but must keep even the default deck.
      this.switchFaction(faction, true);
    }
    return { id, faction, deck };
  }
  equipDuty(id: number, date: string) {
    const loan = this.prepareDutyLoan(id, date);
    return !!loan && this.applyDeck(loan.deck);
  }
  clearChampion(index:number) {
    if (!Number.isInteger(index) || index<0 || index>=6) return;
    this.refresh();
    this.data.championsCleared|=1<<index;
    this.save();
  }
  get clearedCount() {
    return this.data.championsCleared.toString(2).replaceAll('0','').length;
  }
  redArmy(id:number,f=this.faction) {
    return this.data[order(id,f).faction];
  }
  mostNeeded(ids:readonly number[], f=this.faction) {
    const gap=(id:number)=>Math.max(0,-shardBalance(this.redArmy(id,f),id));
    const used=(id:number)=>Number(this.data.history.some(r=>Array.isArray(r.deck)&&r.deck.includes(id)));
    return [...ids].sort((a,b)=>gap(b)-gap(a)||used(a)-used(b))[0];
  }
  recommendedGiftRed() {
    const f=this.faction, other=opposite(f);
    const today=duty(this.bountyDate());
    const lead=today.length===1 ? today[0] : this.mostNeeded(factionReds(f));
    return [lead,145,FACTION_TRIAL_RED[f],144,FACTION_STARTER_RED[f]].find(id=>needsRedShards(this.army,id))
      ?? [FACTION_STARTER_RED[other],FACTION_TRIAL_RED[other]].find(id=>needsRedShards(this.data[other],id))
      ?? lead;
  }
  claimGift(id?: number) {
    this.refresh();
    const d = this.data;
    const allRedsOwned = this.reds.every((u) => this.army.cards[u.id].owned);
    if (!allRedsOwned) {
      if (d.loginDays <= 1) {
        const starterId = FACTION_STARTER_RED[this.faction];
        if (!this.army.cards[starterId].owned) {
          this.army.cards[starterId].owned = true;
          this.save();
          return UNITS[starterId].name + ' 已加入军团';
        }
        return this.claimOtherStarterRed();
      }
      if (this.day.gift) return '';
      if (d.loginDays === 2 && !this.army.cards[DAY2_RED_ID].owned) {
        this.army.cards[DAY2_RED_ID].owned = true;
        this.day.gift = true;
        this.save();
        return UNITS[DAY2_RED_ID].name + ' 已解锁（部落与联盟通用）';
      }
      if (d.loginDays === 3 && !this.army.cards[DAY3_RED_ID].owned) {
        this.army.cards[DAY3_RED_ID].owned = true;
        this.day.gift = true;
        this.save();
        return UNITS[DAY3_RED_ID].name + ' 已解锁（部落与联盟通用）';
      }
      return '';
    }
    if (this.day.gift) return '';
    const hero = UNITS[id && mythics.includes(id) ? id : this.recommendedGiftRed()];
    const target=this.redArmy(hero.id);
    target.cards[hero.id].shards += 45;
    d.talentPoints += 12;
    this.day.gift = true;
    this.save();
    return (target!==this.army ? '跨阵营入账 · ' : '') + hero.name + ' · 专属碎片 +45 · 天赋点 +12';
  }
  // Separate from the completed tutorial. A different faction cannot consume this invitation.
  get stage2Ready() {
    return this.data.postTalentStage2 === this.faction && this.army.stage === 2;
  }
  endStage2Coach() {
    if (this.data.stage2Lesson === this.faction) {
      this.data.stage2Lesson = undefined;
      this.save();
      return false;
    }
    if (this.data.postTalentStage2 !== this.faction) return false;
    this.data.postTalentStage2 = undefined;
    this.save();
    return true;
  }
  learn(id: number, index: number) {
    if (id && !this.army.cards[id]?.owned) return false;
    const node = tree(id)[index],
      mask = this.mask(id);
    if (!node || lit(mask, index) || this.data.talentPoints < node.cost || (node.tier > 1 && !lit(mask, index - 1)))
      return false;
    this.data.talentPoints -= node.cost;
    if (id) this.army.cards[id].mask |= 1 << index;
    else this.army.command |= 1 << index;
    if (this.data.firstStep === 'talent' && id === this.commander.id) {
      this.data.firstStep = 'done';
      if (this.data.stage2Lesson === this.faction && this.army.stage === 2)
        this.data.postTalentStage2 = this.faction;
      this.data.stage2Lesson = undefined;
    }
    this.save();
    return true;
  }
  rememberArrowLesson() {
    if (this.data.arrowTaught) return;
    this.refresh();
    this.data.arrowTaught = true;
    this.save();
  }
  consumeArrow() {
    this.refresh();
    if (!this.data.skyArrowCount || (!this.unlockAll && this.day.arrowsUsed >= ARROW_CAP)) return false;
    this.data.arrowTaught = true;
    this.day.arrowsUsed++;
    this.data.skyArrowCount--;
    this.save();
    return true;
  }
  returnInterruptedArrow(date:string){
    this.refresh();
    const spent=this.data.days.find(d=>d.date===date);
    if(!spent?.arrowsUsed)return;
    spent.arrowsUsed--;
    // Collection-mode allowances reset overnight; never credit a second daily arrow.
    if(this.unlockAll||date===this.day.date)this.data.skyArrowCount++;
    this.save();
  }
  private grant(r: MatchRewards) {
    const d = this.data;
    for (const [id, n] of Object.entries(r.drops)) {
      const target = UNITS[+id].isNeutral ? this.faction : UNITS[+id].faction;
      d[target].cards[+id].shards += n;
    }
    this.syncNeutrals();
    d.arenaPoints += r.arenaPoints;
    this.day.arenaPoints += r.arenaPoints;
    d.talentPoints += r.talentPoints;
    this.day.talentPoints += r.talentPoints;
    this.day.heroShards += r.heroShards;
  }
  credit(r: Report) {
    this.refresh();
    const d = this.data;
    if (d.history.some((p) => p.matchId === r.matchId)) return;
    const a = d[r.playerFaction];
    this.grant(r.rewards);
    if (r.mode === 'arena') a.ladderRuns++;
    if (r.mode === 'bounty' && r.bounty) {
      // Pin to the date of entry. The bonus is never part of the ad multiplier.
      const receipt = r.bounty;
      const stars = d.bounties[receipt.date] ?? 0;
      const tier = TIERS[receipt.tier];
      receipt.stars = stars;
      delete receipt.reward;
      delete receipt.sundayBonus;
      if (r.victory && tier && receipt.tier === stars && r.reason !== '认输') {
        const {red,cards,talents} = tier;
        const deployed=r.deck.filter(id=>UNITS[id].rarity===5);
        const redId=[...deployed,...factionReds(r.playerFaction)].find(id=>needsRedShards(a,id))
          ?? deployed[0] ?? FACTION_STARTER_RED[r.playerFaction];
        const candidates = r.deck.filter(id=>id!==redId);
        const cardId = candidates[stars % candidates.length];
        a.cards[redId].shards += red;
        a.cards[cardId].shards += cards;
        d.talentPoints += talents;
        this.day.talentPoints += talents;
        this.day.heroShards += red + cards;
        receipt.reward = {red,cards,talents,redId,cardId};
        receipt.stars = d.bounties[receipt.date] = stars + 1;
        if (!stars && duty(receipt.date).length===6) {
          const id=this.mostNeeded(mythics,r.playerFaction);
          receipt.sundayBonus={redId:id,red:30,talents:6};
          this.redArmy(id,r.playerFaction).cards[id].shards+=30;
          d.talentPoints+=6;
          this.day.talentPoints+=6;
          this.day.heroShards+=30;
        }
      }
    }
    // The current frontier is the claim boundary. Only ordinary rewards can be doubled.
    delete r.milestone;
    const firstMilestone = r.victory && r.reason !== '认输' && r.mode === 'campaign' &&
      r.stageNumber >= 65 && r.stageNumber % 5 === 0 && r.stageNumber === a.stage;
    if (firstMilestone) {
      const grand = r.stageNumber % 25 === 0;
      const redId = this.mostNeeded(mythics, r.playerFaction);
      const red = grand ? 45 : 15, talents = grand ? 18 : 8, arena = grand ? 400 : 150;
      r.milestone = { stage: r.stageNumber, redId, red, talents, arena, grand };
      this.redArmy(redId, r.playerFaction).cards[redId].shards += red;
      d.talentPoints += talents;
      d.arenaPoints += arena;
      this.day.heroShards += red;
      this.day.talentPoints += talents;
      this.day.arenaPoints += arena;
    }
    // Capture first clear before advancing the campaign. A reward redraw reuses this receipt.
    if (r.mode === 'campaign' && r.victory && r.stageNumber === 3 && a.stage <= 3 &&
        !d.bounties[this.bountyDate()]) r.bountyInvite = true;
    // The match receipt owns this grant. Doubling rewards never repeats it.
    if (this.unlockAll && r.reason !== '认输') {
      d.skyArrowCount++;
      r.rewards.skyArrow = 1;
    }
    // A separate account-wide grant closes the two-match gap, even on two losses.
    if (d.introMatches < 2) {
      d.introIncome += r.rewards.arenaPoints;
      if (++d.introMatches === 2) {
        r.rewards.welcomeBonus = Math.max(0, 220 - d.introIncome);
        d.arenaPoints += r.rewards.welcomeBonus;
        this.day.arenaPoints += r.rewards.welcomeBonus;
      }
    }
    if (!this.introduced && r.mode === 'campaign' && r.stageNumber === 1 && r.reason !== '认输') {
      d.firstStep = 'talent';
      if (r.victory && a.stage === 1) d.stage2Lesson = r.playerFaction;
    }
    a.matches++;
    this.day.matches++;
    if (r.victory) {
      a.wins++;
      this.day.wins++;
      if (r.mode === 'campaign') a.stage = Math.max(a.stage, r.stageNumber + 1);
    }
    r.rewards.trophyDelta = Math.max(-a.rating, r.rewards.trophyDelta);
    a.rating += r.rewards.trophyDelta;
    d.history.unshift({ ...structuredClone(r), date: d.date });
    d.history.length = Math.min(d.history.length, 40);
    this.save();
  }
  private check(p: Placement, ctx: Context) {
    const d = this.data;
    if (d.adsWatchedToday >= DAILY_AD_LIMIT) return AD_LIMIT_MESSAGE;
    switch (p) {
      case 'arrow':
        return this.day.arrow ? '今日补给已领取，明日再来' : !this.unlockAll && d.skyArrowCount >= ARROW_CAP ? '箭袋已满' : '';
      case 'training':
        return this.army.cards[ctx.id ?? 0]?.owned ? '' : '请选择已拥有的卡牌';
      case 'double':
        return !ctx.report ||
          d.history[0]?.matchId !== ctx.report.matchId ||
          !d.history[0].rewards?.drops ||
          d.history[0].rewards.doubled
          ? '本局奖励已结算'
          : '';
      default:
        return '未开放的激励';
    }
  }
  async watchRewardedAd(placement: Placement, ctx: Context, play: () => Promise<boolean>) {
    if (this.busy) return { ok: false, message: '激励进行中' };
    this.busy = true;
    try {
      this.refresh();
      const error = this.check(placement, ctx);
      if (error) return { ok: false, message: error };
      if ((await play()) !== true) return { ok: false, message: '未完成播放，未消耗激励次数' };
      const apply = () => {
        this.refresh();
        const error = this.check(placement, ctx);
        if (error) return { ok: false, message: error };
        const d = this.data;
        let message = '';
        switch (placement) {
          case 'arrow':
            d.dailyAdArrowClaimedDate = d.date;
            this.day.arrow = true;
            d.skyArrowCount++;
            message = '一支穿云箭 ×1 已放入箭袋';
            break;
          case 'training':
            this.army.cards[ctx.id!].shards += 9;
            d.talentPoints += 4;
            message = UNITS[ctx.id!].name + ' 碎片 +9 · 天赋点 +4';
            break;
          case 'double': {
            const { rewards } = d.history[0];
            this.grant(rewards);
            rewards.doubled = true;
            rewards.arenaPoints *= 2;
            rewards.talentPoints *= 2;
            rewards.heroShards *= 2;
            for (const id in rewards.drops) rewards.drops[id] *= 2;
            Object.assign(ctx.report!.rewards, rewards);
            message = '竞技点、天赋点和碎片均已翻倍';
            break;
          }
        }
        d.adsWatchedToday++;
        d.totalAdsWatched++;
        this.day.ads++;
        this.save();
        return { ok: true, message };
      };
      return await (globalThis.navigator?.locks?.request(KEY, apply) ?? apply());
    } catch {
      return { ok: false, message: '激励暂不可用，请稍后重试' };
    } finally {
      this.busy = false;
    }
  }
}

export function warbandFloor(store: PlayerStore) {
  let level = 1, power = 1, core = 0, command = 0;
  for (const f of ['horde', 'alliance'] as const) {
    const army = store.data[f];
    if (army.deck.length !== 8) continue;
    const cards = army.deck.map(id => army.cards[id]);
    if (!cards.every(card => card?.owned)) continue;
    level = Math.max(level, cards.reduce((sum, c) => sum + c.level, 0) / 8);
    power = Math.max(power, cards.reduce((sum, c) => sum + (c.legacyFloor ?? c.level), 0) / 8);
    core = Math.max(core, coreNodes(cards.map(c => c.mask & FULL_CARD)));
    command = Math.max(command, countLit(army.command & FULL_COMMAND));
  }
  return {
    floorLevel: clamp(Math.round(level), 1, MAX_LEVEL),
    floorPower: clamp(power, 1, MAX_LEVEL),
    floorCore: clamp(Math.floor(core), 0, 11),
    floorCmd: clamp(command, 0, 18),
  };
}

function syncMask(own: number, limit: number, target: number, nodes: readonly number[]) {
  let mask = own & limit, count = countLit(mask);
  for (const i of nodes) {
    if (count >= target) break;
    if (lit(mask, i)) continue;
    mask |= 1 << i;
    count++;
  }
  return mask;
}

export function dutyLoanStore(store: PlayerStore, dutyId: number): PlayerStore | undefined {
  if (!duty(store.bountyDate()).includes(dutyId)) return;
  const { faction } = order(dutyId, store.faction);
  if (faction !== store.faction) return;
  const deck = dutyDeck(dutyId, faction);
  if (deck.length !== 8 || !deck.every(id => store.army.cards[id]?.owned)) return;

  // Freeze the warband at entry. Refresh can replace both armies and their cards.
  const { floorLevel, floorPower, floorCore, floorCmd } = warbandFloor(store);
  const level = (id: number) => deck.includes(id) ? Math.max(store.level(id), floorLevel) : store.level(id);
  const powerLevel = (id: number) => deck.includes(id) ? Math.max(store.powerLevel(id), floorPower) : store.powerLevel(id);
  const mask = (id: number) => id === 0 ? syncMask(store.army.command, FULL_COMMAND, floorCmd, COMMAND_ORDER)
    : deck.includes(id) ? syncMask(store.mask(id), FULL_CARD, floorCore, CARD_ORDER) : store.mask(id);
  const stats = (id: number) => deck.includes(id)
    ? combatStats(UNITS[id], powerLevel(id), mask(id), mask(0)) : store.stats(id);

  const cards = new Proxy(store.army.cards, {
    get(_, key) {
      const id = typeof key === 'string' ? Number(key) : NaN;
      const live = store.data[faction].cards;
      if (!deck.includes(id)) return Reflect.get(live, key);
      return { ...live[id], level: level(id), legacyFloor: powerLevel(id), mask: mask(id) };
    },
  });
  const army = new Proxy(store.army, {
    get(_, key) {
      if (key === 'deck') return deck.slice();
      if (key === 'cards') return cards;
      if (key === 'command') return mask(0);
      return Reflect.get(store.data[faction], key);
    },
  });
  const data = new Proxy(store.data, {
    get: (_, key) => key === faction ? army : Reflect.get(store.data, key),
  });
  return new Proxy(store, {
    get(real, key) {
      if (key === 'data') return data;
      if (key === 'army') return army;
      if (key === 'deck') return deck.slice();
      if (key === 'level') return level;
      if (key === 'powerLevel') return powerLevel;
      if (key === 'mask') return mask;
      if (key === 'stats') return stats;
      // All persistence, including saves triggered inside other methods, uses the real receiver.
      const value = Reflect.get(real, key);
      return typeof value === 'function' ? value.bind(real) : value;
    },
  });
}

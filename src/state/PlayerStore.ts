import { FACTION_THEMES } from '../config/brand';
import { STARTERS, ROSTER, UNITS, NEUTRAL_IDS, FACTION_STARTER_RED, DAY2_RED_ID, DAY3_RED_ID, archetypes } from '../data/units';
import { CARD_PRICE, MAX_LEVEL, SHARD_PRICE, TALENT_PRICE, shardCost } from '../data/economy';
import { combatStats, levelAt, lit, tree } from '../data/talents';
import { storageGet, storageSet } from '../platform/minigameAdapter';
import type { BattleSettlementReport as Report, FactionId, MatchRewards } from '../types';

export const DAILY_AD_LIMIT = 10,
  ARROW_CAP = 2,
  PLAYABLE_UNLOCK_ALL = true,
  KEY = 'azeroth.frontlines.v4';
export const AD_LIMIT_MESSAGE = '今日激励已达 10/10，明日零点重置。继续对战仍可获得全部基础奖励。';
export type Placement = 'arrow' | 'double' | 'training';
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
type Card = { owned: boolean; level: number; mask: number; shards: number };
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
function army(f: FactionId, old: any, legacy: boolean, unlockAll: boolean) {
  const cards: Record<number, Card> = {};
  const previous: number[] = Array.isArray(old?.deck) ? old.deck : [];
  for (const { id } of ROSTER[f]) {
    const c = old?.cards?.[id] ?? old?.heroes?.[id];
    const owned =
      unlockAll ||
      STARTERS[f].includes(id) ||
      !!c?.owned ||
      (legacy && (previous.includes(id) || c?.xp > 0 || c?.mask > 0 || c?.level > 0));
    cards[id] = {
      owned,
      shards: num(c?.shards),
      level: Math.max(1, num(c?.level, MAX_LEVEL, levelAt(num(c?.xp)))),
      mask: num(c?.mask, 4095),
    };
  }
  const deck = [...new Set([...previous, ...STARTERS[f]])]
    .filter((id) => Number.isInteger(id) && cards[id]?.owned)
    .slice(0, 8);
  return {
    deck,
    cards,
    command: num(old?.command, 0x3ffff),
    stage: Math.max(1, num(old?.stage, Number.MAX_SAFE_INTEGER - 1, 1)),
    rating: num(old?.rating, 1e7),
    wins: num(old?.wins),
    matches: num(old?.matches),
  };
}
function restore(storage: Storage, unlockAll: boolean) {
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
  return {
    faction: (s.faction === 'alliance' ? 'alliance' : 'horde') as FactionId,
    factionChosen: !!s.factionChosen,
    muted: !!s.muted,
    track: num(s.track, 7),
    loginDays: Math.max(num(s.loginDays), Array.isArray(s.days) ? s.days.length : 0),
    horde: army('horde', s.horde, !current, unlockAll),
    alliance: army('alliance', s.alliance, !current, unlockAll),
    arenaPoints: num(s.arenaPoints),
    talentPoints: num(s.talentPoints ?? s.talentTomes),
    introMatches: num(s.introMatches, 2),
    introIncome: num(s.introIncome, 280),
    skyArrowCount: num(s.skyArrowCount, ARROW_CAP),
    date: String(s.date ?? ''),
    dailyFreeArrowClaimedDate: String(s.dailyFreeArrowClaimedDate ?? ''),
    dailyAdArrowClaimedDate: String(s.dailyAdArrowClaimedDate ?? ''),
    adsWatchedToday: num(s.adsWatchedToday, 10),
    totalAdsWatched: num(s.totalAdsWatched),
    days: (Array.isArray(s.days) ? s.days : []) as Day[],
    history: (Array.isArray(s.history) ? s.history : []) as (Report & { date: string })[],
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
    this.data = restore(storage, unlockAll);
    this.daily();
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
      if (!a || !b) continue;
      const merged: Card = {
        owned: a.owned || b.owned,
        level: Math.max(a.level, b.level),
        shards: Math.max(a.shards, b.shards),
        mask: a.mask | b.mask,
      };
      this.data[source].cards[id] = { ...merged };
      this.data[other].cards[id] = { ...merged };
    }
  }
  save() {
    this.syncNeutrals();
    this.storage.set(KEY, JSON.stringify(this.data));
  }
  refresh() {
    Object.assign(this.data, restore(this.storage, this.unlockAll));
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
      arrowsUsed: num(prior?.arrowsUsed, 2, same ? Math.max(0, 1 + Number(arrow) - d.skyArrowCount) : 0),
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
    }
    d.skyArrowCount = Math.max(0, 1 + Number(arrow) - day.arrowsUsed);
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
      canClaimArrow: !this.day.arrow && adsWatchedToday < 10 && skyArrowCount < ARROW_CAP,
    };
  }
  switchFaction(f: FactionId) {
    this.data.faction = f;
    this.data.factionChosen = true;
    const redId = FACTION_STARTER_RED[f];
    const gifted = !this.data[f].cards[redId].owned ? UNITS[redId] : undefined;
    this.data[f].cards[redId].owned = true;
    this.save();
    return gifted;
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
  autoDeck() {
    const candidates = this.owned;
    const score = (u: (typeof candidates)[number]) => {
      const s = this.stats(u.id);
      return Math.sqrt((s.finalHp * s.finalAtk) / s.interval) / Math.pow(u.elixirCost, 0.72);
    };
    candidates.sort((a, b) => score(b) - score(a));
    const ids = new Set<number>();
    const pick = (test: (u: (typeof candidates)[number]) => boolean) => {
      const unit = candidates.find(test);
      if (unit && ids.size < 8) ids.add(unit.id);
    };
    for (const type of archetypes) pick((u) => u.archetype === type);
    pick((u) => u.roleClass === 'tank');
    pick((u) => u.elixirCost === 2);
    pick((u) => u.canTargetAir && u.elixirCost <= 3);
    for (const u of candidates) if (ids.size < 8) ids.add(u.id);
    this.army.deck = [...ids];
    this.save();
  }
  level(id: number) {
    const u = UNITS[id];
    return (u.isNeutral ? this.army : this.data[u.faction]).cards[id].level;
  }
  stats(id: number) {
    const u = UNITS[id],
      a = u.isNeutral ? this.army : this.data[u.faction];
    return combatStats(u, a.cards[id].level, a.cards[id].mask, a.command);
  }
  mask(id: number) {
    return id ? this.army.cards[id].mask : this.army.command;
  }
  upgrade(id: number) {
    const card = this.army.cards[id];
    if (!card?.owned) return false;
    const cost = shardCost(card.level, UNITS[id].rarity);
    if (!cost || card.shards < cost) return false;
    card.level++;
    card.shards -= cost;
    this.save();
    return true;
  }
  redeem(kind: 'card' | 'shards' | 'talent', id = 0) {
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
    if (!cost || d.arenaPoints < cost) return false;
    d.arenaPoints -= cost;
    if (kind === 'card') card.owned = true;
    if (kind === 'shards') card.shards += 15;
    if (kind === 'talent') d.talentPoints += 6;
    this.save();
    return true;
  }
  get reds() {
    return [UNITS[FACTION_STARTER_RED[this.faction]], UNITS[DAY2_RED_ID], UNITS[DAY3_RED_ID]];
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
    const hero = this.reds.find((u) => u.id === id) ?? this.reds[0];
    this.army.cards[hero.id].shards += 45;
    d.talentPoints += 12;
    this.day.gift = true;
    this.save();
    return hero.name + ' · 专属碎片 +45 · 天赋点 +12';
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
    this.save();
    return true;
  }
  consumeArrow() {
    this.refresh();
    if (!this.data.skyArrowCount || this.day.arrowsUsed >= ARROW_CAP) return false;
    this.day.arrowsUsed++;
    this.data.skyArrowCount--;
    this.save();
    return true;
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
    // A separate account-wide grant closes the two-match gap, even on two losses.
    if (d.introMatches < 2) {
      d.introIncome += r.rewards.arenaPoints;
      if (++d.introMatches === 2) {
        r.rewards.welcomeBonus = Math.max(0, 220 - d.introIncome);
        d.arenaPoints += r.rewards.welcomeBonus;
        this.day.arenaPoints += r.rewards.welcomeBonus;
      }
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
        return this.day.arrow ? '今日补给已领取，明日再来' : d.skyArrowCount >= ARROW_CAP ? '箭袋已满' : '';
      case 'training':
        return this.army.cards[ctx.id ?? 0]?.owned ? '' : '请选择已拥有的卡牌';
      case 'double':
        return !ctx.report ||
          d.history[0]?.matchId !== ctx.report.matchId ||
          !d.history[0].rewards.drops ||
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

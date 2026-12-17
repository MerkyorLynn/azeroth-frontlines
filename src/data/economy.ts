import type { FactionId, MatchRewards, RarityTier } from '../types';
import { formation } from './bonds';
import { FACTION_STARTER_RED, ROSTER } from './units';

export const CARD_PRICE = [0, 60, 110, 170, 220, 520] as const;
export const SHARD_PRICE = 75,
  TALENT_PRICE = 60,
  MAX_LEVEL = 15;
// A full supply buys all fourteen steps. The old save scale is independent of the live cap.
export const fromLegacy = (lv: number) => 1 + (Math.max(1, Math.min(30, lv)) - 1) * 14 / 29;
export const shardCost = (level: number, _rarity: RarityTier) =>
  level >= MAX_LEVEL ? 0 : level < 5 ? 2 : level < 10 ? 3 : level < 14 ? 4 : 6;

// Victory points scale with crowns. Even a zero-crown loss pays a full base award.
export function matchRewards(
  f: FactionId,
  deck: number[],
  victory: boolean,
  crowns: number,
  delta: number,
  openingCampaign = false,
): MatchRewards {
  const drops: Record<number, number> = {},
    heroShards = victory ? 12 : 6;
  const start = Math.floor(Math.random() * 8);
  // Preserve the total and the last rare roll. A full team shares at least
  // eight of twelve victory shards (four of six even on a loss).
  const teams = openingCampaign ? formation(deck) : undefined;
  const priority = teams ? deck.filter(id => id === FACTION_STARTER_RED[f] || teams.get(id)?.full) : [];
  const focus = priority.length >= 4 ? Math.ceil(heroShards * .6) : 0;
  for (let i = 0; i < heroShards - 1; i++) {
    const id = i < focus ? priority[(start + i) % priority.length] : deck[(start + i) % deck.length];
    drops[id] = (drops[id] || 0) + 1;
  }
  const featured = ROSTER[f].filter((u) => u.rarity >= 4);
  const bonus = featured[Math.floor(Math.random() * featured.length)].id;
  drops[bonus] = (drops[bonus] || 0) + 1;
  return {
    arenaPoints: victory ? 100 + 25 * Math.max(1, Math.min(3, crowns)) : 65 + 12 * Math.min(2, crowns),
    talentPoints: victory ? 5 : 3,
    heroShards,
    drops,
    trophyDelta: delta,
    doubled: false,
    welcomeBonus: 0,
  };
}

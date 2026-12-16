import { BONDS, type HeroBond } from '../data/bonds';
import { healthy } from '../data/rivals';
import { DAY2_RED_ID, DAY3_RED_ID, isExpansion, isPost, UNITS } from '../data/units';
import type { FactionId } from '../types';
import type { PlayerStore } from './PlayerStore';

// Combat indices are stable. The stage order of the two factions is different.
const roster = (f: FactionId) => BONDS.filter(b => b.faction === f).sort((a,b) => a.stage - b.stage);
const groups = { alliance: roster('alliance'), horde: roster('horde') };
export const choices = (s: PlayerStore) => groups[s.faction];

// Preview does not depend on ownership. Only confirming a starter grants the trio.
export function starterDeck(s: PlayerStore, slot = s.army.starterBond) {
  const b = choices(s)[slot];
  const [a, partner] = b.ids;
  // The Bloodhoof front line already has two durable units. Put its
  // building specialist ahead of the reserve infantry.
  const [tank, back, reserve, cycle] = s.faction === 'horde'
    ? (slot === 2 && s.army.cards[114].owned ? [103,104,114,101] :
        [103,104,105,s.army.cards[114].owned ? 114 : 101])
    : [204, 206, 203, 201];
  return [tank, back, a, s.commander.id, partner, reserve, b.bonus[0], cycle];
}

type Plan = { deck: number[]; bond?: HeroBond; strength: number };

// Use the same effective level (including legacy floors), talent and shield
// multipliers as combat. Preserve the lesson order on an untrained roster.
function strength(s: PlayerStore, id: number) {
  return s.powerLevel(id) + 10 * (s.stats(id).withShield - 1);
}
function ranked(s: PlayerStore, ids: readonly number[]) {
  return ids.filter(id => s.army.cards[id]?.owned)
    .map(id => ({ id, value: strength(s,id) }))
    .sort((a,b) => b.value - a.value).map(x => x.id);
}

// Start with the authored support slots. Substitutions must preserve a
// playable opening, a frontline, two air answers and the total cost ceiling.
function improve(s: PlayerStore, deck: number[], slots: number[], pool: number[]) {
  if (!healthy(deck)) return;
  const remaining = new Set(slots);
  for (const id of ranked(s,pool)) {
    if (!remaining.size) break;
    if (deck.includes(id)) continue;
    const u = UNITS[id];
    let best = 0, index = -1;
    for (const i of remaining) {
      const old = UNITS[deck[i]];
      if (i < 4 && (u.elixirCost > 3 || (old.canTargetAir && !u.canTargetAir) ||
          (old.archetype === 'melee' && u.archetype !== 'melee'))) continue;
      const gain = strength(s,id) - strength(s,old.id);
      if (gain <= 0) continue;
      const score = gain + (u.archetype === old.archetype ? 1 : 0) +
        (u.roleClass === old.roleClass ? .4 : 0);
      if (score <= best) continue;
      const next = deck.slice();
      next[i] = id;
      if (healthy(next)) { best = score; index = i; }
    }
    if (index >= 0) {
      deck[index] = id;
      remaining.delete(index);
    }
  }
  return deck;
}

export function bondPlan(s: PlayerStore, slot: number) {
  const b = choices(s)[slot];
  const has = (id: number) => !!s.army.cards[id]?.owned;
  if (!b || !b.ids.every(has) || !has(s.commander.id)) return;
  if (s.army.stage <= 4 && slot < 4) {
    const deck = starterDeck(s,slot);
    if (deck.every(has)) return deck;
    return;
  }
  const [first,second] = b.stage === 5 ? [b.ids[1], b.ids[0]] : b.ids;
  const third = ranked(s, b.bonus)[0];
  const horde = s.faction === 'horde', fastWing = b.stage === 5 && horde;
  const trial = b.stage === 11;
  const supports = trial ? (horde ? [103,104,154,114,105,101,102] : [204,206,254,203,201,202,205])
    : fastWing ? [101,104,114,122,103,105,108]
    : horde ? [103,b.stage === 6 ? 115 : 105,114,b.stage === 7 ? 122 : 150,104,108,107,101,105]
    : [201,b.stage === 6 ? 207 : 206,203,b.stage === 7 ? 247 : 246,206,207,208,201,202];
  const cheap = s.owned.filter(u => u.elixirCost <= 3 && (trial || s.army.stage >= 11 || !isExpansion(u.id))).map(u => u.id);
  const core = s.commander.id;
  const pool = [...new Set([...supports, ...cheap])]
    .filter(id => has(id) && id !== core && id !== third && !b.ids.includes(id));
  const supportsNeeded = third ? 4 : 5;
  const overlap = core === first || core === second || core === third;
  if (pool.length < supportsNeeded + Number(overlap)) return;
  const anchor = overlap ? pool[supportsNeeded] : core;
  const deck = [first,second,pool[0],pool[1],fastWing ? anchor : pool[3],pool[2],third ?? pool[4],fastWing ? pool[3] : anchor];
  // A partially collected roster can be missing the usual tank or air support.
  if (!healthy(deck)) {
    const tank = cheap.find(id => UNITS[id].roleClass === 'tank' && !deck.includes(id));
    const air = cheap.find(id => UNITS[id].canTargetAir && !deck.includes(id));
    if (tank && !deck.some(id => UNITS[id].roleClass === 'tank')) deck[2] = tank;
    if (air && !deck.includes(air) && deck.filter(id => UNITS[id].canTargetAir).length < 2) deck[3] = air;
  }
  const slots = [2,3,5,fastWing ? 7 : 4,...(third ? [] : [6])];
  return improve(s,deck,trial ? slots.filter(i=>!isPost(deck[i])) : slots,cheap);
}

function balanced(s: PlayerStore) {
  const melee = ranked(s,[DAY2_RED_ID,DAY3_RED_ID])[0];
  if (!melee || !s.army.cards[s.commander.id]?.owned) return;
  const pool = ranked(s,s.owned.filter(u => u.rarity < 5 && (s.army.stage >= 11 || !isExpansion(u.id))).map(u => u.id));
  const deck = [s.commander.id,melee];
  const take = (test: (u: typeof UNITS[number]) => boolean) => {
    const id = pool.find(id => !deck.includes(id) && test(UNITS[id]));
    if (id) deck.push(id);
  };
  take(u => u.elixirCost <= 3 && u.roleClass === 'tank' && u.archetype === 'melee');
  take(u => u.elixirCost <= 3 && u.canTargetAir);
  take(u => u.elixirCost <= 3 && u.archetype === 'siege');
  for (const cap of [2,3,4]) {
    for (const id of pool) if (deck.length < 8 && UNITS[id].elixirCost <= cap && !deck.includes(id)) deck.push(id);
  }
  if (deck.length !== 8) return;
  const [ranged,front,block,air,siege,...flex] = deck;
  return improve(s,[block,air,siege,ranged,front,...flex],[5,6,7],pool);
}

export function deckPlans(s: PlayerStore) {
  const plans: Plan[] = [];
  if ((s.army.stage < 2 && !s.pastIntro) || s.data.firstStep === 'deck') return plans;
  const stage = s.army.stage;
  choices(s).forEach((bond,slot) => {
    if (stage <= 10 && bond.stage === 11) return;
    const deck = bondPlan(s,slot);
    if (!deck) return;
    const core = deck.filter(id => bond.ids.includes(id) || bond.bonus.includes(id));
    plans.push({ deck,bond,strength: core.reduce((sum,id) => sum + strength(s,id),0) / core.length });
  });
  if (stage < 5) {
    const start = plans.findIndex(p => p.bond === choices(s)[s.army.starterBond]);
    return start <= 0 ? plans : plans.slice(start).concat(plans.slice(0,start));
  }
  if (stage <= 8) plans.sort((a,b) => Number(b.bond!.stage === stage) - Number(a.bond!.stage === stage));
  else if (stage === 11 || stage === 12) plans.sort((a,b) =>
    Number(b.bond!.stage === 11) - Number(a.bond!.stage === 11) || b.strength - a.strength);
  else plans.sort((a,b) => b.strength - a.strength);
  const deck = balanced(s);
  if (deck) plans.push({deck,strength:0});
  return plans;
}

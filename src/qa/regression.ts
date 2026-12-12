// Pure fixtures, including in the browser. Never write the live player profile or play ads.
import { CombatSim } from '../engine/CombatSim';
import { ground, inRiver, screenX, screenZ, displace, PRINCESS_Z, KING_Z } from '../engine/geometry';
import { initial, perft } from '../engine/Chess';
import { PlayerStore, memoryStore } from '../state/PlayerStore';
import { verifyPowerCeiling, tree } from '../data/talents';
import { ROSTER, UNITS, archetypes } from '../data/units';
import { ARENAS, stageArena, ladderArena } from '../data/arenas';
import { matchRewards } from '../data/economy';
import { portraits } from '../data/sprites';
import { SKILLS } from '../data/skills';

function check(condition: unknown, msg: string) {
  if (!condition) throw Error(msg);
}
export async function verifyIntegration() {
  let date = '2026-01-01';
  const playable = new PlayerStore(() => date, memoryStore());
  check(
    playable.data.horde.cards[136].owned &&
      playable.data.horde.cards[144].owned &&
      playable.data.horde.cards[145].owned &&
      playable.data.alliance.cards[244].owned &&
      playable.data.alliance.cards[144].owned &&
      playable.data.alliance.cards[145].owned &&
      playable.owned.length === 51,
    'playable all unlocked on entry',
  );
  playable.switchFaction('alliance');
  check(playable.owned.length === 51 && playable.equip(244, 0) && playable.equip(144, 1) && playable.equip(145, 2), 'playable triple red equip');
  check(
    playable.claimGift(144) &&
      playable.data.alliance.cards[144].shards === 45 &&
      playable.data.horde.cards[144].shards === 45 &&
      playable.data.talentPoints === 12,
    'playable day1 red bundle',
  );
  const memory = memoryStore(),
    store = new PlayerStore(() => date, memory, false);
  const { rows, ...power } = verifyPowerCeiling();
  const units = Object.values(UNITS);
  const unique = new Set(units.map((u) => portraits[u.kit].sheet.name + '/' + portraits[u.kit].row)).size;
  const pyramid = (list: typeof units) => [5, 4, 3, 2, 1].map((r) => list.filter((u) => u.rarity === r).length);
  const starters: number[][] = [];
  for (const f of ['horde', 'alliance'] as const) {
    const gifted = store.switchFaction(f);
    check(gifted?.id === (f === 'horde' ? 136 : 244), 'day1 starter red ' + f);
    starters.push([...store.deck]);
    check(pyramid(store.roster).join() === '3,5,10,17,16', 'pyramid ' + f);
    check(
      store.owned.length === 9 &&
        store.army.cards[f === 'horde' ? 136 : 244].owned &&
        !store.army.cards[144].owned &&
        !store.army.cards[145].owned &&
        store.deck.length === 8 &&
        store.deck.every((id) => UNITS[id].rarity === 1),
      'starter ' + f,
    );
    check(
      store.roster.length === 51 && store.roster.every((u) => !!SKILLS[u.id]),
      'id ' + f,
    );
    check(
      archetypes.every((type) => store.roster.some((u) => u.archetype === type)),
      'coverage',
    );
    check(!store.equip(144, 0) && !store.learn(144, 0) && !store.equip(145, 0), 'locked');
  }
  check(
    unique === 100 &&
      units.every((u) =>
        u.rarity === 1
          ? [2, 3].includes(u.elixirCost)
          : u.rarity === 4
            ? u.elixirCost >= 4 && u.elixirCost <= 6
            : u.rarity !== 5 || [6, 7].includes(u.elixirCost),
      ),
    'roster',
  );
  check(power.pass && rows.every((r) => tree(r.id).length === 12) && tree(0).length === 18, 'power or nodes');
  check(
    ARENAS.length === 6 &&
      ARENAS.every(
        (a, i) => stageArena(10 * i + 1) === a && stageArena(10 * i + 10) === a && ladderArena(a.cups) === a,
      ),
    'arena progression',
  );
  check(perft(initial(), 1, 3) === 8902, 'chess move generation');
  store.switchFaction('horde');
  const match = () => new CombatSim(store, { ai: false });
  const sim = match(),
    paid = async () => true;
  check(
    sim.fireSkyArrow() &&
      !sim.fireSkyArrow() &&
      sim.energy === 5 &&
      sim.units.length === 4 &&
      new Set(sim.units.map((u) => u.lane)).size === 2,
    'flare',
  );
  check(
    sim.units.every((u) => u.haste === 3 && u.level === 1),
    'haste',
  );
  const loss = sim.settle(false);
  sim.settle(true);
  check(store.data.arenaPoints === 55 && store.data.talentPoints === 2 && loss.rewards.heroShards === 5, 'loss');
  const second = match().settle(false);
  check(store.data.arenaPoints === 220 && second.rewards.welcomeBonus === 110, 'two-loss guarantee');
  check(store.redeem('card', 134) && !store.redeem('card', 134) && store.data.arenaPoints === 0, 'gold');
  check(!store.redeem('shards', 144) && !store.redeem('card', 244), 'foreign or locked');
  const win = match();
  win.crowns[0] = 3;
  const report = win.settle(true);
  check(store.data.arenaPoints === 140 && report.rewards.talentPoints === 4 && report.rewards.heroShards === 10, 'win');
  check(!(await store.watchRewardedAd('double', { report }, async () => false)).ok && !store.day.ads, 'cancel');
  check(
    (await store.watchRewardedAd('double', { report }, paid)).ok &&
      !(await store.watchRewardedAd('double', { report }, paid)).ok,
    'double once',
  );
  check(
    store.data.arenaPoints === 280 && Object.values(report.rewards.drops).reduce((sum, v) => sum + v, 0) === 20,
    'double drops',
  );
  check(store.redeem('shards', 134) && store.redeem('talent') && store.data.arenaPoints === 145, 'packs');
  for (const victory of [true, false])
    for (const crowns of [0, 1, 2, 3]) {
      const r = matchRewards('horde', store.deck, victory, crowns, 0);
      check(
        r.arenaPoints === (victory ? [100, 100, 120, 140] : [55, 65, 75, 75])[crowns] &&
          Object.values(r.drops).reduce((n, q) => n + q, 0) === (victory ? 10 : 5),
        'payout',
      );
    }
  check(!store.claimGift() && store.data.horde.cards[136].owned && store.data.alliance.cards[244].owned && !store.army.cards[144].owned, 'day 1 reds only');
  const train = () => store.watchRewardedAd('training', { id: 136 }, paid);
  for (let day = 1; day <= 30; day++) {
    date = '2026-01-' + String(day).padStart(2, '0');
    store.daily();
    if (day > 1) check(store.data.skyArrowCount === 1 && store.consumeArrow(), 'new day');
    if (day === 2)
      check(
        store.claimGift() &&
          !store.claimGift() &&
          store.army.cards[144].owned &&
          store.data.alliance.cards[144].owned &&
          !store.army.cards[145].owned,
        'day 2 lich king',
      );
    if (day === 3)
      check(
        store.claimGift() &&
          !store.claimGift() &&
          store.army.cards[145].owned &&
          store.data.alliance.cards[145].owned,
        'day 3 illidan',
      );
    if (day === 4) {
      const before = store.army.cards[145].shards,
        talents = store.data.talentPoints;
      check(
        store.claimGift(145) &&
          store.army.cards[145].shards === before + 45 &&
          store.data.alliance.cards[145].shards === before + 45 &&
          store.data.talentPoints === talents + 12,
        'red bundle',
      );
    }
    check((await store.watchRewardedAd('arrow', {}, paid)).ok, 'ad arrow');
    check(
      !(await store.watchRewardedAd('arrow', {}, paid)).ok && store.consumeArrow() && !store.consumeArrow(),
      'second arrow',
    );
    while (store.day.ads < 10) check((await train()).ok, 'training');
    if (day === 1) {
      for (let i = 0; i < 29; i++) check(store.upgrade(136), 'red shards');
      for (let i = 0; i < 12; i++) check(store.learn(136, i), 'red tree');
      check(store.level(136) === 30 && !store.upgrade(136) && store.mask(136) === 4095, 'red max');
    }
    store.switchFaction('alliance');
    check(!(await store.watchRewardedAd('training', { id: 204 }, paid)).ok && store.day.ads === 10, 'shared cap');
    store.switchFaction('horde');
  }
  const reload = new PlayerStore(() => date, memory, false);
  check(reload.data.totalAdsWatched === 300 && reload.day.ads === 10 && reload.data.days.length === 30, '30 days');
  let samples = 0;
  for (const x of [-7.6, -5.4, -4.2, -2, 0, 0.5, 4.2, 7.6]) {
    const s = match(),
      a = s.spawn(0, 109, x, 8)!;
    let crossed = false;
    for (let i = 0; i < 600 && a.hp > 0; i++) {
      s.tick(1 / 30);
      samples++;
      check(!inRiver(a), 'river ' + x);
      const p = ground(screenX(a.x), screenZ(a.z));
      check(Math.hypot(a.x - p.x, a.z - p.z) < 1e-6, 'projection');
      if (a.z < -1.65) {
        crossed = true;
        break;
      }
    }
    check(crossed, 'stuck at ' + [x, a.x, a.z]);
    displace(a, -a.x, 2);
    check(!inRiver(a), 'knockback');
  }
  // Multi-unit & x2 squad bridge-crossing stress test (especially right bridge x > 0!).
  for (const laneCenter of [4.2, -4.2, 5.8, -5.8]) {
    const s = match();
    s.spawn(0, 105, laneCenter - 0.4, 5.2);
    s.spawn(0, 105, laneCenter + 0.4, 5.2);
    s.spawn(0, 101, laneCenter - 0.4, 6.1);
    s.spawn(0, 101, laneCenter + 0.4, 6.1);
    s.spawn(0, 134, laneCenter, 7.0);
    check(s.units.length === 6, 'squad crowd spawn');
    for (let i = 0; i < 480; i++) {
      s.tick(1 / 30);
      for (const u of s.units) check(!inRiver(u), 'crowd river ' + laneCenter);
      if (s.units.every((u) => u.z < -1.65)) break;
    }
    check(
      s.units.every((u) => u.z < -1.65),
      'squad jammed at bridge ' + laneCenter + ': ' + JSON.stringify(s.units.map((u) => [u.x.toFixed(2), u.z.toFixed(2)])),
    );
  }
  const duel = match(),
    king = duel.keeps[1];
  check(!king.active && !duel.canDeploy(0, -4, -3) && king.z === -KING_Z && duel.towers[0].z === PRINCESS_Z, 'tower');
  check(duel.deploy(0, 4, 2) && duel.units.length === 2 && duel.energy === 3, 'squad');
  const air = duel.spawn(1, 247, 0, 0)!;
  duel.damage(duel.units[0], air, 99999);
  check(air.hp === air.maxHp && inRiver(air), 'air');
  duel.damage(duel.keeps[0], duel.towers[3], 99999);
  check(
    king.active &&
      duel.crowns[0] === 1 &&
      duel.canDeploy(0, -4, -4.2) &&
      !duel.canDeploy(0, 4, -4.2) &&
      !duel.canDeploy(0, -4, -4.3),
    'pocket',
  );
  duel.damage(duel.keeps[0], king, 99999);
  check(duel.result?.victory && duel.result.crowns[0] === 3, 'instant win');
  const tie = match();
  tie.tick(120);
  check(tie.overtime && tie.remaining === 60, 'overtime');
  tie.damage(tie.keeps[1], tie.towers[1], 99999);
  check(tie.result?.reason === '加时绝杀', 'sudden death');
  const combat = verifyCombat(),
    collection = verifyCollection();
  return {
    pass: true,
    combat,
    collection,
    unique,
    pyramid: pyramid(units),
    horde: pyramid(ROSTER.horde),
    alliance: pyramid(ROSTER.alliance),
    starters,
    power,
    archetypes,
    arenas: ARENAS.length,
    dayOneGold: 134,
    redMax: reload.level(136),
    ads: reload.data.totalAdsWatched,
    adCap: reload.day.ads,
    arrows: reload.day.arrowsUsed,
    riverSamples: samples,
    chessPerft: 8902,
  };
}

export function verifyCombat() {
  const store = new PlayerStore(() => '2026-01-01', memoryStore());
  const make = () => new CombatSim(store, { ai: false });
  let positions = 0,
    actors = 0;
  for (const u of Object.values(UNITS)) {
    const side = u.faction === 'horde' ? 0 : 1,
      sign = side ? -1 : 1;
    const s = make(),
      a = s.spawn(side, u.id, 4.2, sign * 2.4)!;
    check(a.unit === u && a.isFlying === u.isFlying, 'spawn ' + u.kit);
    for (let i = 0; i < 200 && a.hp > 0; i++) {
      s.tick(1 / 15);
      for (const v of s.units) {
        check(Number.isFinite(v.x + v.z + v.hp + v.atk + v.cd) && (v.isFlying || !inRiver(v)), 'move ' + v.unit!.kit);
        positions++;
      }
    }
    check(a.strikes > 0, 'failed to attack ' + u.kit);
    actors++;
  }
  for (const id of [101, 105, 201, 205]) {
    const s = make(),
      side = id < 200 ? 0 : 1;
    s.queues[side][0] = id;
    check(s.deploy(0, 4, side ? -2 : 2, side) && s.units.length === 2 && s.spent[side] === 2, 'pair ' + id);
  }
  const test = make();
  const immune = test.spawn(0, 248, 0, 4)!,
    mage = test.spawn(1, 207, 0, -4)!;
  test.damage(mage, immune, 9999);
  check(immune.hp === immune.maxHp, 'spell immune');
  const revive = test.spawn(0, 127, 1, 4)!;
  test.damage(mage, revive, 9999);
  check(revive.revived && revive.hp > 0, 'revive');
  test.tick(1);
  test.damage(mage, revive, 9999);
  check(!revive.hp, 'single revive');
  check(!UNITS[145].isFlying && UNITS[145].archetype === 'melee' && UNITS[145].canTargetAir && UNITS[145].assassinDash, 'grounded illidan');
  check(!!test.spawn(0, 144, -2, 4) && !!test.spawn(1, 144, -2, -4) && !!test.spawn(1, 145, 2, -4), 'neutral both sides');
  const siege = make(),
    vehicle = siege.spawn(0, 150, -4.2, 2)!;
  const defender = siege.spawn(1, 203, -4.2, -2.2)!;
  siege.tick(0.1);
  check(
    vehicle.strikes === 1 &&
      vehicle.ledger!.damageDealt === vehicle.ledger!.siegeDamage &&
      siege.towers[3].hp < 2100 &&
      defender.hp === defender.maxHp,
    'siege',
  );
  const raid = make(),
    air = raid.spawn(0, 147, 0, 2.1)!;
  raid.tick(1.7);
  check(air.isFlying && inRiver(air), 'flight crossing');
  const groundUnit = raid.spawn(0, 101, 0, 2)!;
  displace(groundUnit, 0, -8);
  check(groundUnit.z > 1.6, 'river tunnelling');
  check(!raid.canDeploy(0, 0, 1.6) && !raid.canDeploy(0, 8, 4) && !raid.canDeploy(0, 0, 13), 'turf');
  const charge = make(),
    knight = charge.spawn(1, 249, -4.2, -10)!;
  charge.tick(2);
  check(knight.charged, 'knight charge');
  const boss = new CombatSim(store, { stage: 61, ai: false });
  check(boss.arena.id === 'icecrown' && boss.stage === 61, 'endless');
  const lane = make();
  lane.spawn(0, 143, 0, 4);
  check(lane.units.length === 2 && lane.units[1].summonName === '米莎', 'companion');
  return { actors, positions };
}

// Conservative collection budget. Only zero-crown losses, no videos or boosts.
// Claim one gift daily, switching factions after both reds have joined.
export function verifyCollection() {
  let date = '2026-01-01';
  const s = new PlayerStore(() => date, memoryStore(), false);
  for (let day = 1; day <= 30; day++) {
    date = '2026-01-' + String(day).padStart(2, '0');
    s.daily();
    s.switchFaction(day <= 3 ? 'horde' : 'alliance');
    s.claimGift();
    for (let match = 0; match < 7; match++) new CombatSim(s, { mode: 'practice', ai: false }).settle(false);
  }
  const earned = s.data.arenaPoints;
  for (const f of ['horde', 'alliance'] as const) {
    s.switchFaction(f);
    for (const u of s.roster)
      if (!s.army.cards[u.id].owned) check(u.rarity < 5 && s.redeem('card', u.id), 'monthly unlock ' + u.id);
    s.autoDeck();
    check(
      s.deck.length === 8 &&
        new Set(s.deck).size === 8 &&
        archetypes.every((t) => s.deck.some((id) => UNITS[id].archetype === t)),
      'auto deck',
    );
  }
  const owned = Object.values(UNITS).filter(
    (u) => s.data.horde.cards[u.id]?.owned || s.data.alliance.cards[u.id]?.owned,
  ).length;
  check(owned === 100 && s.data.alliance.cards[144].owned && s.data.alliance.cards[145].owned && s.data.totalAdsWatched === 0, 'month');
  return { days: 30, matches: 210, ads: 0, owned, earned, spent: earned - s.data.arenaPoints };
}

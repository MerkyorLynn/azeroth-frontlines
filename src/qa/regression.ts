// Pure fixtures, including in the browser. Never write the live player profile or play ads.
import { BANNER, CombatSim, other } from '../engine/CombatSim';
import { BANK, BRIDGE_X, ground, inRiver, screenX, screenZ, displace, PRINCESS_Z, KING_Z } from '../engine/geometry';
import { PlayerStore, memoryStore } from '../state/PlayerStore';
import { verifyPowerCeiling, tree } from '../data/talents';
import { ROSTER, UNITS, FIRST_BATTLE_DECK, archetypes } from '../data/units';
import { ARENAS, stageArena, ladderArena } from '../data/arenas';
import { matchRewards } from '../data/economy';
import { portraits } from '../data/sprites';
import { choices } from '../state/DeckPlanner';
import { SKILLS } from '../data/skills';

function check(condition: unknown, msg: string) {
  if (!condition) throw Error(msg);
}
function verifyFirstBattle() {
  let profiles = 0;
  for (const faction of ['horde', 'alliance'] as const)
    for (const trial of [true, false]) {
      const storage = memoryStore();
      const read = () => new PlayerStore(() => '2026-12-13', storage, trial);
      const s = read(),
        other = faction === 'horde' ? 'alliance' : 'horde';
      s.beginGuide(faction);
      const first = s.commander.id;
      s.beginGuide(other);
      if (trial) {
        check(s.faction === other && s.canSwitch && !s.introduced, 'trial can change its mind before claiming');
        s.beginGuide(faction);
      }
      check(
        s.canSwitch === trial && s.faction === faction && s.army.cards[first].owned === trial,
        'faction held during intro',
      );
      const raw = s.deck.join();
      const proposal = s.recommendedDeck();
      check(s.deck.join() === raw && read().deck.join() === raw, 'read-only before claiming');
      const bond = choices(s)[0], trio = [...bond.ids, bond.bonus[0]];
      check(s.acceptCommander() && !s.acceptCommander() && s.army.cards[first].owned, 'red granted exactly once');
      check(s.army.cards[first].shards === 45 && s.data.talentPoints === 12, 'red supply');
      if (!trial)
        check(
          !s.data[other].cards[other === 'horde' ? 136 : 244].owned &&
            !s.army.cards[144].owned &&
            !s.army.cards[145].owned,
          'no early red unlocks',
        );
      const preview = s.recommendedDeck();
      check(s.deck.join() === proposal.join() && read().deck.join() === preview.join() &&
        read().data.firstStep === 'deck' && trio.every(id => s.army.cards[id].shards === 15),
        'read-only preview after equipping and granting the starter once');
      s.autoDeck();
      const loaded = read();
      const [front, range, , red] = loaded.deck.map((id) => UNITS[id]);
      check(
        loaded.data.firstStep === 'ready' &&
          loaded.deck.join() === preview.join() &&
          new Set(loaded.deck).size === 8 &&
          loaded.deck.every((id) => loaded.army.cards[id]?.owned) &&
          front.roleClass === 'tank' &&
          range.canTargetAir &&
          red.id === first && trio.every((id, i) => loaded.deck[2 + 2*i] === id) &&
          front.elixirCost + range.elixirCost <= 5,
        'opener held across reload',
      );
      loaded.pauseGuide();
      new CombatSim(loaded, { mode: 'practice', ai: false }).settle(true);
      new CombatSim(loaded, { mode: 'campaign', stage: 1, ai: false }).settle(false, '认输');
      check(!read().introduced && read().canSwitch === trial, 'practice and surrender do not skip the mission');
      const combat = new CombatSim(loaded, { mode: 'campaign', stage: 1, ai: false });
      check(combat.deploy(0, 4.2, 2.5) && combat.deploy(1, 4.2, 3.3) && combat.queue[3] === first, '5-elixir opening');
      combat.settle(trial);
      const final = read();
      check(
        final.canSwitch && final.data.firstStep === 'talent' && final.learn(first, 0) && !final.learn(first, 0),
        'first reward and talent',
      );
      profiles++;
    }
  return profiles;
}
export async function verifyIntegration() {
  let date = '2026-01-01';
  const playable = new PlayerStore(() => date, memoryStore(), true);
  check(
    playable.data.horde.cards[136].owned &&
      playable.data.horde.cards[144].owned &&
      playable.data.horde.cards[145].owned &&
      playable.data.horde.cards[151].owned &&
      playable.data.alliance.cards[251].owned &&
      playable.data.alliance.cards[244].owned &&
      playable.data.alliance.cards[144].owned &&
      playable.data.alliance.cards[145].owned &&
      playable.owned.length === 55,
    'playable all unlocked on entry',
  );
  playable.switchFaction('alliance');
  check(
    playable.owned.length === 55 && playable.equip(244, 0) && playable.equip(144, 1) && playable.equip(145, 2) && playable.equip(251, 3),
    'playable four red equip',
  );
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
    check(pyramid(store.roster).join() === '4,7,11,17,16', 'pyramid ' + f);
    check(
      store.owned.length === 9 &&
        store.army.cards[f === 'horde' ? 136 : 244].owned &&
        !store.army.cards[144].owned &&
        !store.army.cards[145].owned &&
        store.deck.length === 8 &&
        store.deck.every((id) => UNITS[id].rarity === 1),
      'starter ' + f,
    );
    check(store.roster.length === 55 && store.roster.every((u) => !!SKILLS[u.id]), 'id ' + f);
    check(
      archetypes.every((type) => store.roster.some((u) => u.archetype === type)),
      'coverage',
    );
    check(!store.equip(144, 0) && !store.learn(144, 0) && !store.equip(145, 0), 'locked');
  }
  check(
    unique === 108 &&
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
  store.switchFaction('horde');
  const match = () => new CombatSim(store, { ai: false });
  const sim = match(),
    paid = async () => true;
  const openingEnergy = sim.energy;
  check(openingEnergy === 5.5, 'standard opening energy');
  check(
    sim.fireSkyArrow() &&
      !sim.fireSkyArrow() &&
      sim.energy === openingEnergy &&
      sim.units.filter(u => !u.summonName).length === 4 &&
      new Set(sim.units.filter(u => !u.summonName).map(u => u.unit!.id)).size === 4 &&
      sim.units.every(u => u.unit!.rarity === 4 && u.reinforcement && u.ledger?.key.startsWith('arrow')) &&
      new Set(sim.units.map((u) => u.lane)).size === 2,
    'flare',
  );
  check(
    sim.units.every((u) => u.haste === (u.summonName ? 0 : 3) && u.level === 1),
    'haste',
  );
  const loss = sim.settle(false);
  sim.settle(true);
  check(store.data.arenaPoints === 65 && store.data.talentPoints === 3 && loss.rewards.heroShards === 6, 'loss');
  const second = match().settle(false);
  check(store.data.arenaPoints === 220 && second.rewards.welcomeBonus === 90, 'two-loss guarantee');
  check(store.redeem('card', 134) && !store.redeem('card', 134) && store.data.arenaPoints === 0, 'gold');
  check(!store.redeem('shards', 144) && !store.redeem('card', 244), 'foreign or locked');
  const win = match();
  win.crowns[0] = 3;
  const report = win.settle(true);
  check(store.data.arenaPoints === 175 && report.rewards.talentPoints === 5 && report.rewards.heroShards === 12, 'win');
  check(!(await store.watchRewardedAd('double', { report }, async () => false)).ok && !store.day.ads, 'cancel');
  check(
    (await store.watchRewardedAd('double', { report }, paid)).ok &&
      !(await store.watchRewardedAd('double', { report }, paid)).ok,
    'double once',
  );
  check(
    store.data.arenaPoints === 350 && Object.values(report.rewards.drops).reduce((sum, v) => sum + v, 0) === 24,
    'double drops',
  );
  check(store.redeem('shards', 134) && store.redeem('talent') && store.data.arenaPoints === 215, 'packs');
  for (const victory of [true, false])
    for (const crowns of [0, 1, 2, 3]) {
      const r = matchRewards('horde', store.deck, victory, crowns, 0);
      check(
        r.arenaPoints === (victory ? [125, 125, 150, 175] : [65, 77, 89, 89])[crowns] &&
          Object.values(r.drops).reduce((n, q) => n + q, 0) === (victory ? 12 : 6),
        'payout',
      );
    }
  check(
    !store.claimGift() &&
      store.data.horde.cards[136].owned &&
      store.data.alliance.cards[244].owned &&
      !store.army.cards[144].owned,
    'day 1 reds only',
  );
  const train = () => store.watchRewardedAd('training', { id: 136 }, paid);
  for (let day = 1; day <= 30; day++) {
    date = '2026-01-' + String(day).padStart(2, '0');
    store.daily();
    if (day > 1) check(store.data.skyArrowCount === 1 && store.consumeArrow(), 'new day');
    check(store.data.horde.cards[151].owned === (day >= 4) && store.data.alliance.cards[251].owned === (day >= 4), 'trial commanders');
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
        store.claimGift() && !store.claimGift() && store.army.cards[145].owned && store.data.alliance.cards[145].owned,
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
      for (let i = 0; i < 14; i++) check(store.upgrade(136), 'red shards');
      for (let i = 0; i < 12; i++) check(store.learn(136, i), 'red tree');
      check(store.level(136) === 15 && !store.upgrade(136) && store.mask(136) === 4095, 'red max');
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
      'squad jammed at bridge ' +
        laneCenter +
        ': ' +
        JSON.stringify(s.units.map((u) => [u.x.toFixed(2), u.z.toFixed(2)])),
    );
  }
  const duel = match(),
    king = duel.keeps[1];
  check(!king.active && !duel.canDeploy(0, -4, -3) && king.z === -KING_Z && duel.towers[0].z === PRINCESS_Z, 'tower');
  check(duel.stage === 2 && duel.energy === 5, 'stage two keeps standard income');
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
  check(king.hp === king.maxHp - 120 && !duel.result, 'early keep absorbs burst');
  const weakened = match();
  weakened.keeps[1].hp = 100;
  weakened.damage(weakened.keeps[0], weakened.keeps[1], 99999);
  check(weakened.result?.victory && weakened.crowns[0] === 3, 'no early keep health floor');
  duel.elapsed = 52;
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
    introProfiles: verifyFirstBattle(),
    combat,
    banners: verifyBanners(),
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
  };
}

function verifyBanners() {
  const date = () => '2026-01-01';
  const demo = new PlayerStore(date, memoryStore(), true);
  const full = new PlayerStore(date, memoryStore(), false);
  const make = () => new CombatSim(demo, { mode: 'practice', ai: false });
  for (const sim of [
    new CombatSim(full, { mode: 'practice', banners: true }),
    new CombatSim(demo, { mode: 'practice', banners: false }),
    ...(['campaign', 'arena', 'boss_raid', 'bounty'] as const).map(
      (mode) => new CombatSim(demo, { mode, banners: true }),
    ),
  ]) {
    sim.elapsed = 10;
    sim.spawn(0, 101, BRIDGE_X, 2);
    check(!sim.hasBanners && !sim.useBanner(0, 1), 'trial mode isolation');
  }
  let lanes = 0;
  for (const side of [0, 1] as const)
    for (const lane of [-1, 1]) {
      const x = BRIDGE_X * lane,
        sign = side ? -1 : 1;
      const s = make(),
        b = s.banners[side];
      const target = other(side) * 3 + Number(lane > 0);
      const tower = s.towers[target],
        guard = s.towers[other(side) * 3 + Number(lane < 0)];
      s.elapsed = BANNER.ready;
      check(!s.useBanner(side, lane), 'empty lane');
      const air = s.spawn(side, side ? 247 : 147, x, sign * 2)!;
      // Keep the flyer present to test eligibility without adding normal ranged damage.
      air.cd = 10;
      check(!s.useBanner(side, lane) && !s.itemUsed, 'flying unit alone');
      const id = side ? 201 : 101;
      s.spawn(side, id, x - 0.31, sign * 2.1);
      s.spawn(side, id, x + 0.31, sign * 2.1);
      s.elapsed -= 0.01;
      check(!s.useBanner(side, lane), 'too early');
      s.elapsed = BANNER.ready;
      const before = s.elixir[side];
      check(!s.useBanner(side, 0) && !s.useBanner(side, -lane) && s.useBanner(side, lane), 'lane selection');
      check(
        air.rushUntil <= s.elapsed && s.elixir[side] === before && !s.useBanner(side, lane),
        'ground only and free',
      );
      check(
        s.itemUsed && b.ready === s.elapsed + BANNER.cooldown && b.until === s.elapsed + BANNER.duration,
        'banner timing',
      );
      for (let frame = 0; frame < 180 && !b.scored; frame++) {
        check(tower.hp === tower.maxHp, 'support before crossing');
        s.tick(1 / 60);
      }
      check(s.units.some((a) => !a.isFlying && -sign * a.z > BANK) && b.hits === 1, 'ground crossed');
      check(tower.maxHp - tower.hp === BANNER.support && guard.hp === guard.maxHp, 'correct target');
      s.tick(0.45);
      check(b.hits === 1 && tower.maxHp - tower.hp === BANNER.support, 'once per group');
      const bare = make();
      bare.elapsed = BANNER.ready;
      bare.towers[target].hp = 0;
      const king = bare.keeps[other(side)];
      bare.spawn(side, id, x, sign * 2.1);
      check(bare.useBanner(side, lane), 'rush after tower destroyed');
      for (let i = 0; i < 180 && !bare.banners[side].scored; i++) bare.tick(1 / 60);
      check(bare.banners[side].scored && bare.banners[side].hits === 0 && king.hp === king.maxHp, 'no support vs king');
      lanes++;
    }
  const slow = make();
  slow.elapsed = BANNER.ready;
  const soldier = slow.spawn(0, 101, BRIDGE_X, 2)!;
  soldier.root = BANNER.duration + 0.1;
  check(slow.useBanner(0, 1), 'rooted start');
  slow.tick(BANNER.duration + 4);
  check(slow.itemUsed && !slow.banners[0].hits, 'expired rush');
  slow.elapsed = slow.banners[0].ready - 0.01;
  slow.spawn(0, 101, -BRIDGE_X, 2);
  check(!slow.useBanner(0, -1), 'shared cooldown');
  slow.elapsed = slow.banners[0].ready;
  check(slow.useBanner(0, -1), 'recharge');
  const overtime = make();
  check(!overtime.itemUsed && overtime.fireSkyArrow() && overtime.itemUsed, 'arrow selects combat music');
  overtime.units.length = 0;
  overtime.tick(120);
  check(
    overtime.overtime && overtime.itemUsed && !make().itemUsed,
    'combat music outlasts overtime, resets on rematch',
  );
  const boss = new CombatSim(demo, { mode: 'boss_raid', ai: false });
  check(!boss.itemUsed && boss.fireSkyArrow(1) && boss.itemUsed, 'enemy arrow selects combat music');
  return { lanes, isolation: 6, cooldown: BANNER.cooldown, support: BANNER.support };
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
    if (u.id === 154 || u.id === 254) {
      check(a.fixed && a.strikes === 0 && a.x === 4.2 && a.z === sign*2.4 && a.hp < a.maxHp, 'stationary post ' + u.kit);
    } else check(a.strikes > 0, 'failed to attack ' + u.kit);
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
  check(
    !UNITS[145].isFlying && UNITS[145].archetype === 'melee' && UNITS[145].canTargetAir && UNITS[145].assassinDash,
    'grounded illidan',
  );
  check(
    !!test.spawn(0, 144, -2, 4) && !!test.spawn(1, 144, -2, -4) && !!test.spawn(1, 145, 2, -4),
    'neutral both sides',
  );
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
  for (const [stage, arena] of [[60, 'icecrown'], [61, 'durotar_elwynn'], [75, 'icecrown']] as const) {
    const sim = new CombatSim(store, { stage, ai: false });
    check(sim.arena.id === arena && sim.stage === stage, 'endless ' + stage);
  }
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
        s.deck.every((id,slot)=>id===FIRST_BATTLE_DECK[f][slot] && s.army.cards[id].owned) &&
        s.deck.filter(id=>UNITS[id].rarity===5).length===2 &&
        s.deck.reduce((sum,id)=>sum+UNITS[id].elixirCost,0)===28 &&
        s.deck.some(id=>UNITS[id].canTargetAir),
      'auto deck',
    );
  }
  const owned = Object.values(UNITS).filter(
    (u) => s.data.horde.cards[u.id]?.owned || s.data.alliance.cards[u.id]?.owned,
  ).length;
  check(
    owned === 108 &&
      earned === 210 * 65 + 90 && earned - s.data.arenaPoints === 11520 &&
      s.data.horde.cards[151].owned && s.data.alliance.cards[251].owned &&
      s.data.alliance.cards[144].owned &&
      s.data.alliance.cards[145].owned &&
      s.data.totalAdsWatched === 0,
    'month',
  );
  return { days: 30, matches: 210, ads: 0, owned, earned, spent: earned - s.data.arenaPoints };
}

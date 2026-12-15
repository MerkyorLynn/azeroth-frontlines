import { build } from 'esbuild';
import assert from 'node:assert/strict';

const mod = (await build({
  stdin: {
    contents: `export { Actor, CombatSim } from './src/engine/CombatSim';
      export { PlayerStore, memoryStore } from './src/state/PlayerStore';
      export { BONDS, formation } from './src/data/bonds';
      export { UNITS } from './src/data/units';
      export { getCounterMultiplier } from './src/data/counterMatrix';`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
})).outputFiles[0].text;
const { Actor, CombatSim, PlayerStore, memoryStore, BONDS, formation, UNITS, getCounterMultiplier } =
  await import('data:text/javascript;base64,' + Buffer.from(mod).toString('base64'));

const near = (x, y) => assert(Math.abs(x - y) < 1e-6, `${x} != ${y}`);
// Baseline combat budgets before the cost discount and +8% upgrade.
for (const [id, cost, hp, atk] of [
  [128, 4, 633, 127], [138, 5, 607, 130], [148, 5, 1242, 128],
  [233, 5, 1242, 128], [234, 5, 562, 120], [235, 5, 501, 148],
]) {
  const u = UNITS[id];
  assert.deepEqual([u.elixirCost, u.baseHp, u.baseAtk], [cost, Math.round(hp * 1.08), Math.round(atk * 1.08)], u.name);
}
assert.deepEqual(BONDS.map(b => b.name), ['暴风父子', '暗夜眷侣', '白银三杰', '血契兄弟', '雷霆血蹄', '银月剑星', '洛萨之子', '邪能之血', '日怒鲜血', '龙火圣契']);
assert.deepEqual(BONDS.map(b => b.stage), [5, 6, 7, 5, 7, 6, 8, 8, 11, 11]);
const members = new Set();
for (const b of BONDS) {
  assert.equal(b.foeTag, b.stage === 11 ? (b.faction==='alliance'?'日怒鲜血阵':'龙火圣契阵') : ['首领试锋消耗阵', '黑石重甲铁壁阵', '暗影双路疾袭阵', '风暴空骑攻城阵'][b.stage - 5]);
  assert(b.counterTip.trim());
  for (const id of [...b.ids, ...b.bonus]) {
    assert.equal(UNITS[id].faction, b.faction);
    assert(!members.has(id), 'overlapping formation ' + id);
    members.add(id);
  }
}
const gold = Object.values(UNITS).filter(u => u.rarity === 4);
assert.equal(members.size, 32);
assert.equal(gold.length, 14);
for (const u of gold) assert(members.has(u.id), u.name);

let cases = 0;
for (const i of [6, 7]) for (const full of [false, true]) for (const side of [0, 1]) {
  const b = BONDS[i], alliance = i === 6;
  const [lead, partner] = b.ids, [third] = b.bonus;
  const deck = [...b.ids, ...(full ? [third] : []), ...(alliance ? [201, 202, 204, 205, 206, 207] : [101, 102, 103, 104, 105, 106])].slice(0, 8);
  const store = new PlayerStore(() => '2026-12-14', memoryStore(), true);
  store.switchFaction(alliance !== !!side ? 'alliance' : 'horde');
  if (!side) store.army.deck = deck;
  const game = new CombatSim(store, { stage: 8, ai: false, seed: 7 });
  // Keep the opposing fixture independent of the current campaign's AI draft.
  if (side) game.formations[1] = formation(deck);
  const spawn = (id, guard = false, summon = '') => game.spawn(side, id, 4, side ? -7 : 7, guard, summon);
  const a = spawn(lead), twin = spawn(lead);
  assert(!spawn(partner, true).bond && !spawn(partner, false, '分身').bond);
  assert(!a.bondActive && !twin.bondActive);
  assert.equal(a.bondFull, full);
  const hp = a.maxHp, speed = a.speed, shield = a.shield;
  a.hp = hp * .4;
  const mate = spawn(partner);
  assert(a.bonded(i) && mate.bonded(i) && twin.bonded(i));
  near(a.maxHp, hp * (full && !alliance ? 1.12 : 1));
  near(a.hp, a.maxHp * .4);
  near(a.speed, speed * (full && alliance ? 1.12 : 1));
  near(a.shield, shield + (full && alliance ? hp * .1 : 0));
  const enemy = game.keeps[1 - side];
  game.strike(a, enemy);
  near(a.cd, a.interval / (full && alliance ? 1.12 : 1));

  // A stationary test target also allows a revive check regardless of faction.
  const target = id => {
    const t = new Actor(1 - side, -4, 0, 'unit');
    t.unit = UNITS[id];
    t.hp = t.maxHp = 2000;
    t.armor = t.unit.armorType;
    return t;
  };
  const damage = (attacker, id, strike, multiplier) => {
    const t = target(id);
    game.damage(attacker, t, 100, '', strike);
    near(t.maxHp - t.hp, 100 * getCounterMultiplier(attacker.unit.attackType, t.armor) * multiplier);
  };
  damage(a, 101, 'basic', 1.16);
  damage(a, 122, 'skill', 1.16); // Air, range and spell must never stack.
  damage(mate, 101, 'basic', alliance ? 1.16 : 1);
  damage(mate, 101, 'skill', 1.16);
  if (!alliance) {
    const hurt = a.hp;
    const reviver = target(127);
    game.damage(a, reviver, 1e6);
    assert(reviver.revived);
    near(a.hp, hurt);
    const victim = target(201);
    game.damage(a, victim, 1e6);
    game.damage(a, victim, 1e6);
    const gain = full ? .10 * a.maxHp : 0;
    near(a.hp, hurt + gain);
    if (a.ledger) near(a.ledger.healingDone, gain);
    const tower = game.towers.find(t => t.side !== side && t.type === 'guard');
    game.damage(a, tower, 1e6);
    near(a.hp, hurt + gain);
  }
  const fraction = a.hp / a.maxHp;
  a.shield = 0;
  game.damage(enemy, mate, 1e6);
  assert(!a.bondActive && !twin.bondActive);
  near(a.maxHp, hp);
  near(a.hp, hp * fraction);
  near(a.speed, speed);
  damage(a, 122, 'skill', 1);
  const next = spawn(full ? third : partner);
  assert(a.bonded(i) && next.bonded(i));
  near(a.shield, 0);
  near(a.hp / a.maxHp, fraction);
  if (full) {
    damage(next, 101, 'basic', 1);
    damage(next, 101, 'skill', alliance ? 1 : 1.16);
    damage(next, 122, 'skill', 0); // The buff does not grant a new targeting ability.
  }
  cases++;
}
console.log('PASS', cases, 'pair/full and side fixtures, 6 card budgets, 10 bonds and 14 legendary heroes');

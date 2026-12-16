// No network, DOM, persistence, wall clock or renderer. Exercise real production actors and frame ticks.
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const source = (await build({
  stdin: {
    contents: `
      export { CombatSim } from './src/engine/CombatSim';
      export { CombatEffects } from './src/engine/CombatEffects';
      export { BridgeSigils } from './src/engine/Sigils';
      export { PlayerStore, memoryStore } from './src/state/PlayerStore';
      export { SKILLS, skillCooldown } from './src/data/skills';
      export { getCounterMultiplier } from './src/data/counterMatrix';
      export { inRiver, distance } from './src/engine/geometry';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
})).outputFiles[0].text;
const { CombatSim, CombatEffects, BridgeSigils, PlayerStore, memoryStore, SKILLS, skillCooldown, getCounterMultiplier, inRiver, distance } =
  await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const decks = {
  horde: [151, 152, 153, 154, 101, 104, 103, 109],
  alliance: [251, 252, 253, 254, 201, 204, 203, 244],
};
const signatures = new Set();
const markers = [];
let cases = 0;

function fresh(faction = 'horde', setup) {
  const store = new PlayerStore(() => '2026-12-15', memoryStore(), true);
  store.switchFaction(faction);
  store.army.deck = decks[faction].slice();
  setup?.(store);
  const sim = new CombatSim(store, { mode: 'practice', ai: false, seed: 33, banners: false, sigils: false });
  for (const t of sim.towers) t.active = false;
  sim.onFx = e => { if (e.signature) signatures.add(e.signature); };
  sim.onMetric = (...e) => markers.push(e);
  markers.length = 0;
  cases++;
  return sim;
}

function actor(sim, side, id, x = 0, z = 5) {
  const a = sim.spawn(side, id, x, z);
  assert.ok(a, 'spawn ' + id);
  a.stun = 120; // Pin the fixture between strikes; time, modifiers and the real frame loop keep running.
  a.shield = 0;
  return a;
}
function dummy(sim, side, id, x = 0, z = 5) {
  const v = actor(sim, side, id, x, z);
  v.hp = v.maxHp = 10000;
  return v;
}
function cast(sim, a, b) {
  a.strikes = a.opener;
  a.skillCD = 0;
  a.silence = 0;
  assert.ok(a.canCast(), 'ready ' + a.unit.id);
  sim.strike(a, b);
}
function near(value, target, note = '') {
  assert.ok(Math.abs(value - target) < 1e-6, note + ' got ' + value + ', expected ' + target);
}
const advance = (sim, hz, seconds) => {
  for (let i = 0; i < Math.round(seconds * hz); i++) sim.tick(1 / hz);
};

function phoenix(hz) {
  const s = fresh();
  for (const id of [151, 903, 904]) assert.ok(s.motionRoster.has(id));
  const prince = actor(s, 0, 151);
  const axe = actor(s, 0, 152, 1);
  assert.equal(axe.bondActive, false, 'bonus cannot stand in for either core');
  const queen = actor(s, 0, 153, 2);
  assert.ok([prince, axe, queen].every(v => v.bonded(8) && v.bondFull));
  const far = dummy(s, 1, 204, 4);
  const cluster = [-3, -4, -5].map(x => dummy(s, 1, 251, x));
  cast(s, prince, far);
  near(far.hp, far.maxHp);
  for (const v of cluster) {
    near(v.maxHp - v.hp, prince.atk * 1.95 * 1.16 * getCounterMultiplier('magic', v.armor));
    assert.ok(v.burn);
  }
  const bird = s.units.find(v => v.summonName === '烈焰凤凰');
  assert.ok(bird?.isFlying && !bird.canCast() && bird.ledger === prince.ledger);
  near(bird.hp, .4 * prince.maxHp);
  const hp = bird.maxHp;
  bird.x = bird.z = 0;
  const energy = s.elixir[0];
  s.damage(far, bird, 1e5); // Ground-only defender cannot target flight.
  near(bird.hp, hp);
  s.damage(cluster[0], bird, 1e5);
  assert.ok(bird.egg && !bird.isFlying && bird.fixed);
  assert.equal(bird.summonName, '浴火金卵');
  assert.ok(!inRiver(bird));
  near(bird.hp, hp * .25);
  near(bird.shield, bird.maxHp * .25);
  near(s.elixir[0], energy);
  const adjacent = dummy(s, 1, 201, bird.x + 1.5, bird.z);
  const origin = { x: bird.x, z: bird.z };
  advance(s, hz, 3 - 1 / hz);
  assert.ok(bird.egg);
  near(distance(origin, bird), 0);
  s.tick(1 / hz);
  assert.ok(bird.isFlying && !bird.egg && adjacent.burn && adjacent.hp < adjacent.maxHp);
  near(bird.hp, hp);
  s.damage(cluster[0], bird, 1e5);
  near(bird.hp, 0);
  assert.equal(markers.filter(e => e[0] === 'revive' && e[1] === 151).length, 1);
  cast(s, prince, far);
  const egg = s.units.find(v => v.isFlying && v.side === 0 && v.summonName && v.hp);
  s.damage(cluster[0], egg, 1e5);
  assert.ok(egg.egg);
  s.damage(adjacent, egg, 1e5);
  advance(s, hz, 3);
  assert.ok(!s.units.includes(egg), 'crushed egg cannot hatch');
  s.damage(cluster[0], queen, 1e5);
  assert.ok(!prince.bondActive && !axe.bondActive);
}

function breath(hz) {
  const s = fresh('alliance');
  const d = actor(s, 0, 251);
  assert.ok(d.isFlying);
  actor(s, 0, 252, -3);
  const priest = actor(s, 0, 253, -4);
  const wounded = dummy(s, 0, 201, 1);
  const outside = dummy(s, 0, 201, 2, 7);
  const foe = dummy(s, 1, 101, 3), behind = dummy(s, 1, 153, 5), safe = dummy(s, 1, 101, -2);
  outside.hp = wounded.hp = 5000;
  cast(s, d, foe);
  assert.ok(d.bonded(9) && priest.bonded(9));
  near(d.skillCD, skillCooldown(SKILLS[251], 5, d.has(3)) * .85 * .9);
  near(wounded.hp, 5000 + d.atk * 1.8 * .5 * 1.16);
  near(wounded.shield, .15 * 1.16 * wounded.maxHp);
  near(outside.hp, 5000);
  near(outside.shield, 0);
  near(safe.hp, safe.maxHp);
  assert.ok(foe.burn && behind.burn && foe.hp < foe.maxHp && behind.hp < behind.maxHp);
  cast(s, d, foe);
  near(wounded.shield, .15 * 1.16 * wounded.maxHp, 'ward never accumulates');
  const atImpact = behind.hp;
  advance(s, hz, .6);
  assert.ok(behind.hp < atImpact, 'burn after the initial pass');
}

function axes(hz) {
  const s = fresh(), a = actor(s, 0, 152);
  const first = dummy(s, 1, 201, 2), rear = dummy(s, 1, 201, 5), late = dummy(s, 1, 201, 4, 7);
  cast(s, a, first);
  const cut = a.atk * .85 * getCounterMultiplier('pierce', first.armor);
  near(first.maxHp - first.hp, cut);
  near(rear.maxHp - rear.hp, cut);
  near(late.hp, late.maxHp);
  late.z = 5;
  rear.z = 7;
  advance(s, hz, .4);
  near(first.maxHp - first.hp, 2 * cut);
  near(rear.maxHp - rear.hp, cut);
  near(late.maxHp - late.hp, cut);
  a.shield = 100;
  s.damage(first, a, 1e6);
  near(a.hp, 1);
  near(a.shield, 0);
  a.cd = 1;
  advance(s, hz, .5);
  near(a.cd, 1 - .5 * (1 + .6 * (1 - 1 / a.maxHp)));
  a.stun = 0;
  const strikes = a.strikes;
  advance(s, hz, 2 - 1 / hz);
  assert.ok(a.strikes > strikes);
  s.damage(first, a, 1e6);
  near(a.hp, 1);
  s.tick(1 / hz);
  s.damage(first, a, 1e6);
  near(a.hp, 0);
}

function mirror(hz) {
  const s = fresh(), a = actor(s, 0, 153);
  actor(s, 0, 151, 2);
  const friend = actor(s, 0, 101, 1);
  friend.hp = friend.maxHp * .25;
  const left = dummy(s, 1, 201, -2), right = dummy(s, 1, 204, -3);
  cast(s, a, left);
  assert.ok(left.linked === right && right.linked === left);
  const leftHP = left.hp, rightHP = right.hp, friendHP = friend.hp;
  s.damage(s.keeps[0], left, 100);
  near(leftHP - left.hp, 70);
  near(rightHP - right.hp, 30);
  s.damage(s.keeps[0], right, 100);
  near(leftHP - left.hp, 100);
  near(rightHP - right.hp, 100);
  s.damage(friend, left, 100);
  near(friend.hp - friendHP, 20 * getCounterMultiplier(friend.unit.attackType, left.armor));
  advance(s, hz, 4);
  assert.ok(!left.linked && !right.linked);
  const expired = friend.hp, finalRight = right.hp;
  s.damage(friend, left, 100);
  near(right.hp, finalRight);
  near(friend.hp, expired);
}

function ravens(hz) {
  const s = fresh('alliance'), caster = actor(s, 0, 252);
  const boss = dummy(s, 1, 151, 1), elite = dummy(s, 1, 153, 4), lesser = dummy(s, 1, 152, 2);
  const post = actor(s, 1, 154, -3);
  post.atk = boss.atk = 1e5;
  boss.boss = true;
  elite.atk = 1e3;
  elite.stun = 0;
  cast(s, caster, boss);
  assert.ok(!boss.morph && !post.morph && !lesser.morph && elite.morph === 2.2);
  assert.ok(boss.hp < boss.maxHp && lesser.hp < lesser.maxHp && elite.hp < elite.maxHp);
  const before = elite.hp;
  s.damage(s.keeps[0], elite, 100);
  near(before - elite.hp, 125);
  const pos = { x: elite.x, z: elite.z };
  advance(s, hz, .1);
  near(distance(pos, elite), .1 * elite.speed * .5);
  const withAura = { x: elite.x, z: elite.z };
  actor(s, 1, 154, elite.x, elite.z + 2);
  actor(s, 1, 154, elite.x, elite.z - 2);
  advance(s, hz, .1);
  near(distance(withAura, elite), .1 * elite.speed * .5 * 1.22, 'two totems only accelerate once');
  advance(s, hz, 2 - 1 / hz);
  assert.ok(!elite.canCast() && elite.morph > 0 && elite.strikes === 0);
  elite.stun = 20;
  s.tick(1 / hz);
  assert.equal(elite.morph, 0);
  cast(s, caster, boss);
  assert.equal(elite.morph, 0, 'one-second immunity');
  advance(s, hz, 1);
  cast(s, caster, boss);
  assert.equal(elite.morph, 2.2);
}

function recall(hz) {
  const s = fresh('alliance'), priest = actor(s, 0, 253);
  actor(s, 0, 251, -3);
  const mage = actor(s, 0, 244, 4), recruit = actor(s, 0, 201, 6);
  const pet = s.units.find(v => v.summonName), post = actor(s, 0, 254, 7);
  const foe = dummy(s, 1, 151, 3);
  mage.mask |= 1 << 11;
  const initial = s.elixir[0];
  for (const v of [mage, recruit, pet, post]) s.damage(foe, v, 1e6);
  near(s.elixir[0], initial + 1);
  s.tick(1 / hz);
  priest.hp = .5 * priest.maxHp;
  cast(s, priest, foe);
  near(priest.hp, priest.maxHp * (.5 + .15 * 1.16));
  const restored = s.units.find(v => v.recalled);
  assert.ok(restored && restored.unit.id === 244 && distance(priest, restored) < 1);
  near(restored.hp, .5 * restored.maxHp);
  near(restored.shield, .15 * 1.16 * restored.maxHp);
  assert.equal(s.units.filter(v => v.summonName).length, 0, 'no second summon on recall');
  restored.mask |= 1 << 11;
  const energy = s.elixir[0];
  s.damage(foe, restored, 1e6);
  near(s.elixir[0], energy);
  cast(s, priest, foe);
  cast(s, priest, foe);
  assert.deepEqual(markers.filter(e => e[0] === 'revive').map(e => e[1]), [244, 201]);
  const expiring = actor(s, 0, 204, 6);
  s.damage(foe, expiring, 1e6);
  advance(s, hz, 6 + 1 / hz);
  cast(s, priest, foe);
  assert.equal(markers.filter(e => e[0] === 'revive').length, 2);
}

function posts(hz) {
  for (const faction of ['horde', 'alliance']) {
    const red = faction === 'horde';
    const id = red ? 154 : 254;
    const s = fresh(faction);
    const friend = actor(s, 0, red ? 101 : 201, 0), enemy = actor(s, 1, red ? 203 : 109, -2);
    const preview = s.preview(3, { x: -1, z: 5 });
    near(preview.range, 3.6);
    assert.ok(preview.pulled.includes(enemy), 'siege shows post in preview');
    const p = actor(s, 0, id, -1), q = actor(s, 0, id, 1);
    assert.ok(p.fixed && p.post && p === s.target(enemy));
    assert.equal(s.rallyable(p, 0, -1), false);
    const { x, z } = p;
    s.push(enemy, p, 1.3);
    const health = friend.hp;
    s.damage(s.keeps[1], friend, 100);
    near(health - friend.hp, red ? 100 : 84);
    friend.cd = 4;
    advance(s, hz, 1);
    near(friend.cd, red ? 2.78 : 3);
    near(p.hp, p.maxHp * 13 / 14);
    s.heal(friend, p, 1e4);
    near(p.hp, p.maxHp * 13 / 14);
    friend.silence = friend.slowTime = 10;
    friend.slow = .5;
    advance(s, hz, 2);
    if (red) assert.ok(friend.slow && friend.silence > 0);
    else assert.ok(!friend.slow && friend.silence <= 0);
    near(p.x, x);
    near(p.z, z);
    assert.ok(!p.moving && !p.strikes);
    advance(s, hz, 11);
    assert.ok(!p.hp && !q.hp && !s.units.includes(p));
    assert.ok(!s.magic.aura(friend, id));
    const trained = fresh(faction, store => { store.army.cards[id].mask = 4095; });
    const t = actor(trained, 0, id);
    near(t.range, 4.4);
    near(trained.preview(3, t).range, 4.4);
    near(t.skillCD, SKILLS[id].cd * .78);
    trained.units.length = 0;
    trained.resetStageMagic();
    assert.ok(!trained.magic.posts.length);
  }
}

for (const hz of [30, 60, 120]) {
  phoenix(hz);
  breath(hz);
  axes(hz);
  mirror(hz);
  ravens(hz);
  recall(hz);
  posts(hz);
}
assert.deepEqual([...signatures].sort(), [151,152,153,154,251,252,253,254]);
console.log('PASS V33 combat', { cases, signatures: [...signatures].sort(), hz: [30, 60, 120] });

// Play from the saved public deck via normal deployment. No injected mana, summons or forced casts.
const expected = [151, 152, 153, 154, 251, 252, 253, 254];
const played = [new Set(), new Set()], triggered = [new Set(), new Set()];
let realBattles = 0, simulationFrames = 0, earlyDecks = 0;
for (const faction of ['horde', 'alliance']) {
  for (let seed = 0; seed < 8; seed++) {
    const store = new PlayerStore(() => '2026-12-15', memoryStore(), true);
    store.switchFaction(faction);
    for (let stage = 1; stage <= 10; stage++) {
      const old = new CombatSim(store, { mode: 'campaign', stage, seed });
      for (const id of [...expected, 903, 904]) assert.ok(!old.motionRoster.has(id), 'early stream: ' + id);
      earlyDecks++;
    }
    assert.ok(store.applyDeck(decks[faction]));
    for (const stage of [11, 12]) {
      const game = new CombatSim(store, { mode: 'campaign', stage, seed });
      const enemy = faction === 'horde' ? 251 : 151;
      const roster = game.enemy.deck;
      assert.ok(roster.includes(enemy) && roster.includes(enemy + 2));
      if (stage === 11) assert.ok(roster.includes(enemy + 1) && roster.includes(enemy + 3));
      else assert.ok(roster.includes(enemy === 251 ? 244 : 136) && (roster.includes(144) || roster.includes(145)));
      // Without pressure both commanders still open together. A real push can
      // redirect the reserve into an affordable defense on the threatened lane.
      const calm = new CombatSim(store, { mode:'campaign', stage, seed });
      const pair = [];
      calm.onMetric = (kind,id,side) => { if (side && kind==='deploy') pair.push(id); };
      while (pair.length < 2 && calm.elapsed < 20) calm.tick(1/30);
      assert.deepEqual(pair,[enemy,enemy+2]);
      const opening = [];
      game.onMetric = (kind, id, side) => {
        if (kind === 'deploy' && side && opening.length < 2) {
          if (id !== enemy + 2 * opening.length && (!opening.length || opening[0] === enemy))
            assert(game.units.some(a => !a.side && a.hp > 0 && a.stealth <= 0 && a.z < 1.5));
          opening.push(id);
        }
        if (!expected.includes(id)) return;
        if (kind === 'deploy') played[side].add(id);
        if (kind === 'skill') triggered[side].add(id);
      };
      let play = 0;
      for (let i = 0; i < 180 * 30 && !game.result; i++) {
        const slot = play % 4, lane = (seed % 2 ? 1 : -1) * 4.2;
        if (i % 6 === 0 && game.deploy(slot, lane, play % 4 === 3 ? 3.3 : 2.15)) play++;
        game.tick(1 / 30);
        simulationFrames++;
        if (i % 30) continue;
        for (const v of game.units)
          assert.ok(Number.isFinite(v.hp + v.shield + v.x + v.z + v.atk + v.cd) && v.hp > 0 && v.hp <= v.maxHp + 1e-6);
        for (const e of game.elixir) assert.ok(e >= 0 && e <= 10);
      }
      assert.ok(game.result, 'unsettled ' + faction + ' ' + stage + ' ' + seed);
      assert.equal(opening.length, 2);
      realBattles++;
    }
  }
}
const ordered = groups => groups.map(ids => [...ids].sort());
console.log('V33 production trials', {
  realBattles, simulationFrames, earlyDecks, played: ordered(played), triggered: ordered(triggered),
});
assert.deepEqual(ordered(played), [expected, expected]);
assert.deepEqual(ordered(triggered), [expected, expected]);

// Only mobile ground troops can contest a seal. A phantom flag or an incubating egg at
// dead center must neither claim it nor block a real enemy claimant on the bridge.
{
  const s = fresh(), sigils = new BridgeSigils();
  const prince = actor(s, 0, 151), egg = s.summon(prince, 151, '烈焰凤凰');
  s.damage(s.keeps[1], egg, 1e6);
  const post = actor(s, 0, 154);
  for (const v of [egg, post]) { v.x = -4.2; v.z = 0; v.age = 1; }
  assert.ok(egg.egg && post.post);
  sigils.update(22.1, [post, egg], () => assert.fail('fixed body claimed sigil'));
  assert.equal(sigils.claimed[0], null);
  const intruder = actor(s, 1, 201, -4.2, .2);
  intruder.age = .4;
  sigils.update(22.2, [post, egg, intruder], (side, x) => {
    assert.equal(side, 1);
    assert.equal(x, -4.2);
  });
  assert.equal(sigils.claimed[0], 1);
}

// Read back matrices from the same two InstancedMeshes as WebGL. No synthetic effects,
// network callbacks or additional meshes are used to mark a transformed unit.
const quiet = { matches: true };
globalThis.matchMedia = () => quiet;
function glyphs(batch) {
  const seen = new Set();
  assert.ok(batch.count <= batch.instanceMatrix.count);
  const shapes = batch.geometry.getAttribute('shape');
  for (let i=0; i<batch.count; i++) {
    assert.ok(shapes.getY(i) > 0 && Number.isFinite(shapes.getZ(i)));
    for (let j=0; j<16; j++) assert.ok(Number.isFinite(batch.instanceMatrix.array[i*16+j]));
    seen.add(shapes.getX(i));
  }
  return seen;
}
for (const id of expected) {
  const meshes = [], c = .66;
  const fx = new CombatEffects({ add(...all) { meshes.push(...all); } }, Math.acos(c), c, { ripple(){}, flash(){} });
  const [front, floor] = meshes;
  assert.equal(meshes.length, 2);
  assert.ok(front.material === floor.material);
  assert.deepEqual([front.instanceMatrix.count, floor.instanceMatrix.count], [768,128]);
  const s = fresh(id < 200 ? 'horde' : 'alliance');
  const target = dummy(s, 1, id < 200 ? 251 : 153, 2);
  dummy(s, 1, id < 200 ? 201 : 101, 3);
  s.onFx = e => fx.emit(e);
  const hero = actor(s, 0, id);
  if (!hero.post) cast(s, hero, target);
  fx.render(s, .12, 1/60);
  const shapes = glyphs(front), field = glyphs(floor);
  if (id === 152) assert.ok(shapes.has(38) && field.has(33), 'returning pair');
  if (id === 153) assert.ok(shapes.has(41) && shapes.has(40) && field.has(34), 'mirror and drain');
  if (id === 252) assert.ok(shapes.has(37) && shapes.has(39) && field.has(35), 'sheep and raven');
  if (id === 253) assert.ok(shapes.has(15) && field.has(36), 'judgment');
  if (hero.post) assert.ok(field.has(1), 'post range');
  quiet.matches = false;
  fx.render(s, .13, 1/60);
  if (id === 252) assert.ok(glyphs(front).has(37), 'visible sheep even with reduced motion');
  if (id === 153) assert.ok(glyphs(front).has(41), 'visible link even with reduced motion');
  if (hero.post) assert.ok(glyphs(floor).has(1));
  quiet.matches = true;
  fx.dispose();
}
console.log('PASS fixed-unit seal exclusion and eight two-batch FX cases, including quiet mode');

// Boundary cases: exactly six seconds is still eligible, a broken banner stops protecting on
// the hit that destroys it, and the two required heroes by themselves do not unlock full perks.
for (const hz of [30,60,120]) {
  const s = fresh('alliance', store => { store.army.deck[1] = 206; });
  const dragon = actor(s, 0, 251), priest = actor(s, 0, 253, 2);
  assert.ok(dragon.bonded(9) && !dragon.bondFull);
  const guard = actor(s, 0, 201, 3), ally = actor(s, 0, 204, 4);
  const flag = actor(s, 0, 254, 1), enemy = dummy(s, 1, 151, 5);
  s.damage(s.keeps[1], flag, 1e6);
  const hp = ally.hp;
  s.damage(s.keeps[1], ally, 100);
  near(hp - ally.hp, 100);
  s.damage(s.keeps[1], guard, 1e6);
  advance(s, hz, 6);
  cast(s, priest, enemy);
  const recalled = s.units.find(v => v.recalled);
  assert.ok(recalled && recalled.unit.id === 201 && !recalled.shield);
  near(priest.skillCD, skillCooldown(SKILLS[253], 4, priest.has(3)));
  const h = fresh('horde', store => { store.army.deck[1] = 104; store.army.deck[5] = 105; });
  const lead = actor(h, 0, 151), partner = actor(h, 0, 153, 1);
  const foe = dummy(h, 1, 201, 4);
  assert.ok(lead.bonded(8) && !lead.bondFull);
  cast(h, lead, foe);
  const bird = h.units.find(v => v.summonName === '烈焰凤凰');
  h.damage(h.keeps[1], bird, 1e6);
  assert.ok(bird.egg && !bird.shield);
  cast(h, partner, foe);
  near(lead.drainRate, .1);
  h.resetStageMagic();
  assert.ok(!h.magic.eggs.length && !h.magic.flights.length && !h.magic.fallen.length &&
    !h.magic.posts.length && !h.magic.sheep.length);
}
console.log('PASS 3 Hz profiles for partial bonds, six-second cutoff, same-frame post destruction and replay cleanup');

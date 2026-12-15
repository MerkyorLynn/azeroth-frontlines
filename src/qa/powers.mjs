// Numerical checks run against the production simulation without creating a live profile.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const code = (
  await build({
    stdin: {
      contents: `
export {fieldGuide} from './src/data/fieldGuide';
export {SKILLS,lineSkills} from './src/data/skills';
export {UNITS} from './src/data/units';
export {CombatSim} from './src/engine/CombatSim';
export {artId,motionSample} from './src/engine/motion';
export {memoryStore,PlayerStore} from './src/state/PlayerStore';
export {BRIDGE_X,inRiver} from './src/engine/geometry';
`,
      resolveDir: process.cwd(),
    },
    platform: 'node',
    format: 'esm',
    bundle: true,
    write: false,
  })
).outputFiles[0].text;
const {
  fieldGuide,
  SKILLS,
  lineSkills,
  UNITS,
  CombatSim,
  artId,
  motionSample,
  memoryStore,
  PlayerStore,
  BRIDGE_X,
  inRiver,
} = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const game = (faction = 'horde', opts = {}) => {
  const s = new PlayerStore(undefined, memoryStore(), true);
  s.switchFaction(faction);
  const sim = new CombatSim(s, { mode: 'practice', ai: false, ...opts });
  for (const t of sim.towers) t.cd = 300;
  return sim;
};
const near = (a, b) => assert(Math.abs(a - b) < 1e-5, a + ' != ' + b);
function dummy(sim, x, z, id = 204, side = 1) {
  const a = sim.spawn(side, id, x, z);
  a.maxHp = a.hp = 4000;
  a.shield = 0;
  a.speed = 0;
  a.cd = 10;
  a.age = 1;
  return a;
}
// Place five eligible opponents in reach. Read actual damage and control, independently of the description.
const chains = [];
for (const unit of Object.values(UNITS)) {
  const { id, faction } = unit;
  const spec = SKILLS[id];
  if (spec.action !== 'chain' || !spec.count || lineSkills.includes(id) || unit.buildingOnly) continue;
  const sim = game(faction);
  const a = sim.spawn(0, id, 0, 4);
  a.mask |= 8;
  const foes = Array.from({ length: 5 }, (_, i) => dummy(sim, 1, 4 + i * 0.5, faction === 'horde' ? 204 : 103));
  a.strikes=a.opener;a.skillCD=0;
  sim.strike(a, foes[0]);
  const guide = fieldGuide(id, a.mask, faction);
  assert(a.casting && a.skillCD > 0, 'cast ' + id);
  if (id === 153) {
    // The pact hits one enemy directly. A separate later hit propagates once.
    assert.equal(foes.filter(v=>v.hp<v.maxHp).length,1);
    assert.equal(foes.filter(v=>v.linked).length,spec.count);
    assert.equal(foes[0].linked,foes[1]);
    assert.equal(foes[1].linked,foes[0]);
    const before=foes[0].hp;
    sim.damage(a,foes[0],100,'','basic');
    // The two heavy defenders split the 135% magic hit before armor.
    near(before-foes[0].hp,100*.70*1.35);
    near(foes[1].maxHp-foes[1].hp,100*.30*1.35);
    assert(foes.slice(2).every(v=>v.hp===v.maxHp));
    assert.match(guide.effect,/联结.*30%/);
    chains.push(id);
    continue;
  }
  assert.equal(foes.filter((v) => v.hp < v.maxHp).length, spec.count, 'hits ' + id);
  if (spec.count === 1) {
    assert.match(guide.effect, /单个/);
    assert.doesNotMatch(guide.effect + guide.play, /连击|连锁|次要目标|目标周围/);
    if (id === 241) {
      near(foes[0].stun, 0.65);
      near(a.armorTime, 2.4);
      assert(foes.slice(1).every((v) => v.stun === 0));
    }
    if (id === 211) {
      const damage = foes[0].maxHp - foes[0].hp;
      sim.strike(a, foes[1]);
      near(foes[1].maxHp - foes[1].hp, damage);
    }
  } else assert(guide.effect.includes('最多命中 ' + spec.count + ' 个目标'), 'guide ' + id);
  chains.push(id);
}
assert([211,241,153,252].every(k=>chains.includes(k)));
console.log('Single and multi-target attacks', chains.length, 'PASS');

function setup(id) {
  const team = id === 244 ? 'alliance' : 'horde',
    s = game(team),
    events = [];
  s.onFx = (e) => {
    if (e.signature) events.push(e.signature);
  };
  const a = s.spawn(0, id, -2, 4),
    b = dummy(s, 0, 4, id === 244 ? 103 : 204);
  const pets = s.units.filter((v) => v.summonName);
  assert.equal(pets.length, { 244: 1, 136: 3, 145: 0, 144: 1 }[id]);
  for (const pet of pets) {
    assert.equal(artId(pet), id === 244 ? 901 : 902);
    assert.equal(pet.ledger, a.ledger);
    assert.equal(pet.side, a.side);
    assert(!inRiver(pet));
    pet.windup = 0.9;
    assert.equal(motionSample(pet), 18);
    pet.windup = 0;
    pet.swing = pet.recoverTime;
    assert.equal(motionSample(pet), 19);
    pet.swing = 0;
    pet.cd = 20;
    pet.speed = 0;
  }
  return { s, a, b, pets, events };
}
{
  const { s, a, b, pets, events } = setup(244);
  const late = dummy(s, 4.4, 4, 103),
    immune = dummy(s, 1, 4, 248),
    ally = dummy(s, 1, 5, 204, 0);
  a.strikes=a.opener;a.skillCD=0;
  s.strike(a, b);
  assert.deepEqual(events, [244]);
  assert(b.stun > 0);
  a.cd = 10;
  const first = b.hp;
  s.tick(0.43);
  near(first, b.hp);
  late.x = 1.6;
  s.tick(0.06);
  assert(late.hp < 4000);
  assert(b.hp < first);
  const second = b.hp;
  late.x = 5;
  const left = late.hp;
  a.hp = 0;
  s.tick(0.46);
  near(first - second, second - b.hp);
  near(late.hp, left);
  near(immune.hp, 4000);
  near(ally.hp, 4000);
  const end = b.hp;
  s.tick(1);
  near(b.hp, end);
  assert.equal(s.storms.length, 0);
  console.log(
    '244',
    pets[0].summonName,
    '3 hits',
    4000 - first,
    first - second,
    second - end,
    'late / exit / caster death / immune PASS',
  );
}
{
  const { s, a, b, pets, events } = setup(136);
  const both = dummy(s, 1.5, 4),
    flank = dummy(s, 0, 5.85),
    far = dummy(s, 1, 7.53);
  a.strikes=a.opener;a.skillCD=0;
  s.strike(a, b);
  assert.deepEqual(events, [136]);
  near(b.silence, 2.7);
  near(both.silence, 2.7);
  near(flank.silence, 2.7);
  near(far.hp, 4000);
  near(4000 - both.hp, 4000 - flank.hp);
  a.cd = 10;
  s.tick(2.8);
  assert(b.silence <= 0);
  console.log('136', pets.length, 'undead, simultaneous line and splash counted once, silence expiry PASS');
}
{
  const { s, a, b, events } = setup(144);
  a.hp *= 0.5;
  a.strikes=a.opener;a.skillCD=0;
  s.strike(a, b);
  assert.deepEqual(events, [144]);
  near(a.hp, a.maxHp * 0.68);
  near(a.tempest, 3);
  const initial = b.hp;
  a.cd = 10;
  a.speed = 0;
  s.tick(0.53);
  assert(b.hp < initial);
  const pulse = initial - b.hp;
  a.x = -6;
  const hp = b.hp;
  s.tick(0.55);
  near(b.hp, hp);
  a.x = -2;
  s.tick(2.05);
  near(a.tempest, 0);
  near(initial - b.hp, pulse * 5);
  console.log('144', pulse, 'damage per pulse, five in range, one out, moving field expired PASS');
}
{
  const { s, a, b, events } = setup(145);
  const air = dummy(s, 1.75, 4, 247);
  a.hp *= 0.5;
  a.strikes=a.opener;a.skillCD=0;
  s.strike(a, b);
  assert.deepEqual(events, [145]);
  assert(!a.isFlying && air.hp < 4000 && a.demonTime > 0);
  near(a.hp - a.maxHp * 0.5, (8000 - air.hp - b.hp) * 0.22);
  const hp = a.hp;
  b.shield = 200;
  s.damage(a, b, 50);
  near(a.hp, hp);
  a.cd = 10;
  s.tick(3.25);
  assert(a.demonTime <= 0);
  s.damage(a, b, 500);
  near(a.hp, hp);
  console.log('145', 'ground, airborne piercing, lifesteal excludes shields and stops on expiry PASS');
}
{
  const s = game('horde', { sigils: true });
  const q = s.sigils,
    x = BRIDGE_X;
  const air = dummy(s, -x, 0, 147, 0),
    a = dummy(s, -x, 0.21, 101, 0),
    b = dummy(s, -x, -0.21, 204),
    late = dummy(s, x, -0.3, 204);
  late.age = 0.01;
  const awards = [];
  const step = (t) => q.update(t, [a, b, air, late], (...v) => awards.push(v));
  step(21.99);
  assert.equal(q.round, -1);
  step(22);
  assert.equal(q.round, 0);
  assert.equal(awards.length, 0);
  a.z = 0.02;
  step(23);
  assert.deepEqual(awards, [[0, -x, 'spring']]);
  late.age = 1;
  step(24);
  step(25);
  assert.deepEqual(awards, [
    [0, -x, 'spring'],
    [1, x, 'rider'],
  ]);
  assert(!q.active(26));
  assert(s.itemUsed);
  step(64);
  assert.deepEqual(q.counts, [2, 2]);
  assert.deepEqual(awards.slice(-2), [
    [0, -x, 'rider'],
    [1, x, 'frost'],
  ]);
  q.update(100, [], () => assert.fail());
  step(116);
  assert(!q.active(116));
  assert.deepEqual(q.counts, [2, 2]);
  assert(s.itemUsed);
  const solo = game('horde', { sigils: true }),
    c = dummy(solo, x, 0, 101, 0);
  solo.sigils.update(22, [a, c], () => {});
  assert.deepEqual(solo.sigils.counts, [1, 0]);
  for (const mode of ['campaign', 'arena', 'boss_raid', 'bounty'])
    assert.equal(game('horde', { mode, sigils: true }).sigils, undefined);
  console.log('Sigils: start, tie, flying, arrival, quotas, expiry and mode isolation PASS');
}
{
  const x = BRIDGE_X,
    s = game('horde', { sigils: true });
  for (const t of s.towers) t.cd = 0;
  s.elapsed = 21.99;
  dummy(s, -x, 0, 101, 0);
  dummy(s, x, 0, 204);
  s.elixir[0] = 4;
  s.tick(0.03);
  assert(s.energy >= 6 && s.itemUsed);
  assert.deepEqual(s.sigils.counts, [1, 1]);
  assert(s.towers[3].cd > 6.95 && s.towers[1].cd > 6.95);
  for (const n of [0, 2, 4, 5]) assert.equal(s.towers[n].sealedUntil, 0);
  const advance = dummy(s, -x, -6, 101, 0);
  const full = advance.hp;
  s.tick(6.9);
  assert.equal(advance.hp, full);
  s.tick(0.23);
  assert(advance.hp < full);
  assert(s.units.some((a) => a.reinforcement && a.side === 1 && a.unit.id === 215));
  const t = game('horde', { sigils: true });
  t.elapsed = 63.99;
  t.sigils.update(22, [], () => {});
  dummy(t, x, 0.03, 204);
  const target = dummy(t, x, 4, 101, 0),
    far = dummy(t, -x, 4, 101, 0),
    immune = dummy(t, x, 6, 248, 0);
  t.tick(0.03);
  near(target.stun, 1.6);
  assert(far.stun <= 0 && immune.stun <= 0);
  assert(t.itemUsed);
  console.log('Sigils: real elixir, reinforcement, frost lane and immunity PASS');
}
// The tactical tier changes the opponent hand, timing and placement only.
for (const faction of ['horde', 'alliance']) {
 const s = game(faction, { mode:'campaign',stage:21,ai:true });
 // Isolate the tactical decision from the randomized draw. Separate roster
 // tests exercise legal generation, opening permutations and actual escort rates.
 const hand=faction==='alliance'?[127,101,108,103,104,110,136,144]:[225,201,207,204,206,215,244,144];
 s.queues[1]=hand.slice();
 const initial=s.queues[1].slice();
 assert(s.advanced);
 s.elixir[1]=8;
 s.elixir[0]=8;
 s.tick(1.7);
 assert(!s.units.some(a=>a.side===1));
 s.elixir[0]=2;s.tick(.6);
 const tank=s.units.find(a=>a.side===1&&a.unit.roleClass==='tank');
 assert(tank&&tank.z < -9,'backline tank');
 assert.equal(s.spent[1],tank.unit.elixirCost);
 s.tick(6);
 const follow=s.units.find(a=>a.side===1&&a.unit.attackRange>3);
 assert(follow&&follow.z<tank.z&&follow.x*tank.x>0,'same lane escort');
 near(s.spent[1],tank.unit.elixirCost+follow.unit.elixirCost);
 assert.deepEqual(s.queues[1].slice().sort(),initial.sort());
 const bait=game(faction,{mode:'campaign',stage:31});
 bait.queues[1]=hand.slice();
 const runner=bait.spawn(0,faction==='horde'?110:215,4.2,0.38);
 runner.run=2;runner.age=3;
 bait.elapsed=2; bait.think();
 const two=bait.units.filter(v=>v.side===1);
 assert.equal(two.length,2);
 assert(two.every(u=>u.z< -1.6&&u.x<2.5&&u.x>1),'center pull');
 assert.equal(bait.spent[1],2);
 for (const stage of [1,2,3,4,5,6,7,9,20]) {
  const g=game(faction,{ mode:'campaign',stage });
  assert.equal(g.advanced,stage>=3);assert.equal(g.enemy.counter,stage>=9);
 }
 assert(!game(faction,{mode:'practice',stage:35}).advanced);
 const profile = new PlayerStore(undefined,memoryStore(),true);
 profile.switchFaction(faction);
 profile.army.rating=749;
 assert(new CombatSim(profile,{mode:'arena'}).advanced);
 profile.army.rating=750;
 assert(new CombatSim(profile,{mode:'arena'}).advanced);
}
console.log('Both factions: reserve, tank, escort, central pull, equal elixir, campaign and ladder boundaries PASS');

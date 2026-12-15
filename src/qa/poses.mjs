// Sample the real simulation at 60 Hz, independently of the in-game gallery.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const code = (
  await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
  export { UNITS } from './src/data/units'
  export { PlayerStore,memoryStore } from './src/state/PlayerStore'
  export { CombatSim, Actor } from './src/engine/CombatSim'
  export {layoutFor} from './src/data/motionLayout'
  export { motionCell, airbornePose } from './src/engine/motion'
`,
    },
    platform: 'node',
    bundle: true,
    format: 'esm',
    write: false,
  })
).outputFiles[0].text;
const { UNITS, PlayerStore, memoryStore, CombatSim, Actor, motionCell, airbornePose, layoutFor } = await import(
  'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
);
const dt = 1 / 60;
const rows = [];
for (const u of Object.values(UNITS)) {
  const l = layoutFor(u.rarity);
  assert.equal(l.count, u.rarity === 5 ? 64 : 48);
  assert.equal(l.next[15], 0);
  assert.equal(l.next[l.hit - 1], l.idle);
  for (const k of [
    l.strike - 1,
    l.strike,
    l.skill - 1,
    l.release - 1,
    l.release,
    l.land - 1,
    l.turn - 1,
    l.idle - 1,
    l.hit,
    l.count - 1,
  ])
    assert.equal(l.next[k], k);
  const store = new PlayerStore(() => '2026-12-13', memoryStore(), true);
  store.switchFaction(u.faction);
  const sim = new CombatSim(store, { mode: 'practice', ai: false, banners: false }),
    target = sim.towers[3];
  for (const tower of sim.towers) {
    tower.cd = 90;
    tower.maxHp = tower.hp = 100000;
  }
  const a = sim.spawn(0, u.id, target.x, target.z + u.attackRange + 2.65);
  assert(a, u.name);
  sim.units.splice(1); // isolate the owner from summoned allies
  a.maxHp = a.hp = 100000;
  const observed = new Set(),
    contact = [];
  const ground = airbornePose(a) ? false : true;
  let hitAt = 0,
    prev = motionCell(a),
    steps = 0,
    beats = 0,
    wards = 0;
  sim.onFoot = (unit) => {
    if (unit.id === u.id) steps++;
  };
  sim.onSound = (cue) => {
    if (cue === 'wing') beats++;
    if (cue === 'ward') wards++;
  };
  sim.onWeapon = (weapon, x, skill) => {
    if (weapon?.id !== u.id || a.strikes === 0) return;
    contact.push({ skill, at: +sim.elapsed.toFixed(4), frame: motionCell(a), prev });
    if (!hitAt) hitAt = sim.elapsed;
  };
  for (let j = 0; j < 660 && contact.length < 2; j++) {
    prev = motionCell(a);
    sim.tick(dt);
    const i = motionCell(a);
    assert(i >= 0 && i < l.count && Number.isInteger(i));
    observed.add(i);
  }
  const seen = (start, end) => Array.from(observed).filter((t) => t >= start && t < end).length;
  const row = {
    id: u.id,
    ground,
    l,
    walk: seen(0, 16),
    windup: seen(l.attack, l.strike) + seen(l.skill, l.release),
    release: contact,
    recovery: seen(l.strike, l.skill) + seen(l.release, l.land),
    idle: seen(l.idle, l.hit),
    entry: seen(l.land, l.turn),
  };
  if (u.id===154 || u.id===254) {
    assert(a.fixed && a.post && !a.canCast());
    assert.equal(contact.length,0);
    assert.equal(steps+beats+row.windup+row.recovery+row.idle,0);
    assert.equal(row.walk,16);
    assert.equal(row.entry,l.turn-l.land);
    sim.damage(target,a,20);
    assert.equal(motionCell(a),l.hit);
    rows.push({...row,post:true});
    continue;
  }
  const reactive = new Actor(0, 0, 4, 'unit');
  reactive.unit = u;
  reactive.age = 1;
  reactive.hp = reactive.maxHp = 500;
  sim.damage(target, reactive, 4);
  assert.equal(motionCell(reactive), l.hit);
  const recoil = l.count - l.hit;
  for (let n = 0; n < recoil; n++) {
    reactive.flash = 0.14 * (1 - (n + 0.5) / recoil);
    assert.equal(motionCell(reactive), l.hit + n);
  }
  reactive.shield = 20;
  const before = wards;
  sim.damage(target, reactive, 4);
  assert.equal(wards, before + 1, u.name + ' ward');
  Object.assign(row, { steps, beats, shield: wards > before });
  if (!ground) assert.equal(steps, 0, u.name + ' airborne');
  if ([122, 149, 153, 220, 247, 251].includes(u.id)) assert(beats > 0, u.name + ' wing');
  reactive.flash = 0;
  assert(motionCell(reactive) < l.hit);
  reactive.windup = 0.97;
  reactive.charging = reactive.canCast();
  assert.equal(motionCell(reactive), u.rarity === 1 ? l.strike - 1 : l.release - 1);
  reactive.mask = 8;
  reactive.charging = reactive.canCast();
  assert.equal(motionCell(reactive), l.release - 1);
  reactive.silence = 3;
  reactive.charging = reactive.canCast();
  assert.equal(motionCell(reactive), l.strike - 1);
  reactive.windup = 0;
  reactive.stun = 1;
  assert.equal(motionCell(reactive), l.count - 1);
  for (const skill of [false, true]) {
    reactive.stun = 0;
    reactive.silence = 0;
    reactive.charging = reactive.casting = skill;
    const start = skill ? l.skill : l.attack,
      contact = skill ? l.release : l.strike,
      end = skill ? l.land : l.skill;
    for (let f = start; f < end; f++) {
      reactive.windup = f < contact ? (f - start + 0.35) / (contact - start) : 0;
      reactive.swing = f >= contact ? reactive.recoverTime * (1 - (f - contact + 0.25) / (end - contact)) : 0;
      reactive.skillCD = skill ? 0 : 90;
      assert.equal(motionCell(reactive), f, u.id + ' ' + f);
    }
  }
  rows.push(row);
  if (process.env.DETAIL) console.log(JSON.stringify(row));
}
const attackers = rows.filter(r=>!r.post);
const failures = attackers.filter(
  (s) =>
    s.release.length !== 2 ||
    s.release.some((hit) => hit.frame !== (hit.skill ? s.l.release : s.l.strike) || hit.prev !== hit.frame - 1) ||
    s.windup < s.l.strike - s.l.attack ||
    !s.walk ||
    s.recovery < s.l.skill - s.l.strike - 1 ||
    s.entry !== s.l.turn - s.l.land ||
    (s.ground && !s.idle),
);
console.log(JSON.stringify({ actors: rows.length, releases: rows.flatMap((r) => r.release).length, failures }));
assert.equal(rows.length,108);
assert.equal(attackers.length,106);
assert.equal(attackers.flatMap(r=>r.release).length,212);
assert.equal(failures.length, 0);

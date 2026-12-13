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
  export { motionCell, airbornePose } from './src/engine/motion'
`,
    },
    platform: 'node',
    bundle: true,
    format: 'esm',
    write: false,
  })
).outputFiles[0].text;
const { UNITS, PlayerStore, memoryStore, CombatSim, Actor, motionCell, airbornePose } = await import(
  'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
);
const dt = 1 / 60;
const rows = [];
for (const u of Object.values(UNITS)) {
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
    assert(i >= 0 && i < (u.rarity === 5 ? 100 : u.rarity === 4 ? 84 : 72) && Number.isInteger(i));
    observed.add(i);
  }
  const seen = (start, end) => Array.from(observed).filter((t) => t >= start && t < end).length;
  const row = {
    id: u.id,
    ground,
    walk: seen(0, 16),
    windup: Math.max(seen(16, 22), seen(56, 62)),
    release: contact,
    recovery: Math.max(seen(22, 32), seen(62, 72)),
    idle: seen(32, 40),
    entry: u.rarity === 5 ? seen(84, 100) : seen(44, 48),
  };
  const reactive = new Actor(0, 0, 4, 'unit');
  reactive.unit = u;
  reactive.age = 1;
  reactive.hp = reactive.maxHp = 500;
  sim.damage(target, reactive, 4);
  assert.equal(motionCell(reactive), 40);
  for (let n = 0; n < 4; n++) {
    reactive.flash = 0.14 * (1 - (n + 0.5) / 4);
    assert.equal(motionCell(reactive), 40 + n);
  }
  reactive.shield = 20;
  const before = wards;
  sim.damage(target, reactive, 4);
  assert.equal(wards, before + 1, u.name + ' ward');
  Object.assign(row, { steps, beats, shield: wards > before });
  if (!ground) assert.equal(steps, 0, u.name + ' airborne');
  if ([122, 149, 220, 247].includes(u.id)) assert(beats > 0, u.name + ' wing');
  reactive.flash = 0;
  assert(motionCell(reactive) < 40);
  rows.push(row);
  if (process.env.DETAIL) console.log(JSON.stringify(row));
}
const failures = rows.filter(
  (s) =>
    s.release.length !== 2 ||
    s.release.some((hit) => hit.frame !== (hit.skill ? 62 : 22) || hit.prev !== hit.frame - 1) ||
    s.windup < 5 ||
    !s.walk ||
    s.recovery < 9 ||
    s.entry < 3 ||
    (s.ground && !s.idle),
);
console.log(JSON.stringify({ actors: rows.length, releases: rows.flatMap((r) => r.release).length, failures }));
assert.equal(rows.length, 100);
assert.equal(failures.length, 0);

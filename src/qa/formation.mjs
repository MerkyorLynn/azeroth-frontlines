// Recreate the broken left tower and the stalled supports reported in the bridge trial.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const script = (
  await build({
    stdin: {
      contents: `
    export { CombatSim } from './src/engine/CombatSim';
    export { PlayerStore, memoryStore } from './src/state/PlayerStore';
    export { UNITS } from './src/data/units';
    export { distance, inRiver, BANK } from './src/engine/geometry';`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  })
).outputFiles[0].text;
const { CombatSim, PlayerStore, memoryStore, UNITS, distance, inRiver, BANK } = await import(
  'data:text/javascript;base64,' + Buffer.from(script).toString('base64')
);
const game = (id, side, lane, broken = true) => {
  const store = new PlayerStore(() => '2026-12-13', memoryStore(), true);
  store.switchFaction((UNITS[id].faction === 'alliance') !== !!side ? 'alliance' : 'horde');
  const sim = new CombatSim(store, { mode: 'practice', sigils: true, ai: false });
  // Allow both actors to reach a stationary target regardless of tower DPS.
  for (const t of sim.towers) t.atk = 0;
  if (broken) {
    sim.towers[(1 - side) * 3 + Number(lane > 0)].hp = 0;
    sim.keeps[1 - side].active = true;
  }
  return sim;
};
const round = (n) => +n.toFixed(3);
const healers = Object.values(UNITS).filter((u) => u.healerFollow);
let supportCases = 0,
  pairCases = 0,
  slowest = 0,
  mostOverlap = 0;
for (const side of [0, 1])
  for (const lane of [-1, 1])
    for (const hz of [30, 60, 120]) {
      const z = side ? 1 : -1;
      const sim = game(240, side, lane);
      const keep = sim.keeps[1 - side];
      keep.hp = 3060;
      sim.spawn(side, 244, lane * 2.55, z * 5.7);
      sim.spawn(side, 206, lane * 3.03, z * 4.56);
      const team = [sim.spawn(side, 240, lane * 4.15, z * 3), sim.spawn(side, 240, lane * 3.73, z * 2.44)];
      const first = [0, 0];
      let overlap = 0,
        casts = 0;
      sim.onMetric = (k, id) => {
        if (k === 'skill' && id === 240) casts++;
      };
      for (let i = 0; i < 12 * hz && !sim.result; i++) {
        sim.tick(1 / hz);
        if (Math.abs(team[0].x - team[1].x) < 1.25 && Math.abs(team[0].z - team[1].z) < 1.5) overlap += 1 / hz;
        team.forEach((a, j) => {
          assert(!inRiver(a));
          if (!first[j] && a.strikes) {
            assert(distance(a, keep) <= a.range + 0.551);
            first[j] = round(sim.elapsed);
          }
        });
      }
      assert(
        first.every((t) => t > 0 && t <= 3.4) && casts >= 2 && overlap < 0.8,
        JSON.stringify({ first, casts, overlap }),
      );
      if (side === 0 && lane === -1 && hz === 60)
        console.log('Anduin', { first, strikes: team.map((a) => a.strikes), casts, overlap: round(overlap) });
      for (const u of healers) {
        const g = game(u.id, side, lane);
        const leader = g.spawn(side, u.faction === 'alliance' ? 246 : 150, lane * 4.2, z * 3.7);
        const a = g.spawn(side, u.id, lane * 4.4, z * 2.21);
        leader.hp *= 0.4;
        const hp = leader.hp;
        g.tick(1 / hz);
        assert(leader.hp > hp && a.moving, u.name + ' should heal while advancing');
        for (let i = 0; i < 10 * hz && !a.strikes; i++) {
          g.tick(1 / hz);
          assert(!inRiver(a));
        }
        assert(a.strikes, u.name + ' stranded by artillery');
        supportCases++;
      }
      for (const id of [101, 105, 201, 205])
        for (const broken of [false, true]) {
          for (const x of [1.7, 3.25, 4.2, 5.35, 6.8]) {
            const g = game(id, side, lane, broken);
            g.queues[side][0] = id;
            assert(g.deploy(0, lane * x, -z * 4.15, side));
            const [a, b] = g.units;
            let crossed = 0,
              near = 0;
            for (let i = 0; i < 19 * hz && !(a.strikes && b.strikes); i++) {
              g.tick(1 / hz);
              for (const v of [a, b]) {
                assert(!inRiver(v), 'water');
                if (Math.abs(v.z) <= BANK) assert.equal(Math.sign(v.x), lane);
              }
              if (Math.abs(a.z) < 0.4 && Math.abs(b.z) < 0.4) {
                crossed++;
                assert(Math.abs(a.x - b.x) > 1.5, 'bridge squeeze');
              }
              if (Math.abs(a.x - b.x) < 0.9 && Math.abs(a.z - b.z) < 1.18) near += 1 / hz;
            }
            assert(a.strikes && b.strikes, JSON.stringify({ id, side, lane, x, hz, broken }));
            if (x === 4.2) assert(crossed > 0);
            slowest = Math.max(slowest, g.elapsed);
            mostOverlap = Math.max(mostOverlap, near);
            pairCases++;
          }
        }
    }
const frozen = game(240, 0, -1);
const hero = frozen.spawn(0, 240, -4.2, -3);
hero.root = 1;
frozen.tick(0.7);
assert(!hero.moving && hero.z === -3);
frozen.tick(5);
assert(hero.strikes);
const survivor = game(201, 0, -1);
survivor.queues[0][0] = 201;
assert(survivor.deploy(0, -4.2, 4));
const [lost, mate] = survivor.units;
lost.hp = 0;
survivor.tick(13);
assert(mate.strikes > 0, 'dead partner must release formation');
const seal = game(201, 0, -1);
seal.elapsed = 21;
seal.queues[0][0] = 201;
assert(seal.deploy(0, -4.2, 3));
seal.tick(4);
assert.equal(seal.sigils.counts[0], 1);
const stunned = game(240, 0, -1);
const support = stunned.spawn(0, 240, -4.2, -3);
support.stun = 1;
stunned.tick(0.8);
assert.equal(support.z, -3);
stunned.tick(6);
assert(support.strikes > 0);
const split = game(201, 0, -1, false);
split.queues[0][0] = 201;
assert(split.deploy(0, 0, 4));
split.tick(7);
assert(split.units[0].x < -3 && split.units[1].x > 3);
console.log('PASS', { supportCases, pairCases, slowest: round(slowest), mostOverlap: round(mostOverlap) });

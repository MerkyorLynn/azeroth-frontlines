// A fixed policy and the same opening hands for both builds. Run with node src/qa/crossings.mjs [reference.mjs].
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const moduleText = (
  await build({
    stdin: {
      contents: `export { CombatSim } from './src/engine/CombatSim';
    export { PlayerStore, memoryStore } from './src/state/PlayerStore';
    export { UNITS, STARTERS, GOLDEN_DECK } from './src/data/units';`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  })
).outputFiles[0].text;
const { CombatSim, PlayerStore, memoryStore, UNITS, STARTERS, GOLDEN_DECK } = await import(
  process.argv[2]
    ? pathToFileURL(process.argv[2]).href
    : 'data:text/javascript;base64,' + Buffer.from(moduleText).toString('base64')
);

function play(faction, deck, seed, flags, sigils) {
  const store = new PlayerStore(() => '2026-12-12', memoryStore(), true);
  store.switchFaction(faction);
  store.army.deck = deck[faction].slice();
  const game = new CombatSim(store, { mode: 'practice', banners: flags, sigils });
  const across = new Set(),
    fielded = new Set();
  const stats = { faction, deck: deck === STARTERS ? 'starter' : 'golden', seed, flags };
  let count = 0,
    firstHit = 0;
  for (let step = 0; !game.result && step < 10801; step++) {
    if (step % 30 === 0) {
      const slot = (count * ((seed % 3) + 1) + seed) % 4;
      const left = (Math.floor(count / (1 + (seed % 4))) + seed) % 2;
      const lane = left ? -1 : 1;
      const x = lane * (4.2 + ((count % 3) - 1) * 0.51);
      const z = [2.3, 4.8, 7.5][Math.floor(seed / 4)] + (count % 2) * 0.6;
      if (game.deploy(slot, x, z)) count++;
      if (flags && game.useBanner) {
        for (const dir of [lane, -lane]) {
          const troops = game.units.filter((a) => !a.side && !a.isFlying && a.x * dir > 0 && a.z >= -1.6 && a.z <= 4.7);
          if (troops.length && game.useBanner(0, dir)) break;
        }
      }
    }
    game.tick(1 / 60);
    for (const a of game.units) {
      if (a.isFlying) continue;
      assert(Math.abs(a.z) > 1.6 || (Math.abs(a.x) >= 3 && Math.abs(a.x) <= 5.4));
      fielded.add(a);
      if ((a.side ? a.z : -a.z) > 1.6) across.add(a);
    }
    if (!firstHit && game.towers.some((t) => t.hp < t.maxHp)) firstHit = game.elapsed;
  }
  assert(game.result);
  return {
    ...stats,
    deployed: count,
    fielded: fielded.size,
    crossings: across.size,
    firstHit,
    crowns: game.crowns,
    won: game.result.victory,
    overtime: game.overtime,
    time: game.result.durationSec,
    banners: game.banners?.map((b) => b.used),
    sigils: game.sigils?.counts,
  };
}

for (const [flags, sigils] of CombatSim.prototype.useBanner
  ? [
      [false, false],
      [true, false],
      [true, true],
    ]
  : [[false, false]]) {
  const games = [];
  for (const f of ['horde', 'alliance'])
    for (const deck of [STARTERS, GOLDEN_DECK])
      for (let seed = 0; seed < 12; seed++) games.push(play(f, deck, seed, flags, sigils));
  if (process.env.DETAIL) for (const g of games) console.log(JSON.stringify(g));
  const sum = (fn) => games.reduce((n, g) => n + Number(fn(g)), 0);
  console.log(
    JSON.stringify({
      flags,
      sigils,
      sigilsUsed: [0, 1].map((i) => sum((g) => g.sigils?.[i] ?? 0)),
      matches: games.length,
      deployed: sum((g) => g.deployed),
      crossings: sum((g) => g.crossings),
      ground: sum((g) => g.fielded),
      hit: sum((g) => !!g.firstHit),
      avgFirstHit: sum((g) => g.firstHit) / sum((g) => !!g.firstHit),
      towerBreaks: sum((g) => g.crowns.some(Boolean)),
      overtime: sum((g) => g.overtime),
      wins: sum((g) => g.won),
      seconds: sum((g) => g.time),
      flagsUsed: [0, 1].map((i) => sum((g) => g.banners?.[i] ?? 0)),
    }),
  );
}

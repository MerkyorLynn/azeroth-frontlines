// Reproducible first-mission comparison. Same AI, starting budget, lane
// choices and deployment attempts in both arms. No items or forced results.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const mod = (
  await build({
    stdin: {
      contents: `export { CombatSim } from './src/engine/CombatSim';
    export { PlayerStore, memoryStore } from './src/state/PlayerStore';`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  })
).outputFiles[0].text;
const { CombatSim, PlayerStore, memoryStore } = await import(
  'data:text/javascript;base64,' + Buffer.from(mod).toString('base64')
);

function run(faction, guided, seed) {
  const s = new PlayerStore(() => '2026-12-13', memoryStore(), true);
  s.beginGuide(faction);
  s.acceptCommander();
  // Guide has a curated reserve. The ordinary deck builder uses card stats.
  if (!guided) s.pauseGuide();
  s.autoDeck();
  s.pauseGuide();
  const game = new CombatSim(s, { mode: 'campaign', stage: 1 });
  assert.deepEqual(game.deck, s.deck);
  const lane = seed % 2 ? 4.2 : -4.2;
  let moves = 0,
    crossed = false,
    hit = false;
  for (let tick = 0; tick <= 10800 && !game.result; tick++) {
    if (tick % (36 + 6 * (seed % 5)) === 0) {
      const slot = moves < 3 ? moves : (seed + 3 * moves + Math.floor(moves / (1 + (seed % 4)))) % 4;
      const change = moves >= 3 && (moves + seed) % 7 < Math.floor(seed / 8);
      const x = change ? -lane : lane;
      const z = moves < 3 ? [2.8, 4.6, 4][moves] : 2.5 + ((moves * 5 + seed) % 9) * 0.47;
      if (game.deploy(slot, x, z)) moves++;
    }
    game.tick(1 / 60);
    if (!crossed) crossed = game.units.some((a) => !a.side && !a.isFlying && a.z < -1.6);
    if (!hit) hit = game.towers.some((t) => t.side && t.hp < t.maxHp);
  }
  assert(game.result && s.canSwitch && moves >= 3);
  return { deck: game.deck, won: game.result.victory, crowns: game.crowns[0], overtime: game.overtime, crossed, hit };
}
for (const faction of ['horde', 'alliance'])
  for (const guided of [false, true]) {
    const rows = Array.from({ length: 32 }, (_, i) => run(faction, guided, i));
    const sum = (key) => rows.reduce((acc, row) => acc + Number(row[key]), 0);
    if (guided) {
      assert(
        rows.every((row) => row.crossed && row.hit),
        'Each strategy should reach a tower',
      );
      assert(rows.every((row) => row.deck.length === 8 && new Set(row.deck).size === 8));
    }
    console.log(
      JSON.stringify({
        faction,
        guided,
        deck: rows[0].deck,
        matches: rows.length,
        wins: sum('won'),
        overtime: sum('overtime'),
        crowns: sum('crowns'),
        crossed: sum('crossed'),
        hit: sum('hit'),
      }),
    );
  }

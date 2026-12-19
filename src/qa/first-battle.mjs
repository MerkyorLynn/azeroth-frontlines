// Reproducible first-mission comparison. Same AI, starting budget, lane
// choices and deployment attempts in both arms. No items or forced results.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const mod = (
  await build({
    stdin: {
      contents: `export { SoloCombatSim as CombatSim } from './src/engine/CombatSim';
    export { strongholdStats, countLit } from './src/data/talents';
    export { PlayerStore, memoryStore } from './src/state/PlayerStore';`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  })
).outputFiles[0].text;
const { CombatSim, PlayerStore, memoryStore, strongholdStats, countLit } = await import(
  'data:text/javascript;base64,' + Buffer.from(mod).toString('base64')
);

for(const unlock of [true,false]) for(const faction of ['horde','alliance']){
  const store = new PlayerStore(()=>'2026-12-13',memoryStore(),unlock);
  store.switchFaction(faction);
  for(const mode of ['campaign','practice','arena','boss_raid'])for(const stage of [1,2,3,4,5,8,9,10,21]){
    const sim=new CombatSim(store,{mode,stage,ai:false});
    const stats=strongholdStats(sim.enemy.level,countLit(sim.enemy.mask),sim.enemy.command,{
      bastion:sim.boss || (mode==='campaign' && stage>=11),
      fortifiedGuards:stage>=10 && (mode==='campaign' || sim.boss),
    });
    const hp=(mode==='campaign' && [0,faction==='horde'?900:600,1470][stage]) || stats.guard.hp;
    assert.deepEqual(sim.towers.map(t=>t.hp),[2100,2100,3600,hp,hp,stats.king.hp]);
    if(mode==='campaign') {
      assert.equal(sim.advanced,stage>=3);
      assert.equal(sim.enemy.counter,stage>=9);
      if(stage===3)assert.equal(sim.towers[3].hp,2181);
    }
    assert(sim.towers.every(t=>t.hp===t.maxHp));
    assert.equal(sim.energy,sim.openingSiege?5.5:5);
    assert(Math.abs(sim.secondsToAfford(6)-(sim.openingSiege?.925:2.4))<1e-8);
    sim.elapsed=59; sim.elixir[0]=5;
    assert(Math.abs(sim.secondsToAfford(6)-1.7)<1e-8);
    sim.elapsed=61;
    assert.equal(sim.secondsToAfford(6),1.2);
    sim.elapsed=8;sim.elixir[0]=sim.openingSiege?5.5:5;
    const events=[];
    sim.onMetric=(...args)=>events.push(args);
    sim.damage(sim.keeps[0],sim.towers[3],99999);
    const expected=stage===1&&mode==='campaign'?2:0;
    assert.equal(sim.units.length,expected);
    assert(sim.units.every(a=>a.reinforcement&&a.x<0&&a.z>1.6&&a.ledger.key==='relief'));
    sim.damage(sim.keeps[0],sim.towers[4],99999);
    assert.equal(sim.units.length,expected);
    assert.equal(sim.energy,sim.openingSiege?5.5:5);
    assert.deepEqual(events,[['breach',1,0],['breach',2,0]]);
  }
}
console.log('PASS 144 tower and income cases including both progression modes');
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
  let firstTower = 0;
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
    if(!firstTower && game.crowns[0])firstTower = game.elapsed;
    if (!crossed) crossed = game.units.some((a) => !a.side && !a.isFlying && a.z < -1.6);
    if (!hit) hit = game.towers.some((t) => t.side && t.hp < t.maxHp);
  }
  assert(game.result && s.canSwitch && moves >= 3);
  return { seconds:game.elapsed,firstTower,deck: game.deck, won: game.result.victory, crowns: game.crowns[0], overtime: game.overtime, crossed, hit };
}
for (const faction of ['horde', 'alliance'])
  for (const guided of [false, true]) {
    const rows = Array.from({ length: 32 }, (_, i) => run(faction, guided, i));
    function median(numbers) {
      numbers.sort((a,b)=>a-b);
      const i=Math.floor(numbers.length/2);
      return numbers.length ? +((numbers[i]+numbers[numbers.length-1-i])/2).toFixed(2) : null;
    }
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
        firstTowerMedian:median(rows.map(x=>x.firstTower).filter(Boolean)),
        winMedian:median(rows.filter(x=>x.won).map(x=>x.seconds)),
        winsBy65:rows.filter(x=>x.won&&x.seconds<=65).length,
        wins: sum('won'),
        overtime: sum('overtime'),
        crowns: sum('crowns'),
        crossed: sum('crossed'),
        hit: sum('hit'),
      }),
    );
  }

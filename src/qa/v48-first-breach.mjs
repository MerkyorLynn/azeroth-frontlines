import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {game, player} from './v37-fixture.mjs';
import {simulate} from './v47-simulation.mjs';

// 6c9de17, V47 guided policy at 30 Hz. Each preset plays seeds 0..511.
const seeds = 512;
const winsV47 = {horde: [2045, 2046], alliance: [2047, 2048]};
const out = join(process.env.AF_QA_OUT || 'qa-output', 'v48');
mkdirSync(out, {recursive: true});

function quantile(sorted, p) {
  const k = (sorted.length - 1) * p;
  const lo = sorted[Math.floor(k)], hi = sorted[Math.ceil(k)];
  return lo === hi ? lo : lo + (hi - lo) * (k % 1);
}

function checkDefense(faction, rapid) {
  const options = {mode:'campaign', rapid, seed:48};
  const second = new game.CombatSim(player(faction), {...options, stage:2});
  assert.deepEqual(second.towers.slice(3,5).map(t => [t.hp,t.maxHp]), [[1470,1470],[1470,1470]]);
  assert.equal(second.energy, rapid ? 6.5 : 5);
  assert(!second.openingSiege);

  const idle = new game.CombatSim(player(faction), {...options, stage:1});
  const hp = rapid ? 525 : faction === 'horde' ? 900 : 600;
  assert.deepEqual(idle.towers.slice(3,5).map(t => [t.hp,t.maxHp]), [[hp,hp],[hp,hp]]);
  const damaged = () => idle.towers.some(t => !t.side && t.hp < t.maxHp);
  while (!idle.result && idle.elapsed < 60 && !damaged()) idle.tick(1/30);
  assert(idle.spent[1] > 0 && damaged(), 'Undefended towers must take damage');
  return idle.elapsed;
}

function run(faction, rapid) {
  const pace = rapid ? 'quick' : 'standard';
  const firstDamage = checkDefense(faction, rapid);
  const games = [];
  for (let slot=0; slot<4; slot++) {
    for (let seed=0; seed<seeds; seed++) {
      const g = simulate(faction,slot,rapid,1,seed,1,seed%3!==0);
      assert(g.log.length && g.duration > 10, JSON.stringify({faction,pace,slot,seed}));
      games.push({slot,seed,breach:g.metricBreach,duration:g.duration,win:g.win,arrow:g.arrow});
    }
  }
  // Keep losses and missing events in the denominator, even in sudden death.
  const breaches = games.map(g => g.breach ?? Infinity).sort((a,b) => a-b);
  const finishes = games.map(g => g.duration).sort((a,b) => a-b);
  const row = {
    faction, pace, n:games.length, wins:games.filter(g => g.win).length,
    missing:games.filter(g => g.breach===null).length,
    by237:breaches.filter(t => Math.round(t*30) <= 711).length, // 23.7 s at 30 Hz
    p25:quantile(breaches,.25), median:quantile(breaches,.5), p75:quantile(breaches,.75),
    finish:quantile(finishes,.5), shortest:finishes[0], firstDamage
  };
  writeFileSync(join(out,faction+'-'+pace+'.json'), JSON.stringify({row,games}));
  console.log(row);
  assert.equal(row.n,2048);
  assert(row.wins >= winsV47[faction][Number(rapid)]);
  assert(row.median <= 25 && row.p75 <= 35);
  assert(row.finish >= 40 && row.finish <= 55);
  return row;
}

for (const faction of ['horde','alliance']) {
  const standard = run(faction,false);
  const quick = run(faction,true);
  assert(quick.median < standard.median && quick.finish < standard.finish, faction);
}
console.log('PASS V48 first breach, 8192 matches at 30 Hz');

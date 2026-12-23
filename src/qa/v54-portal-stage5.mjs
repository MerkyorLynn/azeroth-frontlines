import {portalContract,portalFixture} from './v54-contract.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {game} from './v37-fixture.mjs';

const out = join(process.env.AF_QA_OUT || 'artifacts/qa','v54');
mkdirSync(out,{recursive:true});
await portalContract(await portalFixture());
const mutations = [
  {id:'M1',file:'saveTransfer.ts',from:'checksum(bytes) !== parts[3]',to:'false',expected:'M1 checksum mismatch'},
  {id:'M2',file:'CombatSim.ts',from:'override countersFirstBoss() { return true;',
    to:'override countersFirstBoss(bond: HeroBond) { return bond.stage === 5;',expected:'M2 first field pairing 暗夜眷侣'},
  {id:'M3',file:'saveTransfer.ts',from:'history.replaceState(history.state,',to:'void (history.state,',
    expected:'M3 clear carry before decoding'},
];
for(const mutation of mutations) {
  const api = await portalFixture(mutation);
  await assert.rejects(portalContract(api),err=>err.code==='ERR_ASSERTION' && err.message.startsWith(mutation.expected),
    mutation.id+' survived or failed outside the intended assertion');
  mutation.status='KILLED';
  console.log(mutation.id,mutation.status,mutation.expected);
}
writeFileSync(join(out,'mutations.json'),JSON.stringify(mutations,null,2));
const {CombatSim: SoloCombatSim, UNITS, choices} = game;
function random(seed) {
  let v = Math.imul(seed+1,2654435761) >>> 0;
  return () => (v = (Math.imul(v,1664525)+1013904223) >>> 0) / 4294967296;
}

// Settle four wins through the real campaign reward path. The same seed
// controls shard rolls for each lineup, independently of tactical decisions.
function recruit(faction,slot,seed) {
  const s = new game.PlayerStore(()=>'2026-12-23',game.memoryStore());
  s.beginGuide(faction);
  assert(s.selectStarterBond(slot));
  s.acceptCommander();
  s.autoDeck();
  s.pauseGuide();
  assert.equal(s.data.talentPoints,12);
  assert(choices(s)[slot].ids.every(id=>s.deck.includes(id)));
  const savedRandom = Math.random;
  try {
    Math.random = random(seed);
    for (let stage=1;stage<=4;stage++) {
      const g = new SoloCombatSim(s,{mode:'campaign',stage,seed});
      assert.equal(g.settle(true).rewards.heroShards,12);
      // Spend only the initial twelve points, leave subsequent awards banked.
      if (stage===1) {
        for (const index of [0,1,2,4,5,6]) assert(s.learn(s.commander.id,index));
        assert.equal(s.data.talentPoints,5);
      } else s.forge(s.deck,true);
    }
  } finally { Math.random = savedRandom; }
  s.rememberArrowLesson();
  assert.equal(s.army.stage,5);
  assert.equal(s.army.wins,4);
  return s;
}

function simulate(faction,slot,seed) {
  const s = recruit(faction,slot,seed);
  const sim = new SoloCombatSim(s,{mode:'campaign',stage:5,seed});
  assert(sim.average<4.5 && !sim.rapid);
  const waves = [];
  let flare = null, arrow = null, bond = null;
  sim.onMetric=(event,id,side)=>{
    if(side && event==='deploy') waves.push([id,sim.elapsed]);
    if(side && event==='item' && id==='arrow') flare=sim.elapsed;
  };
  // V47 normal player. Act only on visible units, cards and available elixir.
  const rand=random(seed), lane=rand()<.5 ? -4.2 : 4.2, focus=rand();
  let next=1+rand()*4, moves=0;
  while (!sim.result && sim.elapsed<181) {
    if (sim.openingBondAnswered) bond ??= sim.elapsed;
    if (seed%3!==0 && arrow===null && sim.elapsed>=14 && !sim.skyArrowWait &&
        (sim.overtime || sim.crowns[1]>0 || sim.towers.some(t=>!t.side && t.hp>0 && t.hp<t.maxHp*.68))) {
      assert(sim.fireSkyArrow());
      arrow=sim.elapsed;
    }
    if (sim.elapsed>=next) {
      const foe=sim.units.filter(a=>a.side && a.z>0 && a.stealth<=0).sort((a,b)=>b.z-a.z)[0];
      const leader=sim.units.find(a=>!a.side && !a.summonName && a.unit.id===s.commander.id);
      const guard=leader && foe && Math.hypot(leader.x-foe.x,leader.z-foe.z)<4.6;
      const x=guard ? leader.x : foe && foe.z>3 ? foe.x : rand()<.35*focus ? -lane : lane;
      const hand=sim.queue.slice(0,4).map((id,i)=>{
        const u=UNITS[id];
        const score=rand()*1.6 + (u.rarity===5 ? 1.45 : 0) + (guard && u.archetype==='melee'?4:0)
          + (foe?.isFlying && u.canTargetAir ? 3 : 0) - (foe && u.buildingOnly ? 1 : 0);
        return {i,u,score};
      }).sort((a,b)=>b.score-a.score);
      const first=hand[0];
      const chosen=moves && first.u.rarity===5 && !guard && (!foe || foe.z<2.5) && rand()<.84 ?
        first : hand.find(p=>p.u.elixirCost<=sim.energy);
      if (chosen && chosen.u.elixirCost<=sim.energy) {
        const ranged=chosen.u.attackRange>=3;
        const z=guard ? leader.z-.8 : foe ? Math.min(10,foe.z+(ranged?3:1)) : 2+rand()*2.5+(ranged?1:0);
        if (sim.deploy(chosen.i,x+.9*(rand()-.5),Math.max(1.88,z))) moves++;
      }
      next+=1.6+rand()*2.8;
    }
    sim.tick(1/30);
  }
  const boss=sim.bossSpawnAt;
  assert(sim.result && boss>=18 && boss<34,JSON.stringify({faction,slot,seed,boss,waves}));
  if(faction==='alliance') {
    assert(boss>=26 && waves[0][1]>=3.2 && sim.bossId===136);
    const paid=waves.slice(waves.findIndex(([id])=>id===136));
    for(let i=1;i<paid.length;i++) assert(paid[i][1]-paid[i-1][1]+1e-8 >= (i===1 ? 8.5 : 4.6));
    assert(flare===null || flare>=44);
  }
  return {faction,slot,seed,name:choices(s)[slot].name,deck:sim.deck,levels:sim.deck.map(id=>s.powerLevel(id)),
    average:sim.average,win:sim.result.victory,seconds:sim.elapsed,crowns:sim.crowns,moves,boss,waves,bond,arrow,flare};
}
const games=[], summary=[];
for(const faction of ['alliance','horde']) for(let slot=0;slot<4;slot++) {
  const runs=Array.from({length:64},(_,seed)=>simulate(faction,slot,seed));
  games.push(...runs);
  const wins=runs.filter(r=>r.win).length;
  const row={faction,slot,name:runs[0].name,n:runs.length,wins,rate:wins/runs.length,
    bonds:runs.filter(r=>r.bond!==null).length,arrows:runs.filter(r=>r.arrow!==null).length};
  console.log(JSON.stringify(row));
  summary.push(row);
}
const totals=Object.fromEntries(['alliance','horde'].map(f=>[f,games.filter(g=>g.faction===f && g.win).length]));
console.log(totals);
writeFileSync(join(out,'stage5.json'),JSON.stringify({hz:30,totals,summary,games}));
assert.equal(games.length,512);
assert(totals.alliance>=.75*256 && totals.alliance<=.95*256);
assert(summary.slice(0,4).every(r=>r.rate>=.68));
assert(totals.horde>=.75*256);

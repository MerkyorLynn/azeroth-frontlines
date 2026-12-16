// Matched 30 Hz cohorts. Same default deck, legal skill purchases and decision
// policy in both factions. These are offline rates, not player telemetry.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {build} from 'esbuild';
const bundle = await build({
  stdin: {contents: [
    "export {PlayerStore, memoryStore} from './src/state/PlayerStore'",
    "export {CombatSim} from './src/engine/CombatSim'",
    "export {playerTalents} from './src/data/rivals'",
    "export {UNITS, FIRST_BATTLE_DECK} from './src/data/units'",
  ].join('\n'), resolveDir:process.cwd()},
  bundle:true, write:false, platform:'node', format:'esm',
});
const {PlayerStore,memoryStore,CombatSim,playerTalents,UNITS,FIRST_BATTLE_DECK} =
  await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const hz=30, n=500;
const profiles = {single:1.25, mixed:2.25, duo:2.5};

function setup(faction, level, profile) {
  const store=new PlayerStore(()=>'2026-12-16',memoryStore(),true);
  store.switchFaction(faction);
  store.army.deck=[...FIRST_BATTLE_DECK[faction]];
  for(const id of store.deck) store.army.cards[id].level=level;
  store.data.talentPoints=64;
  const learn=(id,nodes)=>{for(const node of nodes) assert(store.learn(id,node));};
  const leader=faction==='alliance'?244:136;
  learn(leader,[8,9,10,11]);
  learn(0,[12,13,14]);
  // Four nodes on one of eight cards give (.5 + 2)/2 = 1.25.
  // Include two separate cohorts which really reached the old four-node mirror.
  if(profile==='mixed') {
    learn(144,[0,1,2]);
    learn(store.deck[0],[0]);
  } else if(profile==='duo') learn(144,[8,9,10,11]);
  assert.equal(store.mask(leader),0xf00);
  const t=playerTalents(store);
  assert.equal(t.playerCoreNodes,profiles[profile]);
  assert.equal(t.playerCmdNodes,3);
  assert(t.echo);
  return store;
}

function simulate(seed,faction,stage,profile) {
  const store=setup(faction,2+seed%2,profile);
  const game=new CombatSim(store,{stage,seed});
  const opponents=game.queues[1].slice();
  assert.equal(opponents.filter(id=>UNITS[id].rarity===5).length,stage===4?0:2);
  if(stage===4) assert(!opponents.some(id=>UNITS[id].isFlying));
  if(stage===10) assert.equal(game.enemy.level,4);
  assert(!(game.enemy.mask & (1<<11)),profile+' leaked Echo');
  let v=Math.imul(seed+1,2654435761)>>>0;
  const rand=()=>((v=(Math.imul(v,1664525)+1013904223)>>>0)/4294967296);
  // Preserve balance.mjs's novice policy: 3 in 4 use their flare, with a
  // preference for the core and a variable response time. No hidden AI state.
  const lane=rand()<.5?-4.2:4.2;
  const arrowTime=seed%4===0?Infinity:4+rand()*17;
  const focus=rand();
  let next=1+rand()*4, moves=0, spent=0, flare;
  game.onMetric=(event,id,side)=>{
    if(side && event==='deploy') spent+=UNITS[id].elixirCost;
    if(side && event==='item' && id==='arrow') {
      assert.equal(flare,undefined);
      flare=game.elapsed;
      assert(game.bossSpawnAt!==undefined && flare-game.bossSpawnAt>=6.5);
      // Only the V37 tactical answer can preempt the ordinary 14 s respite.
      if (flare-game.bossSpawnAt<14) {
        assert(flare>=24 && game.usedArrow[0]);
        assert(game.towers.some(t=>t.side && t.hp>0 && t.hp<t.maxHp*.55) ||
          (game.crowns[0] && game.units.some(a=>!a.side && a.hp>0 && a.stealth<=0)));
      }
    }
  };
  while(!game.result && game.elapsed<181) {
    if(game.elapsed>=arrowTime && !game.usedArrow[0]) game.fireSkyArrow();
    if(game.elapsed>=next) {
      const x=rand()<.35*focus?-lane:lane;
      const hand=game.queue.slice(0,4).map((id,i)=>{
        const u=UNITS[id];
        return {i,u,score:rand()*1.6+(u.rarity===5?1.45:0)};
      }).sort((a,b)=>b.score-a.score);
      const first=hand[0];
      const chosen=moves && first.u.rarity===5 && rand()<.84 ? first
        : hand.find(p=>p.u.elixirCost<=game.energy);
      if(chosen) {
        const z=2+rand()*2.5+(chosen.u.attackRange>=3?1:0);
        if(game.deploy(chosen.i,x+.9*(rand()-.5),z)) moves++;
      }
      next+=.65+rand()*1.55;
    }
    game.tick(1/hz);
  }
  assert(game.result && spent===game.spent[1]);
  if(stage===10)assert(game.bossSpawnAt!=null);
  assert.equal(flare!==undefined,game.usedArrow[1]);
  return {win:game.result.victory,seconds:game.result.durationSec,boss:game.bossSpawnAt,flare};
}

// Check both sides of the core threshold, including the unchanged late game.
for(const faction of ['alliance','horde']) {
  for(const core of [7,8,12]) {
    const store=setup(faction,3,'single');
    for(const id of store.deck) store.army.cards[id].mask=0xf00|((1<<(core-4))-1);
    const game=new CombatSim(store,{stage:10,seed:36,ai:false});
    assert.equal(playerTalents(store).playerCoreNodes,core);
    assert.equal(!!(game.enemy.mask & (1<<11)),core>=8);
    if(core<8)continue;
    game.elapsed=18;
    game.elixir[1]=10;
    assert(!game.bossFlareReady());
    game.think();
    assert.equal(game.bossSpawnAt,18);
    const keep=game.keeps[1], tower=game.towers[4];
    keep.hp=keep.maxHp*.55;
    game.elapsed=31.99;
    assert(!game.bossFlareReady());
    game.elapsed=32;
    assert(game.bossFlareReady());
    keep.hp=keep.maxHp;
    assert(!game.bossFlareReady());
    tower.hp=tower.maxHp*.49;
    assert(game.bossFlareReady());
    tower.hp=tower.maxHp;
    game.elapsed=67.99;
    assert(!game.bossFlareReady());
    game.elapsed=68;
    assert(game.bossFlareReady());
    const veteran=new CombatSim(store,{stage:15,seed:36,ai:false});
    veteran.elapsed=17.99;
    assert(!veteran.bossFlareReady());
    veteran.elapsed=18;
    assert(veteran.bossFlareReady());
  }
}

const summary=[];
for(const profile of Object.keys(profiles)) for(const stage of [4,10]) {
  const rates=[];
  for(const faction of ['alliance','horde']) {
    const runs=Array.from({length:n},(_,seed)=>simulate(seed,faction,stage,profile));
    const wins=runs.filter(r=>r.win).length;
    const flares=runs.filter(r=>r.flare!==undefined);
    const row={profile,core:profiles[profile],stage,faction,wins,n,rate:100*wins/n,
      meanSeconds:runs.reduce((s,r)=>s+r.seconds,0)/n,arrows:flares.length,
      minBossGap:flares.length?Math.min(...flares.map(r=>r.flare-r.boss)):null};
    console.log(JSON.stringify(row));
    summary.push(row);
    rates.push(row.rate);
    assert(stage===4 ? row.rate>=82 : row.rate>=62 && row.rate<=85,JSON.stringify(row));
  }
  assert(Math.abs(rates[0]-rates[1])<=(stage===4?10:12),JSON.stringify({stage,profile,rates}));
}
if(process.env.OUT)writeFileSync(process.env.OUT,JSON.stringify({hz,n,summary},null,2));
console.log('PASS',summary.length*n,'matches at',hz,'Hz');

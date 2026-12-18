// Reproduce the two real tutorial placements with an untrained starter deck.
// Use the actual simulator and fees. No items, forged cards or forced wins.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const code = (await build({stdin:{contents:`
  export {CombatSim} from './src/engine/CombatSim';
  export {PlayerStore,memoryStore} from './src/state/PlayerStore';
  export {healthy,opponent} from './src/data/rivals';
  export {FIRST_BATTLE_DECK,UNITS,opposite} from './src/data/units';
  export {SKILLS} from './src/data/skills';`,resolveDir:process.cwd()},
  bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].text;
const {CombatSim,PlayerStore,memoryStore,healthy,opponent,FIRST_BATTLE_DECK,UNITS,SKILLS,opposite} =
  await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
function fresh(side,storage=memoryStore()){
  const s=new PlayerStore(()=>'2026-12-14',storage,true);
  s.switchFaction(side);
  s.army.deck=[...FIRST_BATTLE_DECK[side]];
  return s;
}
for (const side of ['horde','alliance']) for(const rapid of [false,true]){
  const storage=memoryStore(), s=fresh(side,storage), id=s.commander.id;
  const g=new CombatSim(s,{stage:1,seed:0,rapid,ai:false});
  assert.equal(g.queue[3],id);
  for(let i=0;i<2;i++){
    assert.equal(UNITS[g.queue[i]].elixirCost,2);
    assert(g.deploy(i,4.2,2.4+i*2));
    assert.equal(g.finishPlacementLesson(),i===0?undefined:id);
  }
  assert.equal(g.energy,6);
  assert(g.deploy(g.queue.indexOf(id),4.2,4));
  assert.equal(g.energy,0);
  assert.equal(g.finishPlacementLesson(),undefined);
  const restored=fresh(side,storage);
  assert(restored.data.deployTaught);
  const replay=new CombatSim(restored,{stage:1,ai:false});
  assert.equal(replay.finishPlacementLesson(),undefined);
  assert.equal(replay.energy,5.5);
  const next=new CombatSim(fresh(side),{stage:1,ai:false});
  [next.queue[3],next.queue[6]]=[next.queue[6],next.queue[3]];
  for(let i=0;i<2;i++){
    assert(next.deploy(i,4.2,2+i));
    if(i===1){assert.equal(next.queue[4],id);next.elixir[0]=8;}
    next.finishPlacementLesson();
  }
  assert(next.queue.slice(0,4).includes(id));
  assert.equal(next.energy,8);
}
const results=[];
for(const side of ['horde','alliance'])for(const stage of [1,2]){
  const store=fresh(side), pool=new Set(), variants=new Set();
  let rare=0,heal=0;
  for(let seed=0;seed<4096;seed++){
    const {deck}=opponent(store,'campaign',stage,opposite(side),0,undefined,seed);
    assert(healthy(deck));
    rare+=deck.some(k=>UNITS[k].rarity>=4);
    heal+=deck.some(k=>UNITS[k].healerFollow||SKILLS[k]?.action==='heal_wave');
    for(const k of deck)pool.add(k);
    variants.add(deck.join());
    if(seed<=64)for(const rapid of [false,true]){
      const g=new CombatSim(store,{stage,seed,rapid});
      assert.deepEqual(g.queues[1],deck);
      while(!g.spent[1]&&g.elapsed<10)g.tick(1/60);
      assert(g.spent[1]>0&&g.elapsed>=4.5);
    }
  }
  assert.equal(rare+heal,0);
  assert(variants.size>4050);
  console.log(JSON.stringify({side,stage,deals:4096,rare,heal,variants:variants.size,pool:pool.size}));
}
for(const side of ['horde','alliance'])for(const stage of [1,2]){
  const n=Number(process.env.RUNS||128),losses=[];
  let first=0;
  for(let seed=0;seed<n;seed++){
    const s=fresh(side);
    if(stage===2){s.recordDeployment();s.recordDeployment();}
    const g=new CombatSim(s,{stage,seed});
    let v=(seed+1)*3727;
    const rand=()=>((v=(Math.imul(v,1664525)+1013904223)>>>0)/4294967296);
    const lane=seed%2?4.2:-4.2;
    let next=2.25+rand()*4,moves=0;
    while(!g.result&&g.elapsed<181){
      if(g.elapsed>=next){
        const hand=g.queue.slice(0,4);
        const slot=moves<2?moves:moves===2?hand.indexOf(s.commander.id):Math.floor(rand()*4);
        const x=lane*(moves>=3&&rand()<.18?-1:1);
        const z=moves===0?2.45:moves===1?4.6:2.35+rand()*2.8;
        if(g.deploy(slot,x,z)){
          g.finishPlacementLesson();
          moves++;
        }
        next=g.elapsed+(moves===1?2.7+rand()*1.2:1+rand()*1.6);
      }
      g.tick(1/60);
    }
    assert(g.result&&!g.usedArrow[0]);
    if(!seed)first={seconds:g.result.durationSec,win:g.result.victory,crowns:g.crowns};
    if(!g.result.victory)losses.push(seed);
  }
  const row={side,stage,n,wins:n-losses.length,first,losses,arrowOff:true};
  console.log(JSON.stringify(row)); results.push(row);
}
for(const row of results){
  assert(row.wins>=.92*row.n,JSON.stringify(row));
  if(row.stage===1)assert(row.first.win);
}

// Deterministic offline policy comparison. Uses the production simulator, card
// costs and actual legal deployments. No browser, network or persistent saves.
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const code=(await build({stdin:{contents:`
export { PlayerStore, memoryStore } from './src/state/PlayerStore';
export { SoloCombatSim as CombatSim } from './src/engine/CombatSim';
export { cardMask, commandMask } from './src/data/rivals';
export { UNITS, FIRST_BATTLE_DECK } from './src/data/units'`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].text;
const {PlayerStore,memoryStore,CombatSim,cardMask,commandMask,UNITS,FIRST_BATTLE_DECK}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const n=Number(process.env.RUNS||128), offset=Number(process.env.SEED||0), hz=Number(process.env.HZ||30);
function simulate(seed,faction,stage,trained) {
  let v=Math.imul(seed+1,2654435761)>>>0;
  const rand=()=>((v=(Math.imul(v,1664525)+1013904223)>>>0)/4294967296);
  const store=new PlayerStore(()=>'2026-12-14',memoryStore(),true);
  store.switchFaction(faction);
  store.army.deck=[...FIRST_BATTLE_DECK[faction]];
  const level=trained?({3:2,4:3,5:3,8:4,10:5,15:7}[stage]):stage<=2?1:1+seed%2;
  for(const k of store.deck)store.army.cards[k].level=level;
  const maxed=trained==='max';
  if(maxed){
    store.data.talentPoints=1000;
    for(const k of [...store.deck,0]) for(let i=0;i<(k?12:18);i++)assert(store.learn(k,i));
  }else if(trained){
    // One daily gift + four points per preceding win. No ads, shop or
    // bounty windfalls. Use the real costs and prerequisites on every node.
    const budget=12+4*(stage-1);
    store.data.talentPoints=budget;
    const support=stage>=15?3:stage>=10?2:1;
    const core=stage>=8?5:stage>=5?4:stage>=4?3:2;
    const command=stage>=15?5:stage>=10?4:stage>=5?3:stage>=4?2:1;
    const learn=(id,mask)=>{
      for(let i=0;i<18;i++)if(mask & (1<<i))assert(store.learn(id,i), 'illegal talent '+id+'/'+i);
    };
    for(const k of store.deck)learn(k,cardMask(UNITS[k].rarity===5?core:support));
    learn(0,commandMask(command));
  }
  store.save();
  const cost=trained?(maxed?1000:12+4*(stage-1))-store.data.talentPoints:0;
  const game=new CombatSim(store,{stage,seed});
  const opponent=game.queues[1].slice();
  const lane=rand()<.5?-4.2:4.2;
  const arrowTime=seed%4===0?Infinity:4+rand()*17;
  const focus=rand();
  let next=1+rand()*4,moves=0, spent=0;
  game.onMetric=(event,id,side)=>{if(event==='deploy'&&side)spent+=UNITS[id].elixirCost};
  while(!game.result && game.elapsed<181){
    if(game.elapsed>=arrowTime && !game.usedArrow[0])game.fireSkyArrow();
    if(game.elapsed>=next){
      const hand=game.queue.slice(0,4).map(k=>UNITS[k]);
      const enemies=game.units.filter(t=>t.side && t.z>0 && t.stealth<=0).sort((a,b)=>b.z-a.z);
      const core=game.units.find(t=>!t.side && !t.summonName && t.unit?.id===(faction==='alliance'?244:136));
      const guard=trained && core && enemies.find(t=>Math.hypot(core.x-t.x,core.z-t.z)<4.6);
      const prefer=trained && enemies.length?enemies[0]:null;
      const x=guard?core.x:prefer && prefer.z>3?prefer.x:rand()<.35*focus?-lane:lane;
      const priority=hand.map((u,i)=>{
        let score=rand()*1.6;
        if(u.rarity===5)score+=1.45;
        if(guard && u.archetype==='melee')score+=4;
        if(prefer?.isFlying && u.canTargetAir)score+=3;
        if(prefer && u.buildingOnly)score-=1;
        return {i,u,score};
      }).sort((a,b)=>b.score-a.score);
      const first=priority[0];
      const affordable=priority.find(p=>p.u.elixirCost<=game.energy);
      const chosen=(moves && first.u.rarity===5 && !guard && (!prefer || prefer.z<2.5) && rand()<.84)?first:affordable;
      if(chosen){
        const ranged=chosen.u.attackRange>=3;
        const z=guard?Math.max(1.86,core.z-.8):trained && prefer?Math.min(10,prefer.z+(ranged?3:1)):2+rand()*2.5+(ranged?1:0);
        if(game.deploy(chosen.i,x+.9*(rand()-.5),Math.max(1.88,z)))moves++;
      }
      next+=.65+rand()*1.55;
    }
    game.tick(1/hz);
  }
  assert(game.result && spent===game.spent[1]);
  return {seed,faction,stage,trained,opponent,level,pointsSpent:cost,enemyMask:game.enemy.mask,enemyCommand:game.enemy.command,won:game.result.victory,arrow:game.usedArrow[0],moves,
    seconds:game.result.durationSec,crowns:game.crowns,boss:game.bossSpawnAt,enemy:game.enemy.level,spent,...game.tactics};
}
// A double siege opening once ended this match before the enemy could
// afford its commander. Exercise it independently of the sampled window.
if(!process.env.SIDE || process.env.SIDE==='alliance'){
  const regression=simulate(4548,'alliance',10,false);
  assert(regression.boss>0 && regression.boss<=33,JSON.stringify(regression));
}
const results=[], summary=[];
for(const faction of (process.env.SIDE?[process.env.SIDE]:['alliance','horde']))for(const stage of (process.env.STAGES||'1,2,3,4,5,8,10,15').split(',').map(Number)){
  for(const trained of stage<=2?[false]:[false,true,'max']){
    const runs=Array.from({length:n},(_,i)=>simulate(i+offset,faction,stage,trained));
    results.push(...runs);
    const sum=key=>runs.reduce((v,row)=>v+Number(row[key]),0);
    const wins=sum('won'), rate=+(100*wins/n).toFixed(2);
    const target=stage<=2?[92,100]:stage<5?[0,100]:trained==='max'?[15,90]:trained?[70,85]:[35,55];
    const required=stage<=2 || (stage>=5 && faction==='alliance');
    const row={faction,stage,trained,n,wins,rate,seconds:Math.round(sum('seconds')/n),
      arrows:sum('arrow'),bosses:runs.filter(r=>r.boss!==undefined).length,dive:sum('dive'),breaker:sum('breaker'),flank:sum('flank'),escort:sum('escort'),required,target,pass:rate>=target[0]&&rate<=target[1]};
    summary.push(row);console.log(faction,stage,trained==='max'?'max':trained?'trained':'base',rate,row.seconds,'boss',row.bosses,'counters',row.dive,row.breaker,row.flank,row.escort);
  }
}
if(process.env.OUT)writeFileSync(process.env.OUT,JSON.stringify({n,hz,offset,summary,results},null,2));
if(process.env.GATE==='1'){
  assert(n>=100);
  assert(summary.every(r=>!r.required||r.pass));
  assert(summary.every(r=>r.stage%5 || r.n===r.bosses));
}

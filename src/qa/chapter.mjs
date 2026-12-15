// Deterministic offline policy comparison. Uses the production simulator, card
// costs and actual legal deployments. No browser, network or persistent saves.
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const code=(await build({stdin:{contents:`
export { PlayerStore, memoryStore } from './src/state/PlayerStore';
export { CombatSim } from './src/engine/CombatSim';
export { bondPlan } from './src/ui/BondLineup';
export { cardMask, commandMask } from './src/data/rivals';
export { UNITS, FIRST_BATTLE_DECK } from './src/data/units'`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].text;
const {bondPlan,PlayerStore,memoryStore,CombatSim,cardMask,commandMask,UNITS,FIRST_BATTLE_DECK}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const n=Number(process.env.RUNS||128), offset=Number(process.env.SEED||0), hz=Number(process.env.HZ||30);
const profile=process.env.TALENTS || 'normal';
assert(['normal','max','zero','grown'].includes(profile));
function simulate(seed,faction,stage,trained,arrow,slot=-1) {
  let v=Math.imul(seed+1,2654435761)>>>0;
  const rand=()=>((v=(Math.imul(v,1664525)+1013904223)>>>0)/4294967296);
  const store=new PlayerStore(()=>'2026-12-14',memoryStore(),true);
  store.switchFaction(faction);
  store.army.deck=[...FIRST_BATTLE_DECK[faction]];
  if(slot>=0) store.army.deck=bondPlan(store,slot);
  const level=profile==='grown'?4+seed%3:1+seed%2;
  for(const k of store.deck)store.army.cards[k].level=level;
  const first=faction==='alliance'?244:136;
  const cost=profile==='zero'?0:profile==='max'?12:1+(seed>>1)%2;
  store.army.cards[first].mask=cardMask(cost);
  if(profile==='max'){
    for(const k of store.deck)store.army.cards[k].mask=cardMask(12);
    store.army.command=commandMask(18);
  }
  if(profile==='grown'){
    store.army.command=commandMask(5);
    for(const k of store.deck)store.army.cards[k].mask=cardMask(UNITS[k].rarity===5?6:3);
  }
  store.save();
  const game=new CombatSim(store,{stage,seed});
  if(stage===5||stage===10)assert.equal(!!(game.enemy.mask & (1<<11)),profile==='max');
  const flares=[];
  let bonds=0, enemyBonds=0;
  const fielded=new Set(), castIds=new Set();
  game.onFx=e=>{
    if(!e.text?.startsWith('✦ 羁绊'))return;
    if(e.from?.side===0)bonds++;
    if(e.from?.side===1)enemyBonds++;
  };
  const cast=game.fireSkyArrow.bind(game);
  game.fireSkyArrow=(side=0)=>{const ok=cast(side);if(ok&&side===1)flares.push(game.elapsed);return ok};
  const opponent=game.queues[1].slice();
  const lane=rand()<.5?-4.2:4.2;
  let advance=lane;
  const release=4+rand()*17,arrowTime=arrow?release:Infinity;
  const focus=rand();
  let next=1+rand()*4,moves=0, spent=0;
  game.onMetric=(event,id,side)=>{
    if(!side)return;
    if(event==='deploy'){spent+=UNITS[id].elixirCost;fielded.add(id);}
    if(event==='skill')castIds.add(id);
  };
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
      let chosen=(moves && first.u.rarity===5 && !guard && (!prefer || prefer.z<2.5) && rand()<.84)?first:affordable;
      // The teaching arm plays the two marked partners back-to-front on
      // one lane. Read only already-visible opponents. From move 3 the
      // same novice policy is used, including its occasional misplays.
      const opening=slot>=0 && moves<2;
      if(opening)chosen=priority.find(p=>p.i===moves);
      const assault=game.units.find(t=>t.side && t.hp>0 && t.stealth<=0);
      if(opening && moves===0 && assault && stage<=8)advance=assault.x<0?-4.2:4.2;
      if(chosen){
        const ranged=chosen.u.attackRange>=3;
        const z=guard?Math.max(1.86,core.z-.8):trained && prefer?Math.min(10,prefer.z+(ranged?3:1)):2+rand()*2.5+(ranged?1:0);
        if(game.deploy(chosen.i,(opening?advance:x)+.9*(rand()-.5),opening?(moves===0?10.8:(ranged?5.4:2.1)):Math.max(1.88,z)))moves++;
      }
      next+=.65+rand()*1.55;
    }
    game.tick(1/hz);
  }
  assert(game.result && spent===game.spent[1]);
  const red=opponent.filter(k=>UNITS[k].rarity===5).length;
  const leader=faction==='horde'?251:151;
  if(stage===11){
    assert([leader,leader+1,leader+2,leader+3].every(k=>opponent.includes(k)));
    assert(red===1 || red===2);
  } else if(stage===12) {
    assert.equal(red,3);
    assert(opponent.includes(leader) && opponent.includes(leader+2));
  } else assert(stage<9 ? red<=1:red===2);
  assert.equal(flares.length,Number(game.usedArrow[1]));
  if(stage%5===0)assert(game.bossSpawnAt!=null);
  if(flares.length && (stage===5 || stage===10)) {
    const gap=flares[0]-game.bossSpawnAt;
    assert(stage===5 ? gap>=14 : Math.abs(gap)>=6.5,JSON.stringify({seed,faction,stage,profile,gap}));
  }
  return {slot,bonds,enemyBonds,fielded:[...fielded],castIds:[...castIds],flares,seed,faction,stage,trained,opponent,level,pointsSpent:cost,enemyMask:game.enemy.mask,enemyCommand:game.enemy.command,won:game.result.victory,arrow:game.usedArrow[0],moves,
    seconds:game.result.durationSec,crowns:game.crowns,boss:game.bossSpawnAt,enemy:game.enemy.level,spent,...game.tactics};
}


// LESSONS=1 adds a matched trial. Every seed, side, arrow choice and
// progression profile is shared. Exam slots rotate across the four profiles.
const results=[], summary=[];
const paired=process.env.LESSONS==='1';
for(const stage of (process.env.STAGES||'5,6,7,8,9,10').split(',').map(Number)){
  for(const faction of ['alliance','horde'])for(const guided of paired?[false,true]:[false])for(const arrow of [false,true]){
    const runs=Array.from({length:n},(_,i)=>{
      const slot=!guided?-1:stage<=8?stage-5:stage===11||stage===12?4:(i+Math.floor(i/4))%4;
      return simulate(i+offset,faction,stage,false,arrow,slot);
    });
    const wins=runs.filter(r=>r.won).length;
    results.push(...runs);
    summary.push({stage,faction,arrow,wins,n,guided,activated:runs.filter(r=>r.bonds).length});
    if(stage===11 || stage===12) {
      const lead=faction==='horde'?251:151, counts=summary.at(-1);
      counts.enemyBonds=runs.filter(r=>r.enemyBonds).length;
      counts.fielded=runs.filter(r=>r.fielded.includes(lead)).length;
      counts.cast=runs.filter(r=>r.castIds.includes(lead)).length;
      assert.equal(counts.fielded,n,'the paid trial commander must reach the field');
      assert(counts.cast>0,'the trial commander never cast a skill');
      console.log('trial',JSON.stringify(counts));
    } else console.log(stage,faction,guided?'bond':'default',arrow,wins,n);
  }
}
if(process.env.OUT)writeFileSync(process.env.OUT,JSON.stringify({n,hz,offset,profile,summary,results}));

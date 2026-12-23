import {build} from 'esbuild'
import assert from 'node:assert/strict';
const {CombatSim,BaseSim,PlayerStore,BANNER,memoryStore,UNITS,WIDTH,DEPTH,EDGE_X,EDGE_Z,BANK,POCKET_DEPTH,BRIDGE_X}=await import('data:text/javascript;base64,'+Buffer.from((await build({stdin:{contents:"export {WIDTH,DEPTH,EDGE_X,EDGE_Z,BANK,POCKET_DEPTH,BRIDGE_X} from './src/engine/geometry';export {SoloCombatSim as CombatSim,CombatSim as BaseSim,BANNER} from './src/engine/CombatSim';export {PlayerStore,memoryStore} from './src/state/PlayerStore';export {UNITS} from './src/data/units'",resolveDir:process.cwd()},platform:'node',bundle:true,write:false,format:'esm'})).outputFiles[0].text).toString('base64'))

function match(faction, options={}, unlocked=true) {
  const store=new PlayerStore(()=>'2026-12-13',memoryStore(),unlocked);
  store.switchFaction(faction);
  return new CombatSim(store,{mode:'campaign',stage:1,ai:false,...options});
}
for (const faction of ['horde','alliance']) for (const side of [0,1]) for(const lane of [-1,1]){
  const sim=match(faction);
  const across=side?1:-1;
  sim.towers[(1-side)*3+Number(lane>0)].hp=0;
  assert(sim.canDeploy(side,4*lane,across*4.2));
  assert(!sim.canDeploy(side,4*lane,across*4.201));
  assert(!sim.canDeploy(side,-4*lane,across*3));
  assert(!sim.canDeploy(side,4*lane,across*1.6));
  assert(!sim.canDeploy(side,0,across*3));
  assert(sim.canDeploy(side,-4*lane,-across*3));
}
console.log('PASS 8 directional pocket boundaries');
let snapCases=0, blocked=0;
for (const faction of ['horde','alliance']) for (const lane of [-1,1]) {
  const h=faction==='horde', unit=h?103:204, pair=h?101:201;
  function check(raw,expected,open=false,id=unit) {
    const sim=match(faction);
    if(open) sim.towers[3+Number(lane>0)].hp=0;
    sim.queue[0]=id;
    sim.elixir.fill(10);
    const p=sim.deploymentPoint(Object.freeze(raw));
    const valid=!!expected;
    assert.deepEqual(p,expected??raw);
    assert.equal(sim.preview(0,p).valid,valid);
    assert.equal(sim.deploy(0,p.x,p.z),valid);
    if(valid) {
      assert.equal(sim.units.length,id===136?4:id===244?2:UNITS[id].spawnCount===2?2:1);
      for(const a of sim.units) assert(sim.canDeploy(0,a.x,a.z),JSON.stringify({id,raw,p,x:a.x,z:a.z}));
      if(id===unit) assert.deepEqual([sim.units[0].x,sim.units[0].z],[p.x,p.z]);
      snapCases++;
    } else {
      assert.equal(sim.energy,10);
      assert.equal(sim.units.length,0);
      blocked++;
    }
  }
  const shore=BANK+0.04;
  for (const x of [0,lane*BRIDGE_X,lane*EDGE_X,lane*WIDTH/2]) {
    for (const z of [0,0.01,BANK,BANK+0.01,4,EDGE_Z,DEPTH/2])
      check({x,z},{x:Math.max(-EDGE_X,Math.min(EDGE_X,x)),z:Math.max(shore,Math.min(EDGE_Z,z))});
    for (const z of [-0.001,-BANK,-3,-POCKET_DEPTH,-POCKET_DEPTH-0.6]) {
      check({x,z});
      const dest={x:x===0?lane*0.04:lane*Math.min(EDGE_X,Math.abs(x)),z:Math.max(-POCKET_DEPTH,Math.min(-shore,z))};
      for (const id of [unit,pair,h?136:244]) check({x,z},dest,true,id);
      check({x:-lane*0.001,z},undefined,true);
    }
    check({x,z:-POCKET_DEPTH-0.601},undefined,true);
  }
  for(const raw of [{x:NaN,z:3},{x:Infinity,z:3},{x:0,z:NaN},{x:0,z:16.01},{x:lane*WIDTH,z:1}]) check(raw);
  const sim=match(faction);
  sim.queue[0]=unit;
  const x=lane*BRIDGE_X, foe=sim.spawn(1,h?201:101,x,2.2);
  const pos=sim.deploymentPoint({x,z:0});
  assert(sim.preview(0,pos).pulled.includes(foe));
  assert(sim.deploy(0,pos.x,pos.z));
  assert.equal(sim.target(foe).unit.id,unit);
}
console.log('PASS',snapCases,'snapped landings,',blocked,'rejections, 4 bridge pulls');
let invitationCases=0;
for (const faction of ['horde','alliance']){
  for (const [mode,stage,fast,won,reason] of [
    ['campaign',1,false,true,'对战结束'],['campaign',1,false,false,'对战结束'],
    ['campaign',1,false,false,'平局'],['campaign',2,false,false,'认输'],
    ['campaign',2,false,true,'对战结束'],['campaign',2,false,false,'对战结束'],
    ['campaign',3,false,true,'对战结束'],['campaign',2,true,false,'对战结束'],
    ['campaign',2,false,false,'平局'],['campaign',1,false,false,'认输'],
    ['campaign',4,false,true,'对战结束'],['campaign',5,false,false,'对战结束'],
    ['campaign',1,true,true,'对战结束'],['arena',1,false,true,'对战结束'],
    ['practice',1,false,true,'对战结束'],['boss_raid',1,false,true,'对战结束'],
  ]) {
    const storage=memoryStore(), clock=()=>'2026-12-13';
    const store=new PlayerStore(clock,storage,true);
    store.switchFaction(faction);
    const s=new CombatSim(store,{mode,stage,rapid:fast,ai:false});
    const report=s.settle(won,reason);
    assert.equal(report.rapidOffer,undefined);
    assert.equal(Object.hasOwn(report,'rapidOffer'),false);
    assert.equal(!!report.bountyInvite, mode==='campaign' && stage===3 && won);
    const next=new CombatSim(new PlayerStore(clock,storage,true),{mode:'campaign',stage:2,ai:false});
    assert.equal(next.settle(true).rapidOffer,undefined);
    invitationCases++;
  }
  assert.equal(match(faction,{stage:2},false).settle(true).rapidOffer,undefined);
  const storage=memoryStore(), clock=()=>'2026-12-13';
  const run=(side,stage,won)=>{
    const store=new PlayerStore(clock,storage,true);
    store.switchFaction(side);
    return new CombatSim(store,{mode:'campaign',stage,ai:false}).settle(won).rapidOffer;
  };
  assert.equal(run(faction,1,false),undefined);
  assert.equal(run(faction,1,true),undefined);
  assert.equal(run(faction,2,true),undefined);
  assert.equal(run(faction==='horde'?'alliance':'horde',2,true),undefined);
  invitationCases+=2; // Collection mode and a cross-faction retry sequence.
}
console.log('PASS',invitationCases,'settlements without pace invitations including retries, cross-faction saves and boss boundaries');
let pulls=0, skipped=0, posts=0, diversions=0, opportunities=0;
for(const u of Object.values(UNITS)) for(const shield of [false,true]) for(const x of [-4.2,4.2]) for(const hz of [30,60,120]){
  const h=u.faction!=='horde';
  const sim=match(h?'horde':'alliance');
  const foe=sim.spawn(1,u.id,x,2.2);
  sim.queue[0]=h?(shield?103:101):(shield?204:201);
  const pos={x,z:3.15};
  const post=u.id===154 || u.id===254;
  assert.equal(foe.post,post);
  const n=sim.units.length, preview=sim.preview(0,pos);
  assert.equal(preview.pulled.includes(foe),!post && !u.buildingOnly && foe.stealth <= 0,'preview '+u.id);
  if (foe.stealth > 0) assert.equal(u.id,133);
  assert.equal(preview.bypass.some(b=>b.actor===foe&&b.reason==='只攻塔'),u.buildingOnly);
  assert.equal(sim.units.length,n);
  assert(sim.deploy(0,x,pos.z));
  const defenders=sim.units.slice(n);
  if(!post)assert.equal(defenders.includes(sim.target(foe)),!u.buildingOnly);
  const strike=sim.strike.bind(sim);
  let struck=false;
  sim.strike=(a,b)=>{if(a===foe && defenders.includes(b))struck=true;return strike(a,b)};
  for(let i=0;i<2*hz && foe.hp>0;i++)sim.tick(1/hz);
  assert.equal(struck,!post && !u.buildingOnly,'contact '+u.id);
  if(post){
    assert.equal(foe.strikes,0);
    assert.deepEqual([foe.x,foe.z],[x,2.2]);
    posts++;
  } else if(struck)pulls++;else skipped++;
  if(u.buildingOnly){
    const test=match(h?'horde':'alliance');
    const attacker=test.spawn(1,u.id,x,2.2);
    test.queue[0]=h?154:254;
    assert(test.preview(0,pos).pulled.includes(attacker));
    assert(test.deploy(0,x,pos.z));
    assert.equal(test.target(attacker),test.units.at(-1));
    diversions++;
  }
}
assert.equal(pulls,1164);assert.equal(skipped,108);assert.equal(posts,24);assert.equal(diversions,108);
for(const x of [-4.2,4.2]){
  const sim=match('alliance',{mode:'practice'});
  sim.queue[0]=201;
  const attacker=sim.spawn(1,101,x,3);
  sim.spawn(0,201,x,4.1);
  const to={x:x+1.3,z:3};
  assert(sim.preview(0,to).pulled.includes(attacker));
  assert(sim.deploy(0,to.x,to.z));assert.equal(sim.target(attacker),sim.units.at(-2));
  const rush=match('alliance',{mode:'practice'});
  rush.elapsed=9;const raider=rush.spawn(1,110,x,-1.7);
  rush.queue[0]=204;
  const landing={x,z:1.95};
  assert(rush.preview(0,landing).pulled.includes(raider));
  assert(rush.useBanner(1,Math.sign(x)));
  assert.equal(rush.preview(0,landing).bypass[0].reason,'冲锋中');
  assert(!rush.target(raider).unit);
  rush.elapsed+=BANNER.duration;
  assert(rush.preview(0,landing).pulled.includes(raider));
}
console.log('PASS',pulls,'contact attacks',posts,'stationary posts',diversions,'siege diversions',skipped,'tower-only orders, both files and rush expiry');
for(const faction of ['horde','alliance']) {
  for(const mode of ['practice','arena','boss_raid','campaign'])for(const stage of [1,2,5,6,21])for(const unlocked of [false,true]){
    const sim=match(faction,{mode,stage,rapid:true},unlocked);
    const fast=mode==='campaign' && stage!==5 && unlocked;
    assert.equal(sim.rapid,fast);const open=fast?6.5:5;
    const recruit=faction==='alliance' && mode==='campaign' && stage===5;
    const enemyOpen=open+Number(Boolean(sim.enemy.command & 64));
    assert.deepEqual(sim.elixir,[sim.openingSiege&&!fast?5.5:open,recruit?3:enemyOpen]);
    if(recruit) {
      assert(sim.average<4.5);
      const base=new BaseSim(sim.store,sim.opts);
      assert.deepEqual(base.elixir,[5,enemyOpen]);
    }
    assert(Math.abs(sim.secondsToAfford(6)-(fast?0:sim.openingSiege?.925:2.4))<1e-9);
    if(sim.openingSiege){
      sim.elapsed=44.5;sim.elixir.fill(5);
      const normal=fast?2:2.4, boosted=fast?1.50:1.85;
      const due=.5+(1-.5/boosted)*normal;
      assert(Math.abs(sim.secondsToAfford(6)-due)<1e-9);
      for(let i=0;i<Math.round(due*60);i++)sim.tick(1/60);
      assert(Math.abs(sim.energy-6)<.012);
      assert(Math.abs(sim.elixir[1]-(5+Math.round(due*60)/60/normal))<.012);
    }
    sim.elapsed=59;sim.elixir.fill(4);
    const waiting=sim.secondsToAfford(6);
    assert(Math.abs(waiting-(fast?2.5:2.9))<1e-9);
    for(let i=0;i<Math.round(waiting*60);i++)sim.tick(1/60);
    assert(Math.abs(sim.energy-6)<.018);
    const bonus=(sim.enemy.command&128)?.02:0;
    const extra=(sim.enemy.command&512)?.02:0;
    const expected=4+(1+bonus+2*(waiting-1)*(1+bonus+extra))/(fast?2:2.4);
    assert(Math.abs(sim.elixir[1]-expected)<.018);
    sim.tick(12);assert.deepEqual(sim.elixir,[10,10]);opportunities++;
  }
  for (const mode of ['campaign','boss_raid','practice']) {
    const sim=match(faction,{mode,sigils:true});
    for(const side of [0,1]){
      if(side&&!sim.boss)continue;
      const beforeArrow=sim.elixir[side];
      assert(sim.fireSkyArrow(side));assert(!sim.fireSkyArrow(side));
      const units=sim.units.filter(a=>a.side===side);
      const leaders=units.filter(a=>!a.summonName);
      assert.equal(new Set(leaders.map(a=>a.unit.id)).size,4);
      assert.equal(leaders.length,4);
      assert(units.every(a=>a.reinforcement && a.unit.rarity===4 && a.unit.faction===sim.factions[side]));
      assert.equal(leaders.filter(a=>a.x<0).length,2);
      if(!side)assert(units.every(a=>a.ledger.key.startsWith('arrow')));
      assert.equal(sim.elixir[side],beforeArrow);
    }
  }
  const {store}=match(faction);
  const reds=store.owned.filter(u=>u.rarity===5);
  const golds=store.owned.filter(u=>u.rarity===4);
  const purples=store.owned.filter(u=>u.rarity===3 && u.elixirCost>=5);
  assert.equal(reds.length,4);assert.equal(golds.length,7);
  const elite=[...reds,...golds.slice(0,8-reds.length)].map(u=>u.id);
  assert(store.applyDeck(elite));
  const only=store.cyclePlan();assert(only.manual&&only.changes.length===0);
  const heavy=[...reds,...golds.slice(0,1),...purples.slice(0,3)].map(u=>u.id);
  assert(store.applyDeck(heavy));
  const plan=store.cyclePlan();assert(plan.changes.length>=2 && plan.changes.length<=3);
  assert.deepEqual(plan.deck.slice(0,5),heavy.slice(0,5));
  assert(store.applyDeck(plan.deck));assert.deepEqual(store.deck,plan.deck);
  assert(store.applyDeck(heavy));assert.deepEqual(store.deck,heavy);
  assert(!store.applyDeck(Array(8).fill(heavy[0])));
  assert(!store.applyDeck([faction==='horde'?201:101,...heavy.slice(1)]));
}
console.log('PASS',opportunities,'income scenarios, both factions, neutral and faction slots, gold arrow guards');


// Settlement owns the grant, including draws and losses. Consumption remains per match.
for (const faction of ['horde', 'alliance']) {
  const storage=memoryStore();
  let day='2026-12-13';
  const read=()=>new PlayerStore(()=>day,storage,true);
  let store=read();
  store.switchFaction(faction);
  assert.equal(store.data.skyArrowCount,1);
  for(let i=0;i<8;i++){
    const mode=['campaign','practice','arena','boss_raid'][i%4];
    const s=new CombatSim(store,{mode,stage:1,ai:false,rapid:!!(i%2)});
    if (mode !== 'campaign') {
      assert.equal(s.skyArrowWait,28);
      assert(!s.fireSkyArrow());
      assert.equal(store.data.skyArrowCount,1);
      s.tick(28);
    }
    assert(s.fireSkyArrow());assert(!s.fireSkyArrow());assert.equal(store.data.skyArrowCount,0);
    const report=s.settle(i%2===0,i===3?'平局':'对战结束');
    assert.equal(report.rewards.skyArrow,1);
    store.credit(report);
    assert.equal(store.data.skyArrowCount,1);
    if(i===0){
      assert((await store.watchRewardedAd('double',{report},async()=>true)).ok);
      assert.equal(store.data.skyArrowCount,1);
    }
    store=read();
    assert(store.data.arrowTaught);
    assert.equal(store.day.arrowsUsed,i+1);
  }
  for(let i=0;i<4;i++)new CombatSim(store,{ai:false}).settle(false);
  assert.equal(read().data.skyArrowCount,5);
  const quit=new CombatSim(store,{ai:false}).settle(false,'认输');
  assert(!quit.rewards.skyArrow);
  store.switchFaction(faction==='horde'?'alliance':'horde');
  assert.equal(read().data.skyArrowCount,5);
  day='2026-12-14';store=read();
  assert.equal(store.data.skyArrowCount,6);
  assert.equal(read().data.skyArrowCount,6);
  assert((await store.watchRewardedAd('arrow',{},async()=>true)).ok);
  assert.equal(read().data.skyArrowCount,7);
  assert(!(await store.watchRewardedAd('arrow',{},async()=>true)).ok);
  const full=new PlayerStore(()=>day,memoryStore(),false);
  full.switchFaction(faction);
  const duel=new CombatSim(full,{ai:false});
  assert(duel.fireSkyArrow());
  assert(!duel.settle(true).rewards.skyArrow);
  assert.equal(full.data.skyArrowCount,0);
  assert((await full.watchRewardedAd('arrow',{},async()=>true)).ok);
  assert(full.consumeArrow());assert(!full.consumeArrow());
}
console.log('PASS arrow replenishment including doubles, losses, draws, surrender, rollover and collection cap');

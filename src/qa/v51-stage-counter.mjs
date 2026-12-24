import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {game} from './v49-fixture.mjs';
import {stageContract,veteran} from './v51-contract.mjs';

const out=join(process.env.AF_QA_OUT||'artifacts/qa','v51');
mkdirSync(out,{recursive:true});
const save=(name,object)=>writeFileSync(join(out,name+'.json'),JSON.stringify(object,null,2));

// Compile one real source mutation per isolated in-memory bundle. Only the
// expected assertion counts as a kill. A build error must fail the suite.
stageContract();
const mutations=[];
for(const [id,file,original,replacement] of [
  ['M1','data/rivals.ts','Math.min(12,2+Math.floor((stage-20)*1.5))','18'],
  ['M2','engine/CombatSim.ts','Math.max(this.bossEarliest, this.chapterRecovery)','this.chapterRecovery'],
  ['M3','data/rivals.ts','core>=7.5 || player.echoCards>=2','core>=7.5 || player.echoCards>=1'],
]){
  const source=readFileSync('src/'+file,'utf8');
  assert.equal(source.split(original).length,2,id+' mutation site changed');
  const result=await build({
    stdin:{resolveDir:process.cwd(),contents:"export {SoloCombatSim as Sim} from './src/engine/CombatSim'"},
    format:'esm',platform:'node',bundle:true,write:false,
    plugins:[{name:id,setup(b){
      b.onLoad({filter:/\.ts$/},args=>args.path.endsWith('/'+file)
        ? {contents:source.replace(original,replacement),loader:'ts'} : undefined);
    }}],
  });
  const {Sim}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
  assert.throws(()=>stageContract(Sim),err=>{
    if(err.code!=='ERR_ASSERTION'||!err.message.startsWith(id))return false;
    const reason=err.message.split('\n')[0];
    mutations.push({id,file,original,replacement,status:'KILLED',reason});
    console.log('KILLED',reason);
    return true;
  },id+' survived');
}
save('mutations',mutations);

// Follow actual paid orders after the boss, excluding arrow reinforcements.
const waves=[];
for(const f of ['alliance','horde'])for(const hz of [30,60,120]){
  let minGap=Infinity,orders=0,earliest=Infinity;
  for(let seed=0;seed<12;seed++){
    const sim=new game.Sim(veteran(f,20,game.counterSlot(7)),{stage:20,seed});
    let last;
    sim.onMetric=(event,id,side)=>{
      if(side!==1 || event!=='deploy' || sim.bossSpawnAt===undefined || id===sim.bossId)return;
      if(last!==undefined)minGap=Math.min(minGap,sim.elapsed-last);
      last=sim.elapsed;
      orders++;
    };
    while(!sim.result && sim.elapsed<95)sim.tick(1/hz);
    earliest=Math.min(earliest,sim.bossSpawnAt);
  }
  assert(earliest>=18 && Number.isFinite(minGap) && minGap>=3.5-1e-7);
  waves.push({f,hz,orders,minGap,earliest});
  console.log('PASS waves',JSON.stringify(waves.at(-1)));
}
save('waves',waves);

function fight(f,stage,seed,slot){
  const s=veteran(f,stage,slot);
  const sim=new game.Sim(s,{stage,seed});
  assert.equal(s.deck.reduce((n,id)=>n+s.level(id),0),68);
  assert.equal(sim.enemy.mask&2048,0);
  assert(game.formation(sim.deck).get(game.choices(s)[slot].ids[0])?.full);
  let flare=null;
  sim.onMetric=(kind,id,side)=>{if(kind==='item' && side===1)flare=sim.elapsed};
  // V49 cadence. React to visible incursions, otherwise save for rarity.
  let next=1+seed%3;
  const lane=seed%2?4.2:-4.2;
  while(!sim.result && sim.elapsed<181){
    if(sim.elapsed>=next){
      const foe=sim.units.filter(a=>a.side && a.z>0 && a.stealth<=0).sort((a,b)=>b.z-a.z)[0];
      const hand=sim.queue.slice(0,4).map((id,i)=>{
        const u=game.UNITS[id];
        return {u,i,score:u.rarity+(foe?.isFlying&&u.canTargetAir?5:0)+(foe&&u.buildingOnly?-3:0)};
      }).sort((a,b)=>b.score-a.score);
      const pick=foe?hand.find(p=>p.u.elixirCost<=sim.energy):hand[0];
      if(pick && pick.u.elixirCost<=sim.energy){
        const back=pick.u.attackRange>=3;
        const z=foe?Math.min(10,foe.z+(back?3:1)):back?5:2.5;
        sim.deploy(pick.i,foe?.x??lane,Math.max(1.9,z));
      }
      if(!sim.usedSkyArrowThisMatch && !sim.skyArrowWait &&
        (sim.elapsed>60||sim.towers.some(t=>!t.side&&t.hp<t.maxHp*.68)))sim.fireSkyArrow();
      next+=1.2+(seed%5)*.2;
    }
    sim.tick(1/30);
  }
  assert(sim.result);
  if(sim.boss)assert(sim.bossSpawnAt>=18);
  if(flare!==null)assert(flare>=sim.bossSpawnAt+12);
  return {f,stage,seed,slot,bond:game.choices(s)[slot].name,deck:sim.deck,enemy:sim.enemy.deck,
    win:sim.result.victory,seconds:sim.elapsed,crowns:sim.result.crowns,boss:sim.bossSpawnAt??null,flare};
}

function score(pairs){
  const count=fn=>pairs.filter(([a,b])=>fn(a,b)).length;
  const plus=count((a,b)=>a.win&&!b.win),minus=count((a,b)=>!a.win&&b.win);
  const n=pairs.length, wins=count(a=>a.win);
  return {n,wins,blind:count((a,b)=>b.win),rate:wins/n,plus,minus,
    chi2:Math.max(0,Math.abs(plus-minus)-1)**2/Math.max(1,plus+minus),
    early:count((a,b)=>a.boss!==null && (a.boss<18 || b.boss<18))};
}
const rows=[],matches=[];
for(const stage of [19,20]){
  const pairs=[],slot=game.counterSlot(stage-13);
  const blind=[0,1,2,3,4].filter(i=>i!==slot);
  for(const f of ['horde','alliance']){
    const group=[];
    // Hold out the calibration seeds. Each alternative sees 128 paired seeds.
    for(let seed=512;seed<1024;seed++){
      const pair=[fight(f,stage,seed,slot),fight(f,stage,seed,blind[seed%4])];
      group.push(pair);pairs.push(pair);matches.push(pair);
    }
    rows.push({stage,f,bond:group[0][0].bond,...score(group)});
    console.log(JSON.stringify(rows.at(-1)));
  }
  const same=pairs.filter(([a,b])=>a.enemy.join()===b.enemy.join());
  rows.push({stage,f:'all',...score(pairs),sameEnemy:score(same)});
  console.log(JSON.stringify(rows.at(-1)));
}
save('battles',{rows,matches});
const boss=rows.at(-1);
assert(rows.filter(r=>r.stage===19).every(r=>r.plus>r.minus));
assert(rows.every(r=>r.early===0));
for(const row of rows.filter(r=>r.stage===20)){
  assert(row.rate>=.30 && row.rate<=.85 && row.plus>row.minus && row.chi2>3.841,'stage 20 paired lift '+row.f);
}
assert(boss.sameEnemy.plus>boss.sameEnemy.minus && boss.sameEnemy.chi2>3.841);
console.log('PASS',matches.length*2,'matches, 30 Hz, paired McNemar p < .05');

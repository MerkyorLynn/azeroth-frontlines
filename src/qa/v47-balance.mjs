import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {game,player} from './v37-fixture.mjs';
const { CombatSim,UNITS,formation }=game;
const hz = 30;
function simulate(faction,slot,rapid,stage,seed,level,rescue) {
  const first=stage===1;const s = player(faction,!first);
  s.beginGuide(faction);
  assert(s.selectStarterBond(slot));
  s.acceptCommander();
  s.autoDeck();
  s.pauseGuide();
  assert.equal(formation(s.deck).size,3);
  s.army.stage=stage;
  s.data.skyArrowCount=8;
  s.army.command=0;
  if(!first) for(const [i,id] of s.deck.entries()){
    Object.assign(s.army.cards[id], {level:Math.floor(level)+Number(stage>0&&i<4),mask:0});
  }
  s.save();
  const sim=new CombatSim(s,{stage:stage||1,mode:stage?'campaign':'arena',rapid,seed});
  let breach=null;const log=[];
  const deploy=sim.deploy;
  sim.deploy=function(i,x,z,side=0){
    const card=sim.queues[side][i];const ok=deploy.call(this,i,x,z,side);
    if(ok&&side===1&&log.length<5)log.push([card,+this.elapsed.toFixed(2)]);
    return ok;
  };
  assert.equal(sim.rapid, rapid && stage!==10);
  let firstTower=null,arrow=null;
  let v = Math.imul(seed+1,2654435761) >>> 0;
  const rand = () => (v = (Math.imul(v,1664525)+1013904223) >>> 0) / 4294967296;
  const lane = rand() < .5 ? -4.2 : 4.2;
  const focus=rand();
  let next=1+rand()*4, moves=0;
  // V37 ordinary player, no foresight. The only automated item is the rescue we are testing.
  while (!sim.result && sim.elapsed < 181) {
    if(first && rescue && moves>=2 && arrow===null && sim.elapsed>=13 + seed%7 && !sim.skyArrowWait) {
      if(sim.fireSkyArrow()) arrow=sim.elapsed;
    }
    if(!first && rescue && arrow===null && sim.elapsed>=14 && !sim.skyArrowWait &&
        (sim.overtime || sim.crowns[1]>0 || sim.towers.some(t=>!t.side && t.hp>0 && t.hp<t.maxHp*.68))){
      const energy=sim.energy;
      assert(sim.fireSkyArrow());
      assert.equal(sim.energy,energy);
      arrow=sim.elapsed;
    }
    if(first && moves<3 && sim.elapsed>=next) {
      const slot=[0,1,3][moves];
      if(sim.deploy(slot,lane,[2.8,4.8,4.3][moves])) {sim.finishPlacementLesson();moves++}
      next+=1.3+rand()*2.3;
    } else if (sim.elapsed >= next) {
      const foe = sim.units.filter(a => a.side && a.z>0 && a.stealth<=0).sort((a,b)=>b.z-a.z)[0];
      const leader = sim.units.find(a => !a.side && !a.summonName && a.unit.id === (faction==='alliance'?244:136));
      const guard = leader && foe && Math.hypot(leader.x-foe.x,leader.z-foe.z)<4.6;
      const x = guard ? leader.x : foe && foe.z>3 ? foe.x : rand()<.35*focus ? -lane : lane;
      const hand = sim.queue.slice(0,4).map((id,i)=>{
        const u=UNITS[id];
        const score=rand()*1.6 + (u.rarity===5 ? 1.45 : 0) + (guard && u.archetype==='melee'?4:0)
          + (foe?.isFlying && u.canTargetAir ? 3 : 0) - (foe && u.buildingOnly ? 1 : 0);
        return {i,u,score};
      }).sort((a,b)=>b.score-a.score);
      const first = hand[0];
      const chosen =
        moves && first.u.rarity===5 && !guard && (!foe || foe.z<2.5) && rand()<.84 ? first : hand.find(p=>p.u.elixirCost<=sim.energy);
      if (chosen && chosen.u.elixirCost <= sim.energy) {
        const ranged = chosen.u.attackRange >= 3;
        const z = guard ? leader.z-.8 :
          foe ? Math.min(10,foe.z+(ranged?3:1)) : 2+rand()*2.5+(ranged?1:0);
        if(sim.deploy(chosen.i,x+.9*(rand()-.5),Math.max(1.88,z))){
          moves++;
        }
      }
      next += stage===1 ? .65+rand()*1.55 : 1.6+rand()*2.8;
    }
    sim.tick(1/hz);
    if(!breach && sim.crowns[0])breach=sim.elapsed;
    if(firstTower===null && (sim.towers[0].hp<=0 || sim.towers[1].hp<=0))firstTower=sim.elapsed;
  }
  assert(sim.result);
  if(first) assert(moves>=3 && breach!==null, 'tutorial did not finish');
  assert.equal(sim.result.usedSkyArrow,arrow!==null);
  return {breach,log,enemy:sim.enemy.deck,boss:sim.bossSpawnAt,win:sim.result.victory, duration:sim.elapsed, firstTower, arrow, rapid:sim.rapid};
}


const dir=join(process.env.AF_QA_OUT||'qa-output','v47');
mkdirSync(dir,{recursive:true});
const med=a=>{a.sort((a,b)=>a-b);return +((a[(a.length-1)>>1]+a[a.length>>1])/2).toFixed(2)};
const out=[];
for(const stage of [1,0,10])
for(const rapid of (stage===1 ? [false,true]:[false]))
for(const faction of ['alliance','horde']){
 const n=stage===1?64:48;
 let rows=[];
 for(let slot=0;slot<4;slot++){
 const games=Array.from({length:n},(_,seed)=>simulate(faction,slot,rapid,stage,seed,stage===10?4.5:1,stage===1?seed%3!==0:seed%4===0));
 const row={faction,stage,rapid,slot,breach:med(games.map(g=>g.breach??180)),finish:med(games.map(g=>g.duration)),win:games.filter(g=>g.win).length,early:games.filter(g=>g.firstTower&&g.firstTower<24).length,n};
 rows.push(row);out.push({...row,games});
 }
 console.log(faction,stage,rapid,rows.map(x=>x.breach+'/'+x.finish+'/'+x.win+'w'+x.early+'e').join(' '));
}
writeFileSync(join(dir,'balance.json'), JSON.stringify(out));
for(const row of out.filter(r=>r.stage===1)){
  assert(row.breach>=22 && row.breach<=32,JSON.stringify([row.faction,row.slot,row.breach]));
  assert(row.finish>=50 && row.finish<=65);
  assert(row.win/row.n>=.92);
}
for(const stage of [0,10]){
  const rates=['alliance','horde'].map(f=>out.filter(r=>r.stage===stage && r.faction===f)
    .reduce((a,b)=>a+b.win,0)/192);
  assert(rates.every(v=>v>=(stage===10?.70:.90)),JSON.stringify(rates));
  assert(Math.abs(rates[0]-rates[1])<=.10);
  if(stage===10)assert(rates.every(v=>v<=.90));
  console.log('PASS',stage?'boss':'arena',rates);
}
console.log('PASS V47 balance',out.reduce((n,x)=>n+x.n,0));

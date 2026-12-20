import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {game,player,sunday,giftContract,sundayContract,leapContract} from './v49-fixture.mjs';
const {Sim,UNITS,ROSTER,formation,healthy,cardMask,commandMask,counterSlot,DOCTRINES,bondPlan}=game;
const out=join(process.env.AF_QA_OUT||'artifacts/qa','v49');
mkdirSync(out,{recursive:true});

// Match one gold core slot by price and rarity. Keep the other seven cards,
// including all mythics. Rotate substitutes to avoid a single weak control.
function loose(f,deck,seed){
  const team=formation(deck),baseline=game.threats({deck});
  function comparable(deck){
    const {caster,armor}=game.threats({deck});
    return caster===baseline.caster && armor===baseline.armor && healthy(deck) && !formation(deck).size;
  }
  for(const slot of [seed%2,1-seed%2]){
    const old=UNITS[deck[slot]];
    const pool=ROSTER[f].filter(u=>u.rarity===old.rarity && u.elixirCost===old.elixirCost)
      .map(u=>deck.with(slot,u.id)).filter(comparable);
    if(pool.length)return pool[Math.floor(seed/2)%pool.length];
  }
  throw Error('no cost-matched control for '+team.get(deck[0]).bond.name);
}
function simulate(f,stage,seed,full){
  const s=player(f);
  s.army.stage=stage;
  const plan=bondPlan(s,counterSlot((stage-13)%8));
  assert(healthy(plan)&&formation(plan).get(plan[0])?.full);
  s.army.deck=full?plan:loose(f,plan,seed);
  assert.equal(formation(s.deck).size,full?3:0);
  s.deck.forEach((id,i)=>Object.assign(s.army.cards[id],{level:9+((i+seed)%2),mask:cardMask(7)}));
  assert.equal(s.deck.reduce((n,id)=>n+s.level(id),0),76);
  s.army.command=commandMask(12);
  s.data.arrowTaught=true;
  s.save();
  const sim=new Sim(s,{stage,seed});
  assert.equal(sim.enemy.rival.name,DOCTRINES[stage-13].name);
  assert.equal(sim.enemy.command,0x3ffff);
  assert(sim.enemy.level>=6 && healthy(sim.enemy.deck));
  assert.equal(sim.enemy.deck.filter(id=>UNITS[id].rarity===5).length,2);
  if(stage%5===0)assert.match(sim.enemy.rival.warning,/统领警报/);
  // Fixed cadence. Save for a high-rarity push, respond to visible intruders
  // and use one free rescue on the first endangered lane.
  let next=1+seed%3;
  const lane=seed%2?4.2:-4.2;
  while(!sim.result && sim.elapsed<181){
    if(sim.elapsed>=next){
      const foe=sim.units.filter(a=>a.side && a.z>0 && a.stealth<=0).sort((a,b)=>b.z-a.z)[0];
      const hand=sim.queue.slice(0,4).map((id,i)=>{
        const u=UNITS[id];
        const score=u.rarity+(foe?.isFlying&&u.canTargetAir?5:0)+(foe&&u.buildingOnly?-3:0);
        return {u,i,score};
      }).sort((a,b)=>b.score-a.score);
      const pick=foe?hand.find(p=>p.u.elixirCost<=sim.energy):hand[0];
      if(pick && pick.u.elixirCost<=sim.energy){
        const back=pick.u.attackRange>=3;
        const z=foe?Math.min(10,foe.z+(back?3:1)):back?5:2.5;
        sim.deploy(pick.i,foe?.x??lane,Math.max(1.9,z));
      }
      if(!sim.usedSkyArrowThisMatch&&!sim.skyArrowWait&&(sim.elapsed>60||sim.towers.some(t=>!t.side&&t.hp<t.maxHp*.68)))sim.fireSkyArrow();
      next+=1.2+(seed%5)*.2;
    }
    sim.tick(1/30);
  }
  assert(sim.result);
  return {stage,f,seed,full,deck:s.deck,enemy:sim.enemy.deck,win:sim.result.victory,seconds:sim.result.durationSec,crowns:sim.result.crowns};
}
const rows=[],matches=[];
let plus=0,minus=0;
for(let stage=13;stage<=20;stage++){
  const games=[];
  for(const f of ['horde','alliance'])for(let seed=0;seed<48;seed++){
    const a=simulate(f,stage,seed,true), b=simulate(f,stage,seed,false);
    assert.deepEqual(a.enemy,b.enemy,'paired opponent drift');
    assert.deepEqual(a.deck.map(id=>UNITS[id].elixirCost),b.deck.map(id=>UNITS[id].elixirCost));
    assert.equal(a.deck.filter((id,i)=>id!==b.deck[i]).length,1);
    games.push(a);matches.push(a,b);
    plus+=Number(a.win&&!b.win);minus+=Number(!a.win&&b.win);
  }
  const times=games.map(g=>g.seconds).sort((a,b)=>a-b);
  const wins=games.filter(g=>g.win).length;
  const control=matches.filter(g=>g.stage===stage&&!g.full&&g.win).length;
  const row={stage,army:DOCTRINES[stage-13].name,n:games.length,wins,control,median:(times[47]+times[48])/2,
    under120:times.filter(t=>t<120).length,overtime:times.filter(t=>t>120).length};
  rows.push(row);
  console.log(JSON.stringify(row));
}
writeFileSync(join(out,'battles.json'),JSON.stringify({rows,plus,minus,matches}));
console.log('discordant pairs',plus,minus,'matched enemy, rarity and cost',matches.length/2);
assert(plus>minus && (plus-minus-1)**2>3.841*(plus+minus),'paired win lift (McNemar p<.05)');
assert(rows.every(r=>r.under120>0 && r.wins>0 && r.wins<r.n));

for(const f of ['horde','alliance']){
  const s=player(f);
  s.army.rating=200;
  const previous=game.tacticalPreview(s).arena.id;
  s.army.rating-=12;
  s.rerollTacticalFoe(previous);
  assert.notEqual(game.tacticalPreview(s).arena.id,previous);
  s.army.rating=510;
  s.save();
  for(let i=0;i<24;i++){
    for(const practice of [false,true]){
      const p=game.tacticalPreview(s,practice);
      const sim=new Sim(s,{mode:practice?'practice':'arena',arenaId:p.arena.id,seed:17});
      assert.equal(sim.enemy.rival.name,p.rival.name);
      const before=structuredClone(s.data);
      s.rerollTacticalFoe();
      const q=game.tacticalPreview(s,practice);
      assert.notEqual(p.arena.id,q.arena.id);
      assert.notEqual(p.rival.id,q.rival.id);
      assert.deepEqual(s.data,{...before,matchVariant:before.matchVariant+1,tacticalOffset:(before.tacticalOffset+1)%24});
    }
  }
  for(const [id,stars] of [[0,1],[14,1],[15,2],[44,2],[45,3],[89,3],[90,4],[149,4],[150,5]]){
    Object.assign(s.army.cards[145],{level:15,shards:id});
    assert.equal(game.mastery(s.army,145).stars,stars);
    assert.equal(game.honor(s).collected,1);
  }
  const c=player(f,sunday,false), raw=structuredClone(c.data);
  assert(!c.equipDuty(151,sunday));assert.deepEqual(c.data,raw);
  for(const id of game.dutyDeck(145,f))c.army.cards[id].owned=true;
  c.save();assert(c.equipDuty(145,sunday));assert(healthy(c.deck));
}
const champs=game.CHAMPION_GHOSTS;
assert.equal(champs.length,6);
assert.equal(champs.filter(c=>c.faction==='horde').length,3);
assert(game.mythics.every(k=>champs.some(c=>c.deck.includes(k))));
const challenger=player();
for(const [i,c] of champs.entries()){
  assert(healthy(c.deck));
  if(i>=2)assert([...formation(c.deck).values()].some(x=>x.full));
  const duel=game.championDuel(challenger,i), {sim}=duel;
  assert.deepEqual(sim.enemy.deck,c.deck);
  for(const a of sim.opts.pvp.players){
    assert(a.levels.every(n=>n===9)&&a.masks.every(n=>n===4095)&&a.command===0x3ffff);
  }
  let deployed=0;
  sim.onMetric=(event,id,side)=>{if(event==='deploy'&&side===1)deployed++};
  for(let n=0;n<1800&&!sim.result;n++)duel.step();
  assert(deployed>0);
  assert.equal(challenger.clearedCount,i);
  challenger.clearChampion(i);challenger.clearChampion(i);challenger.refresh();
  assert.equal(challenger.clearedCount,i+1);
}
console.log('PASS 6 fair champions, tactical rotation, mastery thresholds and collection');

const mutations=[
  ['M1',giftContract,s=>{s.recommendedGiftRed=()=>s.reds[0].id}],
  ['M2',sundayContract,s=>{
    const credit=s.credit.bind(s);
    s.credit=r=>{
      const repeat=s.data.bounties[sunday]===1;
      credit(r);
      if(repeat){
        r.bounty.sundayBonus={redId:136,red:30,talents:6};
        s.data.talentPoints+=6;
        s.army.cards[136].shards+=30;
        s.save();
      }
    };
  }],
  ['M3',leapContract,s=>{s.leapSecondaryFaction=()=>{s.army.stage=5}}],
];
for(const [key,contract,mutate] of mutations){
  contract(player());
  const s=player();
  mutate(s);
  assert.throws(()=>contract(s),e=>{
    if(e.code!=='ERR_ASSERTION'||!e.message.startsWith(key))return false;
    console.log('KILLED',e.message.split('\n')[0]);
    return true;
  },key+' survived');
}

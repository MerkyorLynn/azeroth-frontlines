// Compare the ordered per-tick digest with the V41 build, not two copies of the new code.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { game, player } from './v37-fixture.mjs';
const { CombatSim, Lockstep, army, FIRST_BATTLE_DECK, ARENAS, UNITS, formation } = game;
function duel(map, i) {
  const fair = i%2 === 0;
  const players = ['alliance','horde'].map(faction => army({
    name:faction, faction, deck:FIRST_BATTLE_DECK[faction], command:3,
    levels:Array(8).fill(6), masks:Array(8).fill(1)
  },fair));
  const duel = new Lockstep({arenaId:map.id,players,seed:23+i,rule:fair?'fair':'free',sigils:i%3===1,banners:i%3===2});
  assert.equal(duel.sim.opts.ai,false);
  const sha = createHash('sha256');
  for(let tick=0;tick<3600&&!duel.sim.result;tick++){
    if (tick%60===0) for (const side of [0,1]) {
      const slot=(Math.floor(tick/60)+side)%4, id=duel.sim.queues[side][slot];
      duel.apply({tick,side,slot,id,kind:'deploy',x:(tick%180 ? -4 : 4),z:side?-3:3});
      if(tick===1800)duel.apply({tick,side,kind:'arrow'});
      if(tick%600===0 && duel.match.banners)duel.apply({tick,side,kind:'banner',lane:1});
    }
    assert(duel.advance(tick+1));
    sha.update(duel.hash()+'\n');
  }
  assert(duel.log.length>=8);
  assert.equal(Lockstep.restore(duel.record()).hash(),duel.hash());
  return {map:map.id,ticks:duel.tick,orders:duel.log.length,sha:sha.digest('hex')};
}
const pvp = ARENAS.map(duel);
assert.deepEqual(pvp.map(x=>x.sha), [
  '574dec3e6333fb62de359284152ead3359705dd87ae3208fb992bcdd9d94fba8',
  'dc0d7c789d022fb40e645844c5578d0b0a14baa6fbc420d56b3d9e53e3af1037',
  '5b2a8e86d14e4aeed440acbcd6f2c98ea85821b8ce10767135bd9173e16b6abb',
  'dc0d7c789d022fb40e645844c5578d0b0a14baa6fbc420d56b3d9e53e3af1037',
  '574dec3e6333fb62de359284152ead3359705dd87ae3208fb992bcdd9d94fba8',
  '4ab8218f3275e4d5026da138c1031297891c034f6dc06a5bdde9facda1d346ac'
]);

const hz = 30;
function simulate(faction,slot,rapid,stage,seed,level,rescue,field=false) {
  const s = player(faction);
  s.beginGuide(faction);
  assert(s.selectStarterBond(slot));
  s.acceptCommander();
  s.autoDeck();
  s.pauseGuide();
  if (field) s.army.deck=[245,240,226,244,246,201,203,206];
  assert.equal(formation(s.deck).size,3);
  s.army.stage=stage;
  s.data.skyArrowCount=8;
  const trained=level>4.5;
  s.army.command=trained ? (1<<0)|(1<<1)|(1<<6)|(1<<12) : 0;
  for(const [i,id] of s.deck.entries()){
    Object.assign(s.army.cards[id], {level:Math.floor(level)+Number(i<4),mask:Number((field?id===240:i===4) && trained)});
  }
  s.save();
  const sim = new CombatSim(s,{stage,mode:'campaign',rapid,seed});
  assert.equal(sim.rapid, rapid && stage!==10);
  let rushes=0,flanks=0,firstRush=null,firstTower=null,arrow=null;
  let due = 0;
  const play=sim.play;
  sim.play=function(threats,slot,x,z,kind){
    const own=this.elixir[1], cooldown=this.nextFlank;
    const ok=play.call(this,threats,slot,x,z,kind);
    if(ok && stage===9 && kind==='rush' && z===-2.15) {
      assert(this.elapsed >= (rapid?18:12) && this.elapsed>=cooldown && own>=(rapid?5:3.5));
      assert(this.elapsed>=due && own>this.elixir[1]);
      due=this.elapsed+(rapid?12:9);
      rushes++; firstRush??=this.elapsed;
    }
    if(ok && kind==='flank')flanks++;
    return ok;
  };
  let v = Math.imul(seed+1,2654435761) >>> 0;
  const rand = () => (v = (Math.imul(v,1664525)+1013904223) >>> 0) / 4294967296;
  const lane = rand() < .5 ? -4.2 : 4.2;
  const focus=rand();
  let next=1+rand()*4, moves=0;
  // V37 ordinary player, no foresight. The only automated item is the rescue we are testing.
  while (!sim.result && sim.elapsed < 181) {
    if(rescue && arrow===null && sim.elapsed>=14 && !sim.skyArrowWait &&
        (sim.overtime || sim.crowns[1]>0 || sim.towers.some(t=>!t.side && t.hp>0 && t.hp<t.maxHp*.68))){
      const energy=sim.energy;
      assert(sim.fireSkyArrow());
      assert.equal(sim.energy,energy);
      arrow=sim.elapsed;
    }
    if (sim.elapsed >= next) {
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
      next += .65 + rand()*1.55;
    }
    sim.tick(1/hz);
    if(due) assert(sim.nextFlank>=due);
    if(firstTower===null && (sim.towers[0].hp<=0 || sim.towers[1].hp<=0))firstTower=sim.elapsed;
  }
  assert(sim.result);
  assert.equal(sim.result.usedSkyArrow,arrow!==null);
  return {win:sim.result.victory, duration:sim.elapsed, firstTower, firstRush, rushes, flanks, arrow, rapid:sim.rapid};
}

// Do not pool the edited field deck with the eight authored starters.
// Each pair uses the same seeds, deployments and income rules.
const cells=[], progression=[];
function evaluate(faction,slot,rapid,stage,level=6.5,rescue=false,field=false) {
  const n=field?200:100;
  const runs=Array.from({length:n},(_,seed)=>simulate(faction,slot,rapid,stage,seed,level,rescue,field));
  const count=f=>runs.filter(f).length;
  const early=r=>r.firstTower!==null&&r.firstTower<24-1e-7;
  const result={faction,slot,rapid,actualRapid:runs[0].rapid,stage,level,rescue,n,
    wins:count(r=>r.win),fired:count(r=>r.arrow!==null),
    early:count(early),earlyRush:count(r=>early(r)&&r.firstRush!==null&&r.firstRush<=r.firstTower),
    rushes:runs.reduce((n,r)=>n+r.rushes,0),
    seconds:Math.round(runs.reduce((n,r)=>n+r.duration,0)*10/n)/10};
  console.log(JSON.stringify(result));
  return result;
}
for(const rapid of [false,true]){
  for(const faction of ['alliance','horde']) for(let slot=0;slot<4;slot++)
    for(const stage of [8,9,10,11,12])cells.push(evaluate(faction,slot,rapid,stage));
  for(const [level,rescue] of [[4.5,false],[6.5,false],[6.5,true]])
    progression.push(evaluate('alliance',0,rapid,9,level,rescue,true));
}
const output=join(process.env.AF_QA_OUT||'artifacts/qa','v42');
mkdirSync(output,{recursive:true});
const save=passed=>writeFileSync(join(output,'balance.json'),JSON.stringify({passed,hz,pvp,cells,progression},null,2));
save(false);
for (const rapid of [false,true]) {
  const at=stage=>cells.filter(c=>c.stage===stage&&c.rapid===rapid);
  const rate=stage=>100*at(stage).reduce((sum,c)=>sum+c.wins,0)/at(stage).reduce((sum,c)=>sum+c.n,0);
  const [base,grown,aided]=progression.filter(c=>c.rapid===rapid);
  assert.equal(at(9).length,8);
  assert(at(9).some(c=>c.rushes>0),'retain a real flank threat');
  for(const c of [...at(9),base,grown,aided])assert.equal(c.earlyRush,0,JSON.stringify(c));
  for(const c of at(9))assert.equal(c.early,0,JSON.stringify(c));
  for (const faction of ['alliance','horde']) {
    const [previous,current,boss]=[8,9,10].map(stage=>at(stage)
      .filter(c=>c.faction===faction).reduce((n,c)=>n+c.wins,0));
    assert(current>=Math.min(previous,boss) && current<=Math.max(previous,boss),faction+' stage 9 curve');
  }
  const [a,b,c]=[8,9,10].map(rate);
  console.log({rapid,stage8:a,stage9:b,stage10:c});
  // The boss retains standard pace. The outpost may not be harder than both neighbors.
  assert(b>=Math.min(a,c) && b<=Math.max(a,c),'stage 9 outside the adjacent clear-rate envelope');
  assert(grown.wins>base.wins && aided.fired>0 && aided.wins>=grown.wins);
  if (rapid) {
    assert((grown.wins-base.wins)*100>=15*base.n,'rapid upgrade gain');
    assert(grown.wins>=.65*grown.n && aided.wins>=.85*aided.n,'rapid rescue');
  }
}
save(true);
console.log('PASS 80 campaign cells at 30Hz, field progression, six V41 lockstep digests');

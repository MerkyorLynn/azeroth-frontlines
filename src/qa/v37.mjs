import assert from 'node:assert/strict';
import { game, player } from './v37-fixture.mjs';

const { CombatSim, strongholdStats, alliedStronghold, FULL_COMMAND, FULL_CARD, UNITS } = game;
const near = (a,b) => assert(Math.abs(a-b)<1e-8, a+' != '+b);
const sim = (stage, mode='campaign', s=player()) => new CombatSim(s,{stage,mode,ai:false,seed:37});
const base = strongholdStats(1,0,0);
assert.deepEqual(base.guard, {hp:2100,atk:74,interval:.96});
assert.deepEqual(base.king, {hp:3600,atk:104,interval:1.1});
const full = strongholdStats(15,12,FULL_COMMAND);
near(full.hpMult,2.681728);
near(full.atkMult,1.8125);
assert.deepEqual(full.guard,{hp:6307,atk:134,interval:.96/1.1});
assert.deepEqual(full.king,{hp:11102,atk:207,interval:1.1});
assert.deepEqual(strongholdStats(30,20,-1),full);
assert.deepEqual(strongholdStats(0,-1,0),base);
const bastion=strongholdStats(1,0,0,{bastion:true,fortifiedGuards:true});
assert.equal(bastion.guard.hp,2310);
assert.equal(bastion.king.hp,4248);
for (const [stage,mode,kingBonus,guardBonus] of [
  [5,'campaign',true,false], [9,'campaign',false,false], [10,'campaign',true,true],
  [11,'campaign',true,true], [13,'campaign',true,true], [8,'boss_raid',true,false],
  [15,'boss_raid',true,true], [12,'practice',false,false], [12,'arena',false,false], [12,'bounty',false,false],
]) {
  const g=sim(stage,mode), e=g.enemy;
  const stats=strongholdStats(e.level,e.mask.toString(2).split('1').length-1,e.command,
    {bastion:kingBonus,fortifiedGuards:guardBonus});
  for (const t of g.towers.slice(3)) {
    const expected=t===g.keeps[1]?stats.king:stats.guard;
    assert.deepEqual([t.hp,t.atk,t.interval],[expected.hp,expected.atk,expected.interval]);
  }
}
for (const faction of ['alliance','horde']) {
  const s=player(faction);
  const id=s.deck[0];
  Object.assign(s.army.cards[id],{level:5,legacyFloor:5.25,mask:FULL_CARD});
  s.army.command=0x3f;
  const g=sim(10,'campaign',s);
  const a=alliedStronghold(s);
  near(a.level,1+4.25/8);
  near(a.playerCoreNodes,3.75);
  assert.equal(g.towers[0].hp,a.guard.hp);
  assert.equal(g.keeps[0].atk,a.king.atk);
  for (const t of g.towers) assert.equal(t.hp,t.maxHp);
  for (const stage of [1,2]) {
    const g=sim(stage,'campaign',player(faction));
    assert.equal(g.towers[3].hp,stage===1?(faction==='horde'?900:600):1470);
    assert.equal(g.skyArrowWait,0);
    assert(g.fireSkyArrow());
  }
}
for (const mode of ['campaign','bounty','arena','practice','boss_raid']) {
  const s=player('alliance',false);
  const lesson=sim(3,mode,s);
  s.rememberArrowLesson();
  assert(lesson.fireSkyArrow());
  const g=sim(3,mode);
  assert.equal(g.skyArrowWait,28);
  g.elapsed=27.99;
  assert.equal(g.skyArrowWait,1);
  assert(!g.fireSkyArrow());
  assert.equal(g.store.data.skyArrowCount,1);
  assert.equal(g.store.day.arrowsUsed,0);
  g.elapsed=28;
  assert.equal(g.skyArrowWait,0);
  assert(!g.skyArrowEmergency && g.fireSkyArrow() && !g.fireSkyArrow());
  const a=g.units.find(a=>a.arrowGuard);
  const t=g.towers[3], hp=t.hp;
  g.damage(a,t,100);
  const paid=g.spawn(0,a.unit.id,a.x,a.z);
  const next=t.hp;
  g.damage(paid,t,100);
  near((hp-next)*4,next-t.hp);
}
for (const index of [0,1,2]) {
  const g=sim(8), t=g.towers[index];
  t.hp=t.maxHp*.72;
  assert.equal(g.skyArrowWait,28);
  t.hp=index===1?0:t.hp-.01;
  assert(g.skyArrowEmergency && g.fireSkyArrow());
}
{
  const g=sim(10);
  for (const z of [3,3,2.2]) g.spawn(1,101,4,z);
  assert(!g.skyArrowEmergency);
  g.units[2].z+=.01;
  assert.equal(g.skyArrowWait,0);
  g.tick(1/30);
  g.units.length=0;
  assert(g.skyArrowEmergency && g.fireSkyArrow());
}
for (const side of [0,1]) {
  const s=player();
  s.army.command=FULL_COMMAND;
  for (const k of s.deck) s.army.cards[k].mask=FULL_CARD;
  const g=sim(15,'campaign',s);
  const guard=g.towers[side*3], keep=g.keeps[side], src=g.keeps[1-side];
  guard.hp=guard.maxHp*.65;
  assert(!keep.active);
  g.damage(src,guard,.01);
  assert(keep.active);
  const spawn=(x,z)=>g.spawn(1-side,side?204:103,x,z);
  const target=spawn(guard.x,guard.z), other=spawn(guard.x+1,guard.z);
  const pool = a => a.hp + a.shield;
  const before = pool(other);
  g.towerFire(guard,.01);
  near(target.slow,.16);
  near(target.slowTime,1.3);
  near(before-pool(other),guard.atk*.22);
  spawn(0,keep.z);
  const edge=spawn(1.94,keep.z);
  const reserve = pool(edge);
  g.towerFire(keep,.01);
  near(reserve-pool(edge),keep.atk*.5);
}
for (const stage of [10,11,12,15]) {
  const g=sim(stage);
  if (g.boss) {
    g.elapsed=18;
    g.elixir[1]=10;
    g.think();
    assert.equal(g.bossSpawnAt,18);
  }
  const t=g.towers[3];
  t.hp=t.maxHp*.55;
  g.elapsed=23.99;
  g.towers[1].hp=1;
  assert(g.fireSkyArrow());
  g.think();
  assert(!g.usedArrow[1]);
  g.elapsed=25;
  g.think();
  assert(!g.usedArrow[1]);
  t.hp-=.01;
  g.elapsed=28;
  g.think();
  assert(g.usedArrow[1] && !g.fireSkyArrow(1));
  assert.equal(g.units.filter(a=>a.side && a.arrowGuard && !a.summonName).length,4);
  for (const a of g.units) if (a.arrowGuard) assert(g.motionRoster.has(a.unit.id));
}
for (const stage of [11,12]) {
  const g=sim(stage);
  g.elapsed=28;
  g.towers[4].hp=0;
  g.crowns[0]=1;
  assert(!g.fireSkyArrow(1));
  assert(g.fireSkyArrow());
  g.units.length=0;
  assert(!g.fireSkyArrow(1));
  g.spawn(0,204,4.2,-1);
  assert(g.fireSkyArrow(1));
  const hold=sim(stage);
  const a=hold.spawn(0,204,4.2,1.49);
  hold.elixir[1]=5;
  hold.respond([a]);
  assert(hold.spent[1]>0);
  assert(hold.units.some(t=>t.side && t.x>0));
  const lead=hold.enemy.rival.leader;
  const price=UNITS[lead].elixirCost;
  const cost=hold.spent[1];
  hold.elixir[1]=price-1;
  hold.respond([a]);
  assert.equal(hold.spent[1],cost);
  hold.elixir[1]=price;
  hold.respond([a]);
  assert.equal(hold.spent[1],cost+price);
  assert.equal(hold.elixir[1],0);
  assert(hold.units.some(t=>t.side && t.unit.id===lead && !t.reinforcement));
}
for (const stage of [5,10,15]) for (const wave of [false,true]) {
  const g=sim(stage);
  const cost=UNITS[g.bossId].elixirCost;
  g.queues[1][0]=103;
  g.elapsed=18;
  g.elixir[1]=2;
  const t=g.towers[3];
  const invaders=Array.from({length:wave?3:1},()=>g.spawn(0,204,t.x,wave?-.81:t.z+1));
  if (!wave) t.hp=.679*t.maxHp;
  if (cost>6) {
    g.reserveBoss(invaders);
    assert(!g.bossRescueUsed && !g.spent[1]);
    g.elixir[1]+=cost-6;
  }
  g.reserveBoss(invaders);
  assert(g.bossRescueUsed && g.spent[1]===2);
  assert(18+(cost-g.elixir[1])*2.4<=33);
}
for (const stage of [3,5,6,7,8,9,10,11,12,15]) {
  const g=sim(stage);
  g.elapsed=11.99;
  g.elixir[1]=10;
  g.respond([]);
  for (const a of g.units) assert(a.z<=-5.8);
  assert(g.spent[1]>0);
}
for (const [x,z,elapsed,drop] of [[4,-1.5,11,-5.8],[-4,-2,11,-5.8],[4,-2,11,-2.1],[-4,-2,12,-2.1]]) {
  const g=sim(8);
  g.elixir[1]=10;
  g.elapsed=elapsed;
  const threat=g.spawn(0,204,x,z);
  assert(g.deployAI([threat],0,4,-2.1));
  assert.equal(g.units.find(a=>a.side).z,drop);
}
// Compare independent saves every frame, excluding wall-clock settlement IDs.
for (const faction of ['alliance','horde']) for (const stage of [8,10,11,12]) {
  const replay = () => {
    const s=player(faction);
    s.save();
    return new CombatSim(s,{stage,seed:121});
  };
  const left=replay(), right=replay();
  const actors = list => list.map(a=>[a.unit?.id,a.side,a.x,a.z,a.hp,a.shield,a.active,a.cd,a.slow,a.slowTime]);
  const state = g => [g.elapsed,g.elixir,g.spent,g.crowns,g.queues,g.usedArrow,g.skyArrowWait,
    g.skyArrowEmergency,g.bossSpawnAt,actors(g.towers),actors(g.units),g.result?.victory];
  for (let frame=0;frame<5400 && !left.result;frame++) {
    for (const g of [left,right]) {
      if (frame%45===0) g.deploy(0,4.2,3);
      if (!g.skyArrowWait && !g.usedArrow[0]) assert(g.fireSkyArrow());
      g.tick(1/30);
    }
    assert.deepEqual(state(left),state(right),faction+' stage '+stage+' frame '+frame);
  }
  assert(left.result && right.result);
}
console.log('PASS V37 strongholds, emergency, trial defense, boss reserve, flare and 30 Hz replay');

// Verify both directions, far-bank boundary, ramp, level cap and the command gate.
for (const level of [10,12,14,15]) for (const side of [0,1]) {
  const s=player();
  s.army.command=FULL_COMMAND;
  for (const id of s.deck) s.army.cards[id].level=level;
  const g=sim(8,'campaign',s);
  const unit=g.spawn(side,side?103:204,4,0);
  const tower=g.towers[3*(1-side)];
  const hit=(a,b)=>{
    b.shield=0;
    const before=b.hp;
    g.damage(a,b,10);
    assert(before>b.hp);
    return before-b.hp;
  };
  unit.command=FULL_COMMAND;
  g.elapsed=76;
  const atk=hit(unit,tower),taken=hit(tower,unit);
  for (const [at,z] of [[60,3],[68,3],[76,1.8],[76,1.81],[105,6],[105,0]]) {
    unit.z=side?z:-z;
    g.elapsed=at;
    const k=z>1.8 ? Math.min(1,(at-60)/16)*Math.min(1,(level-10)/4) : 0;
    near(hit(unit,tower),atk*(1+k));
    near(hit(tower,unit),taken*(1-.66*k));
  }
  unit.z=side?5:-5;
  unit.command=0;
  near(hit(unit,tower),atk);
  near(hit(tower,unit),taken);
  const relief=g.spawn(side,side?103:204,4,unit.z,true);
  assert(!relief.cmd(17));
  const normal=hit(relief,tower);
  relief.arrowGuard=true;
  near(hit(relief,tower),normal/4);
}
console.log('PASS veteran advance at both levels of the ramp and on both sides');

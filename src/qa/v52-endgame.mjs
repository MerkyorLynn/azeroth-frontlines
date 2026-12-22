import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {endgameFixture,endgameContract,profile,isolation,rotation,rewards} from './v52-contract.mjs';

const out = join(process.env.AF_QA_OUT || 'artifacts/qa','v52');
mkdirSync(out,{recursive:true});
const save = (name,value) => writeFileSync(join(out,name+'.json'),JSON.stringify(value,null,2));
const g = await endgameFixture();
const coverage = await endgameContract(g);
console.log('PASS contracts',coverage);
for (const faction of ['alliance','horde']) for (const all of [false,true])
  for (const stage of [65,70,75,95,100,105,125,150]) await rewards(g,stage,faction,all);
console.log('PASS 32 trial/collection first clears including cross-faction grants and next-day replays');

// The prompt must be chosen from the remaining eligible actions, in order.
const dispatch = [];
for (const leap of [false,true]) for (const unbeaten of [false,true]) for (const rating of [449,450]) {
  const s = profile(g,93);
  s.data.horde.stage = leap ? 4 : 5;
  s.data.championsCleared = unbeaten ? 0 : 63;
  s.army.rating = rating;
  for (const stars of [0,1]) for (const stage of [20,21,29,30,31,32,93,94,95]) {
    s.data.bounties[s.bountyDate()] = stars;
    const r = {stageNumber:stage,mode:'campaign',victory:true,playerFaction:s.faction};
    const options = [leap && 'dispatch-switch-leap',unbeaten && 'dispatch-champion',
      rating===449 && stage>=30 && 'launch'].filter(Boolean);
    const expected = !stars ? 'dispatch-duty' : options.length ? options[stage % options.length] : null;
    const html = g.resultDispatch(r,s);
    assert.deepEqual([...html.matchAll(/data-action="([^"]+)"/g)].map(m=>m[1]),expected ? [expected] : []);
    if (expected==='launch') assert.match(html,/data-value="arena"/);
    assert.equal(g.resultDispatch({...r,victory:false},s),'');
    assert.equal(g.resultDispatch({...r,mode:'arena'},s),'');
    dispatch.push({leap,unbeaten,rating,stage,stars,action:expected??null});
  }
}
save('dispatch',dispatch);
console.log('PASS',dispatch.length,'dispatch cases, defeats and non-campaign exclusions');

// A mutant must compile and fail the intended assertion. An unrelated exception is a failure.
const mutations = [];
for (const [id,file,original,replacement,probe] of [
  ['M1','data/arenas.ts','ARENAS[Math.floor((stage - 61) / 5) % ARENAS.length]','ARENAS[5]',rotation],
  ['M2','state/PlayerStore.ts','r.stageNumber === a.stage','r.stageNumber <= a.stage',x=>rewards(x,100)],
  ['M2','state/PlayerStore.ts','this.grant(rewards);',
    'this.grant(rewards); const m=d.history[0].milestone; if(m)this.redArmy(m.redId).cards[m.redId].shards+=m.red;',x=>rewards(x,100)],
  ['M3','data/rivals.ts','if (stage < 61) return;', 'if (stage < 61) return LAWS[0];',rotation],
  ['M3','engine/CombatSim.ts',"!opts.pvp && this.mode === 'campaign' ? campaignLaw",
    "opts.pvp || this.mode === 'campaign' ? campaignLaw",isolation],
]) {
  const source = readFileSync('src/'+file,'utf8');
  assert.equal(source.split(original).length,2,id+' mutation site changed');
  const mutant = await endgameFixture([{name:id,setup(b) {
    b.onLoad({filter:/\.ts$/},args=>args.path.endsWith('/'+file)
      ? {contents:source.replace(original,replacement),loader:'ts'} : undefined);
  }}]);
  await assert.rejects(async()=>probe(mutant),err=>{
    if (err.code !== 'ERR_ASSERTION' || !err.message.startsWith(id+' ')) return false;
    const reason = err.message.split('\n')[0];
    mutations.push({id,file,original,replacement,status:'KILLED',reason});
    console.log('KILLED',reason);
    return true;
  },id+' survived');
}
save('mutations',mutations);

function hookChecks(hz) {
  const fresh = stage=>new g.Sim(profile(g,stage,'horde'),{stage,seed:52,ai:false});
  const spawn = (stage,id)=>fresh(stage).spawn(0,id,4.2,4);
  const ratio = (test,base,expected) => {
    assert(base > 0 && Math.abs(test/base-expected)<1e-6, JSON.stringify({test,base,expected}));
    return +(test/base).toFixed(6);
  };
  function regen(stage) {
    const sim = fresh(stage);
    sim.tick(29);
    const gain = () => {
      sim.elixir.fill(0);
      for (let i=0;i<hz/2;i++) sim.tick(1/hz);
      return sim.energy;
    };
    const normal = gain();
    sim.tick(.6);
    return gain()/normal;
  }
  function cooldown(stage) {
    const sim = fresh(stage), hero = sim.spawn(0,136,4.2,3);
    hero.strikes = hero.opener;
    hero.skillCD = 0;
    sim.strike(hero,sim.towers[3]);
    assert(hero.casting);
    return hero.skillCD;
  }
  function damage(stage,id) {
    const sim = fresh(stage), target = sim.towers[3], hp = target.hp+target.shield;
    sim.damage(sim.spawn(0,id,4.2,4),target,100);
    return hp-target.hp-target.shield;
  }
  function heal(stage) {
    const sim = fresh(stage), a = sim.spawn(0,101,4.2,4);
    a.hp-=100;
    const hp = a.hp;
    sim.heal(a,a,20);
    return a.hp-hp;
  }
  const duel = fresh(100);
  duel.tick(21.6);
  const troop = duel.spawn(0,101,-4.2,.5);
  assert.equal(duel.sigils.round,-1);
  for (let i=0;i<hz/2;i++) duel.tick(1/hz);
  assert(troop.hp>0 && duel.sigils.round===0);
  assert.deepEqual(duel.sigils.counts,[1,0]);
  const melee = spawn(66,101);
  return {
    hz,arcaneRegen:ratio(regen(61),regen(60),2),
    arcaneCooldown:ratio(cooldown(61),cooldown(60),.8),
    breaker:[108,150,101].map(id=>ratio(damage(62,id),damage(60,id),id===101?1:1.25)),
    shadow:[102,104].map(id=>ratio(spawn(63,id).speed,spawn(60,id).speed,1.15)),
    bridges:duel.sigils.counts,wings:ratio(spawn(65,122).speed,spawn(60,122).speed,1.2),
    aegis:ratio(melee.shield-spawn(60,101).shield,melee.maxHp,.1),
    spring:ratio(heal(67),heal(60),1.35),
  };
}
const hooks = [30,60,120].map(hookChecks);
save('hooks',hooks);
console.log('PASS all seven laws',JSON.stringify(hooks));

// A fully trained eight-card formation. Only the player's own hand, resources,
// tower health and visible incursions inform deployments, never the AI's hand.
const replays = {};
function fight(faction,stage,seed) {
  const s = profile(g,stage,faction);
  s.army.deck = g.bondPlan(s,seed%5);
  for (const id of s.deck) Object.assign(s.army.cards[id],{level:15,mask:0xfff});
  s.army.command = 0x3ffff;
  s.save();
  const sim = new g.Sim(s,{stage,seed});
  assert.equal(g.playerTalents(s).echoCards,8);
  assert.deepEqual([sim.enemy.level,sim.enemy.mask,sim.enemy.command],[15,4095,262143]);
  assert(g.healthy(sim.enemy.deck) && new Set(sim.enemy.deck).size===8);
  if (sim.boss) assert.equal(sim.enemy.deck[2],sim.bossId);
  if (sim.sigils) assert.equal(sim.enemy.deck.filter(id=>g.UNITS[id].rarity===5).length,2);
  const lane = seed%2 ? 4.2 : -4.2;
  const orders = [];
  let next = 1+seed%3, frames = 0;
  while (!sim.result && frames < 181*30) {
    if (sim.elapsed>=next) {
      const foe = sim.units.filter(a=>a.side && a.z>0 && a.stealth<=0).sort((a,b)=>b.z-a.z)[0];
      const hand = sim.queue.slice(0,4).map((id,i)=>{
        const u = g.UNITS[id];
        return {u,i,score:u.rarity+(foe?.isFlying && u.canTargetAir?5:0)-(foe && u.buildingOnly?3:0)};
      }).sort((a,b)=>b.score-a.score);
      const play = foe ? hand.find(x=>x.u.elixirCost<=sim.energy) : hand[0];
      if (play && play.u.elixirCost<=sim.energy) {
        const back = play.u.attackRange>=3;
        const z = foe ? Math.min(10,foe.z+(back?3:1)) : back?5:2.5;
        const x = foe?.x??lane, at = Math.max(1.9,z);
        if (sim.deploy(play.i,x,at)) orders.push([frames,play.i,x,at]);
      }
      if (!sim.usedSkyArrowThisMatch && !sim.skyArrowWait &&
          (sim.elapsed>60 || sim.towers.some(t=>!t.side && t.hp<t.maxHp*.68)) && sim.fireSkyArrow()) orders.push([frames]);
      next += 1.2+(seed%5)*.2;
    }
    sim.tick(1/30);
    frames++;
  }
  const r = sim.result;
  assert(r && sim.elapsed<=180.001 && r.reason!=='认输' && sim.spent.every(n=>n>0),faction+' '+stage+' '+seed);
  assert(sim.towers.every(t=>Number.isFinite(t.hp)) && sim.elixir.every(n=>n>=0 && n<=10));
  if (sim.bossSpawnAt!=null) assert(sim.bossSpawnAt>=18);
  assert.equal(!!r.milestone,r.victory && sim.boss);
  if (sim.sigils && sim.elapsed>22) assert(sim.sigils.round>=0);
  const result = {stage,faction,seed,deck:s.deck,enemy:sim.enemy.deck,map:sim.arena.id,law:sim.rule.id,
    doctrine:sim.enemy.rival.id,frames,elapsed:sim.elapsed,spent:sim.spent,win:r.victory,reason:r.reason,
    crowns:r.crowns,sigils:r.sigils,boss:sim.bossSpawnAt,arrow:r.usedSkyArrow,milestone:r.milestone?.red};
  if (faction==='alliance' && r.victory && [99,100,101,105].includes(stage))
    replays[stage] ??= {...result,orders};
  return result;
}

const matches = [], rows = [];
for (let stage=61;stage<=125;stage++) {
  const n = stage>=91 && stage<=105 ? 32 : 2;
  for (const faction of ['alliance','horde']) {
    const group = Array.from({length:n},(_,seed)=>fight(faction,stage,seed));
    matches.push(...group);
    const row = {stage,faction,n,law:group[0].law,map:group[0].map,
      wins:group.filter(m=>m.win).length,draws:group.filter(m=>m.reason==='平局').length,
      sigils:group.reduce((sum,m)=>sum+(m.sigils?.[0]??0)+(m.sigils?.[1]??0),0),
      maxSec:Math.max(...group.map(m=>m.elapsed))};
    rows.push(row);
    if (n===32) console.log(JSON.stringify(row));
    if (stage===100) assert(row.sigils>0);
  }
}
save('battles',{coverage,rows,matches});
assert.equal(Object.keys(replays).length,4);
save('replays',replays);
for (const faction of ['alliance','horde']) {
  const focus = matches.filter(m=>m.faction===faction && m.stage>=91 && m.stage<=105);
  assert.equal(focus.length,480);
  assert(focus.some(m=>m.win) && focus.some(m=>!m.win && m.reason!=='平局'));
}
console.log('PASS',matches.length,'full 30 Hz matches, 61–125 including 960 at 91–105');

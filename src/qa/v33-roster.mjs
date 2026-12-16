// All storage is in memory. Set AF_ROSTER_BASE to an earlier source checkout
// for an additional, side-by-side deterministic campaign comparison.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build } from 'esbuild';

async function load(root) {
  const files = ['data/units','data/skills','data/talents','data/fieldGuide','data/bonds',
    'data/rivals','state/PlayerStore','state/DeckPlanner','engine/CombatSim'];
  const bundle = await build({
    stdin: { resolveDir:resolve(root), contents:files.map(f => "export * from './src/" + f + "';").join('\n') },
    bundle:true, write:false, format:'esm', platform:'node',
  });
  return import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
}

const api=await load(process.cwd());
const { UNITS, ROSTER, SKILLS, BONDS, formation, fieldGuide, tree, combatStats, verifyPowerCeiling,
  PlayerStore, memoryStore, KEY, isExpansion, isPost, opponent, healthy, campaignIntel, opposite,
  FIRST_BATTLE_DECK, FACTION_TRIAL_RED, ROLE_POOLS, deckPlans, bondPlan, choices }=api;
const day=()=>'2026-12-15';
const factions=['horde','alliance'];
function player(lib,faction,unlockAll=true) {
  const s=new lib.PlayerStore(day,lib.memoryStore(),unlockAll);
  s.data.faction=faction;
  s.data.factionChosen=true;
  s.data.firstStep='done';
  if(unlockAll)s.army.deck=[...lib.FIRST_BATTLE_DECK[faction]];
  return s;
}
const units=Object.values(UNITS);
const additions=units.filter(u=>isExpansion(u.id));
assert.equal(units.length,108);
assert.equal(additions.length,8);
assert.equal(Object.keys(SKILLS).length,108);
assert.equal(units.filter(u=>u.rarity===5).length,6);
assert.deepEqual(units.filter(u=>u.isNeutral).map(u=>u.id),[144,145]);
assert.equal(BONDS.length,10);
assert.deepEqual(BONDS.slice(8).map(b=>[...b.ids,...b.bonus]),[[151,153,152],[251,253,252]]);
assert.equal(new Set([...BONDS.flatMap(b=>[...b.ids,...b.bonus]),...units.filter(u=>u.rarity===5).map(u=>u.id)]).size,36);
assert(verifyPowerCeiling().pass);
for(const b of BONDS.slice(8)){
  assert.equal(formation([b.ids[0], ...b.bonus]).size,0);
  assert.equal(formation(b.ids).get(b.ids[0]).full,false);
  const members=formation([...b.ids,...b.bonus]);
  assert.equal(members.size,3);
  for(const {bond,full} of members.values()){assert.equal(bond,b);assert(full);}
}
for(const u of additions) {
  const k=u.id;
  assert.equal(u.kit,'v33_'+k);
  assert.deepEqual([u.rarity,u.elixirCost],[[5,6],[4,5],[4,5],[3,3]][k%100-51]);
  assert.equal(u.isFlying,k===153 || k===251);
  assert.equal(tree(k).length,12);
  assert.equal(SKILLS[k].name,fieldGuide(k,0,u.faction).name);
  if(!isPost(k))continue;
  assert.equal(u.moveSpeed,0);
  assert.equal(u.baseAtk,0);
  assert.equal(u.canTargetAir,false);
  for(let mask=0;mask<4096;mask++){
    const stats=combatStats(u,15,mask,0x3ffff);
    const guide=fieldGuide(k,mask,u.faction);
    assert(Object.values(stats).every(Number.isFinite));
    assert(stats.withShield<=2.55 && stats.finalAtk===0 && stats.shield===0);
    assert.equal(guide.cooldown,+stats.interval.toFixed(2));
    assert.equal(guide.range,+((3.6+[1,5,9,11].filter(i=>mask & (1<<i)).length*.2).toFixed(1)));
    assert(guide.effect.includes(guide.range.toFixed(1)));
  }
}
const today=memoryStore();
let login=1;
const collection=new PlayerStore(()=>'2026-12-0'+login,today,false);
for(;login<=5;login++){
  collection.daily();
  for(const f of factions)assert.equal(collection.data[f].cards[FACTION_TRIAL_RED[f]].owned,login>=4);
}
const trialAudit=[];
let overlaps=0;
for(const f of factions){
  const s=player(api,f),foe=opposite(f);
  const roster=ROSTER[f].map(u=>u.id);
  assert.equal(new Set(roster).size,55);
  assert.deepEqual(new Set(Object.values(ROLE_POOLS[f]).flat()),new Set(roster));
  assert.equal(s.owned.length,55);
  assert.equal(s.reds.length,4);
  assert.equal(choices(s).length,5);
  for(const k of roster){
    const guide=fieldGuide(k,0,f);
    assert(guide.name && guide.effect && guide.play && guide.caution && guide.role && guide.partner!==k);
    assert(roster.includes(guide.partner));
    if(isExpansion(k))assert(guide.effect.length>15 && guide.play.length>18 && guide.caution.length>10);
  }
  const fresh=bondPlan(s,4);
  assert(healthy(fresh));
  assert(ROSTER[f].filter(u=>isExpansion(u.id)).every(u=>fresh.includes(u.id)));
  // Future modes can appoint a bond member as commander, including either optional third.
  for(const [slot,bond] of choices(s).entries()){
    for(const id of [...bond.ids,...bond.bonus]){
      const leader=player(api,f);
      leader.army.stage=bond.stage;
      Object.defineProperty(leader,'commander',{value:UNITS[id]});
      if(bond.bonus.includes(id))
        for(const candidate of bond.bonus) leader.army.cards[candidate].owned=candidate===id;
      const deck=bondPlan(leader,slot);
      assert(deck && healthy(deck),bond.name+' commander '+id);
      assert.equal(deck.length,8);
      assert.equal(new Set(deck).size,8);
      assert(deck.includes(id) && bond.ids.every(k=>deck.includes(k)) && bond.bonus.some(k=>deck.includes(k)));
      assert(deck.every(k=>leader.army.cards[k].owned));
      overlaps++;
    }
  }
  for(let stage=1;stage<=10;stage++){
    s.army.stage=stage;
    const picks=deckPlans(s);
    assert(!s.recommendedDeck().some(isExpansion));
    assert(picks.every(p=>!p.deck.some(isExpansion)));
    if(stage<=4)assert.deepEqual(s.recommendedDeck(),bondPlan(s,s.army.starterBond));
    for(let seed=0;seed<256;seed++)
      assert(!opponent(s,'campaign',stage,foe,0,undefined,seed).deck.some(isExpansion));
  }
  for(const stage of [11,12]){
    s.army.stage=stage;
    assert.deepEqual(s.recommendedDeck(),fresh);
    const variants=new Set(),styles=new Set(),warnings=new Set(),red=new Set();
    const leader=FACTION_TRIAL_RED[foe];
    for(let i=0;i<512;i++){
      const deal=opponent(s,'campaign',stage,foe,0);
      const {deck,rival,variant}=deal;
      assert(healthy(deck));
      assert.deepEqual(deal,opponent(s,'campaign',stage,foe,0,undefined,variant));
      assert.deepEqual(campaignIntel(s,stage),rival);
      assert(deck.every(k=>ROSTER[foe].includes(UNITS[k])));
      assert.equal(rival.leader,leader);
      assert(deck.slice(0,4).includes(leader));
      assert(deck.some(k=>ROLE_POOLS[foe].dive.includes(k)));
      assert.equal(formation(deck).get(leader)?.bond.stage,11);
      if(stage===11){
        assert(formation(deck).get(leader).full);
        assert(deck.includes(leader+3));
      }else assert.equal(deck.filter(k=>UNITS[k].rarity===5).length,3);
      const key=deck.slice().sort().join();
      assert(!s.data.lastOpponents.includes(key));
      variants.add(key);styles.add(rival.name);warnings.add(rival.warning);
      for(const k of deck)if(UNITS[k].rarity===5)red.add(k);
      s.takeVariant(deck);
    }
    if(stage===11)assert(styles.size>=4 && warnings.size>=8 && variants.size>300);
    else assert(variants.size>100 && red.size===4);
    trialAudit.push({f,stage,variants:variants.size,styles:styles.size,warnings:warnings.size});
  }
}
assert.equal(overlaps,32);
console.log('Roster PASS', {cards:units.length,bonds:BONDS.length,overlaps,postMasks:8192,trials:trialAudit});

if(process.env.AF_ROSTER_BASE) {
  const baseline=await load(process.env.AF_ROSTER_BASE);
  assert.equal(Object.keys(baseline.UNITS).length,100);
  assert.deepEqual(FIRST_BATTLE_DECK,baseline.FIRST_BATTLE_DECK);
  for(const k in baseline.UNITS) {
    assert.deepEqual(UNITS[k],baseline.UNITS[k]);
    assert.deepEqual(SKILLS[k],baseline.SKILLS[k]);
  }
  let migrations=0,rotations=0,deals=0;
  const seeds=Number(process.env.AF_ROSTER_SEEDS || 1024);
  assert(Number.isSafeInteger(seeds) && seeds>0);
  for(const f of factions) for(const unlocked of [true,false]) {
    for(const days of [1,4,17]){
      const old=player(baseline,f,unlocked);
      old.data.loginDays=days;
      old.day.gift=true;
      old.data.arenaPoints=387;
      old.data.talentPoints=57;
      old.army.stage=12;
      old.army.command=127;
      Object.assign(old.army.cards[old.deck[0]],{level:7,mask:15,shards:38});
      old.save();
      const mem=memoryStore();
      mem.set(KEY,JSON.stringify(old.data));
      const next=new PlayerStore(day,mem,unlocked);
      const check=structuredClone(next.data);
      for(const side of factions)for(const u of additions.filter(u=>u.faction===side)){
        assert.deepEqual(check[side].cards[u.id],{
          level:1,mask:0,shards:0,owned:unlocked || (days>=4 && u.rarity===5),
        });
        delete check[side].cards[u.id];
      }
      assert.deepEqual(check,old.data);
      assert.deepEqual(JSON.parse(mem.get(KEY)),JSON.parse(JSON.stringify(next.data)));
      assert.deepEqual(new PlayerStore(day,mem,unlocked).data,next.data);
      migrations++;
    }
    for(const trained of [false,true]){
      const old=player(baseline,f,unlocked),next=player(api,f,unlocked);
      if(trained)for(const s of [old,next]) {
        s.army.command=0x3ffff;
        for(const u of s.owned)Object.assign(s.army.cards[u.id],{level:1+(u.id%15),mask:0xfff});
      }
      for(let stage=1;stage<=10;stage++){
        old.army.stage=next.army.stage=stage;
        assert.deepEqual(next.recommendedDeck(),old.recommendedDeck());
        for(let i=0;i<7;i++){
          assert.deepEqual(next.autoDeck(),old.autoDeck());
          assert.deepEqual(next.deck,old.deck);
          rotations++;
        }
        for(let seed=0;seed<seeds;seed++){
          const opts=['campaign',stage,opposite(f),0,undefined,seed];
          assert.deepEqual(opponent(next,...opts),baseline.opponent(old,...opts),f+' stage '+stage+' seed '+seed);
          deals++;
        }
      }
    }
  }
  console.log('Campaign baseline PASS',{migrations,rotations,deals,seeds});

  // Same input schedule against each independent production engine. Exclude
  // receipts, whose match IDs and random reward drops are intentionally fresh.
  const runs=Number(process.env.AF_ROSTER_MATCHES || 4);
  assert(Number.isSafeInteger(runs) && runs>0);
  function replay(lib,f,stage,seed) {
    const s=player(lib,f);
    s.army.stage=stage;
    if(seed&1)s.autoDeck();
    const sim=new lib.CombatSim(s,{stage,seed}),events=[];
    sim.onMetric=(type,id,side)=>events.push([sim.elapsed,type,id,side]);
    for(let frame=0;frame<181*30 && !sim.result;frame++){
      if(frame===360 && (seed&2))sim.fireSkyArrow();
      if(frame%39===15) {
        for(let i=0;i<4;i++){
          const slot=(seed+i+Math.floor(frame/39))%4;
          if(lib.UNITS[sim.queue[slot]].elixirCost>sim.energy)continue;
          if(sim.deploy(slot,((seed+Math.floor(frame/156))%2?1:-1)*4.2,3+slot*.8))break;
        }
      }
      sim.tick(1/30);
    }
    assert(sim.result);
    return {events,crowns:sim.crowns,elapsed:sim.elapsed,victory:sim.result.victory,spent:sim.spent};
  }
  let games=0,events=0;
  for(const f of factions)for(let stage=1;stage<=10;stage++)for(let seed=0;seed<runs;seed++){
    const a=replay(api,f,stage,seed),b=replay(baseline,f,stage,seed);
    assert.deepEqual(a,b,f+' game '+stage+' seed '+seed);
    games++;
    events+=a.events.length;
  }
  console.log('Combat replay baseline PASS',{games,events});
}

import assert from 'node:assert/strict';
import { game } from './v37-fixture.mjs';
const { PlayerStore,memoryStore,UNITS,choices,formation,healthy,CombatSim,matchRewards,
  deckPlans,applyBond,undoBond } = game;
let runs=0,loot=0;
const date=()=> '2026-12-16';
for (const faction of ['horde','alliance']) for(const trial of [false,true])
  for(let pick=0;pick<4;pick++) for (const skip of [false,true]) {
    const storage=memoryStore();
    const s=new PlayerStore(date,storage,trial);
    s.beginGuide(faction);
    for(const invalid of [-1,1.5,4,NaN]) assert(!s.selectStarterBond(invalid));
    assert(s.selectStarterBond(pick));
    const slot=skip?0:pick;
    const b=choices(s)[slot], hero=s.commander.id, trio=[...b.ids,b.bonus[0]];
    const preview=s.recommendedDeck(), daily=s.day.gift, points=s.data.talentPoints;
    const shards=id=>s.army.cards[id].shards;
    const before=[...trio,hero].map(shards);
    if(!skip) { s.acceptCommander(); s.autoDeck(); }
    s.pauseGuide();
    assert.equal(s.day.gift,skip||!trial?daily:true);
    assert.equal(s.data.talentPoints,points+(skip?0:12));
    assert.equal(shards(hero),before[3]+(skip?0:45));
    assert(s.army.starterBondGranted && s.army.starterBond===slot);
    if (!skip) assert.deepEqual(s.deck,preview);
    assert.deepEqual(trio.map(shards),before.slice(0,3).map(n=>n+15));
    assert.equal(s.deck.length,8);
    assert(healthy(s.deck) && s.deck.every(id=>s.army.cards[id].owned));
    assert.equal(s.deck[3],hero);
    assert.equal(s.deck[2],b.ids[0]);
    const cost=ids=>ids.reduce((v,id)=>v+UNITS[id].elixirCost,0);
    assert(cost(s.deck)/8<=3.85 && cost(s.deck.slice(0,2))<=6);
    const map=formation(s.deck);
    assert(trio.every(id=>map.get(id)?.full));
    const suit=new Set([...trio,hero]);
    for(const win of [false,true]) for(let i=0;i<32;i++){
      const r=matchRewards(faction,s.deck,win,1,0,true);
      assert.equal(Object.values(r.drops).reduce((a,b)=>a+b,0),win?12:6);
      assert([...suit].reduce((n,id)=>n+(r.drops[id]||0),0)>=(win?8:4));
      loot++;
    }
    const sim=new CombatSim(s,{mode:'campaign',stage:1,ai:false,seed:38});
    assert.deepEqual(sim.queue.slice(0,4),s.deck.slice(0,4));
    assert(sim.deploy(0,-4.2,3));
    sim.tick(1.95);
    assert(sim.deploy(1,-4.2,5));
    const a=sim.spawn(0,b.ids[0],-4,3);
    assert(a.bondFull);
    const c=sim.spawn(0,b.ids[1],-4,4);
    assert(a.bondActive && c.bondActive);
    const copy=new PlayerStore(date,storage,trial);
    assert.deepEqual(copy.deck,s.deck);
    copy.beginGuide(faction);
    assert(!copy.selectStarterBond((slot+1)%4));
    copy.acceptCommander();copy.autoDeck();copy.pauseGuide();
    assert.deepEqual(trio.map(id=>copy.army.cards[id].shards),trio.map(shards));
    copy.army.stage=2;
    assert.deepEqual(deckPlans(copy)[0].deck,copy.deck);
    if(trial) {
      assert(applyBond(copy,(slot+1)%4));
      assert.equal(copy.army.starterBond,(slot+1)%4);
      assert(undoBond(copy));assert.deepEqual(copy.deck,s.deck);assert.equal(copy.army.starterBond,slot);
    }
    runs++;
  }
console.log('PASS V38',runs,'starter flows',loot,'targeted reward rolls');
// Cross-faction fallback keeps an edited roster intact and never repeats the grant.
{
  const s=new PlayerStore(date,memoryStore(),true);
  s.beginGuide('horde');s.pauseGuide();
  s.switchFaction('alliance');
  assert.equal(s.army.cards[245].shards,15);
  assert.equal(s.deck[3],244);
  s.equip(247,2);
  const edited=s.deck.slice();
  s.switchFaction('horde');s.switchFaction('alliance');
  assert.equal(s.army.cards[245].shards,15);
  assert.deepEqual(s.deck,edited);
  assert.equal(s.day.gift,false);
}
// Each side owns three tower actors in left, right, king order. A tower as
// damage source has no unit-type multiplier, isolating the keep protection.
let boundaries=0;
for (const mode of ['campaign','arena','practice','boss_raid'])
  for(const stage of [1,2,3,4,5,10]) {
    const s=new PlayerStore(date,memoryStore(),true);
    s.beginGuide('alliance');s.pauseGuide();
    const sim=new CombatSim(s,{mode,stage,ai:false,seed:38});
    const hit=(victim,amount)=>{
      const target=sim.towers[victim],hp=target.hp;
      sim.receive(sim.towers[victim<3?3:0],target,amount,'');
      return hp-target.hp;
    };
    sim.elapsed=25;
    assert.equal(hit(2,400),400);
    assert.equal(hit(3,400),400);
    const ward=mode==='campaign' && stage<=4;
    assert.equal(hit(5,400),ward?120:400);
    assert.equal(hit(5,400),ward?0:400);
    sim.elapsed++;
    assert.equal(hit(5,400),ward?95:400);
    sim.elapsed=52;
    assert.equal(hit(5,400),400);
    boundaries++;
  }
console.log('PASS',boundaries,'keep burst and release checks, untouched guard, non-campaign and late-stage defense');

// V37 saves have no starter fields. Both entry points must pay only the actual trio once.
let veterans=0;
for (const f of ['alliance','horde']) for (const stage of [...Array.from({length:14},(_,i)=>i+1),30])
for (const auto of [false,true]) for(const firstStep of ['paused','done']) {
  const storage=memoryStore(),load=()=>new PlayerStore(date,storage,true);
  let s=load();
  s.switchFaction(f);
  Object.assign(s.data,{factionChosen:true,firstStep});
  s.army.deck=f==='alliance'?[201,203,205,244,144,202,204,206]:[103,104,114,136,144,122,101,150];
  s.army.stage=stage;
  const previousDeck=s.deck.slice();
  delete s.army.starterBondGranted;
  delete s.army.starterBond;
  s.save();
  s=load();
  assert(s.pastIntro && !s.army.starterBondGranted);
  assert.deepEqual(s.deck,previousDeck);
  assert.equal(formation(s.deck).size,0);
  const snapshot=()=>Object.fromEntries(Object.entries(s.army.cards).map(([k,v])=>[k,v.shards]));
  const before=snapshot(),daily=JSON.stringify(s.day),points=s.data.talentPoints;
  const slot=stage<5?0:stage<=8?stage-5:stage<=10?3:4;
  const b=auto?s.autoDeck()?.bond:applyBond(s,slot)&&choices(s)[slot];
  assert(b && s.army.starterBondGranted,JSON.stringify({f,stage,auto,firstStep}));
  const trio=[...b.ids,b.bonus.find(id=>s.deck.includes(id))];
  assert(trio.length===3 && trio.every(id=>s.deck.includes(id)) && formation(s.deck).size);
  const after=snapshot();
  for(const [k,v] of Object.entries(before)) assert.equal(after[k]-v,trio.includes(+k)?15:0);
  assert(s.upgradableInDeck>=3);
  if(!auto){assert(undoBond(s));assert(applyBond(s,slot));}
  s=load();
  assert(s.army.starterBondGranted);
  s.autoDeck();s.autoDeck();
  assert.deepEqual(snapshot(),after);
  assert.equal(JSON.stringify(s.day),daily);
  assert.equal(s.data.talentPoints,points);
  veterans++;
}
console.log('PASS',veterans,'V37 saved decks, manual/automatic catch-up, no repeat or daily gift debit');

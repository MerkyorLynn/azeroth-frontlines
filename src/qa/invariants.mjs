import {portalContract,portalFixture} from './v54-contract.mjs';
import {releaseContract,releaseFixture} from "./v53-contract.mjs";
import {endgameContract,endgameFixture} from './v52-contract.mjs';
import {stageContract} from './v51-contract.mjs';
import {dailyContract,switchContract,legacyContract} from './dispatch-contract.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readdirSync,readFileSync} from 'node:fs';
import {game,player,sunday,giftContract,sundayContract,leapContract} from './v49-fixture.mjs';
const {PlayerStore,memoryStore,Sim,ROSTER,healthy,formation,duty,mastery,army,FIRST_BATTLE_DECK,Lockstep}=game;
const factions=['horde','alliance'];
const ids=[136,244,144,145,151,251];

for(const v of [1,2,3,4]){
  const storage=memoryStore(), history=[{mode:'chess',stageNumber:2,date:'2026-11-21'}, {mode:'campaign',victory:true,deck:[...FIRST_BATTLE_DECK.horde]}];
  const old={history,factionChosen:true,faction:'alliance',firstStep:v===2?'deck':'done',
    levelScale:v<3?30:15,talentPoints:37,arenaPoints:625,loginDays:7,matchVariant:125};
  for(const f of factions){
    const cards=Object.fromEntries(ROSTER[f].map(({id})=>[id,{owned:true,level:id%old.levelScale+1,mask:id%4096,shards:id+v}]));
    old[f]={stage:v===2?1:f==='horde'?62:23,wins:v===2?0:122,command:0x3ffff,deck:[...FIRST_BATTLE_DECK[f]],[v===1?'heroes':'cards']:cards};
  }
  storage.set('azeroth.frontlines.v'+v,JSON.stringify(old));
  const s=new PlayerStore(()=>sunday,storage,false);
  for(let read=0;read<2;read++){
    assert.equal(s.data.championsCleared,0);
    for(const key of ['talentPoints','arenaPoints','firstStep','history','faction','matchVariant'])assert.deepEqual(s.data[key],old[key]);
    for(const f of factions){
      const a=s.data[f];
      for(const key of ['stage','wins','command','deck'])assert.deepEqual(a[key],old[f][key]);
      for(const {id} of ROSTER[f]){
        const c=a.cards[id], before=(old[f].heroes??old[f].cards)[id];
        const scaled=v<3?1+(before.level-1)*14/29:before.level;
        assert(c.owned && c.level>=1 && c.level<=15 && c.mask<=4095 && c.shards>=0);
        assert.equal(c.level,Math.round(scaled));
        assert.equal(c.legacyFloor??c.level,Math.max(scaled,c.level));
        for(const key of ['mask','shards'])assert.equal(c[key],before[key]);
      }
    }
    s.save();s.refresh();
  }
}
console.log('PASS 1 v1-v4 migration and second read');

giftContract(player('horde','2026-12-14'));
for(const level of [1,15]){
  const s=player('horde','2026-12-14');
  Object.assign(s.army.cards[136],{level,shards:level===1?45:0});
  s.army.deck=game.dutyDeck(145,'horde');
  s.save();
  const r=new Sim(s,{mode:'bounty',seed:1}).settle(true);
  assert.equal(r.bounty.reward.redId,145);
  assert.equal(s.recommendedGiftRed(),145);
  s.claimGift();
  assert(s.army.cards[145].shards>=50);
  assert.equal(s.army.cards[145],s.data.alliance.cards[145]);
}
for(const id of [244,251,144,145]){
  const s=player();
  s.claimGift(id);
  assert.equal(s.data.alliance.cards[id].shards,45);
  assert.equal(s.faction,'horde');
}
{
  const s=player('horde','2026-12-14');
  for(const id of game.factionReds('horde'))s.army.cards[id].level=15;
  s.save();assert.match(s.claimGift(),/跨阵营/);
  assert.equal(s.data.alliance.cards[244].shards,45);
  s.data.alliance.cards[251].shards=45;s.day.gift=false;s.save();
  s.claimGift();assert.equal(mastery(s.army,136).stars,3);
}
console.log('PASS 2 funded, maxed, explicit, neutral, cross-faction and mastery');

for(let i=0;i<14;i++){
  const date=new Date(Date.UTC(2026,11,14+i)).toISOString().slice(0,10);
  const expected=i%7===6?ids:[ids[i%7]];
  assert.deepEqual(duty(date),expected);
  for(const f of factions)for(const id of expected){
    const s=player(f,date);
    assert(s.equipDuty(id,date));
    assert(healthy(s.deck)&&s.deck.includes(id)&&s.deck.every(k=>s.army.cards[k].owned));
    const bond=[...formation(s.deck).values()][0];
    assert(bond.full && bond.bond.faction===s.faction);
    const names=['银月剑星','洛萨之子',f==='horde'?'雷霆血蹄':'白银三杰',f==='horde'?'邪能之血':'暗夜眷侣','日怒鲜血','龙火圣契'];
    assert.equal(bond.bond.name,names[ids.indexOf(id)]);
  }
  if(i%7===6)sundayContract(player('horde',date));
  else assert(!new Sim(player('horde',date),{mode:'bounty'}).settle(true).bounty.sundayBonus);
}
{
  let date=sunday;
  const s=player('alliance',()=>date);
  const g=new Sim(s,{mode:'bounty',seed:13});
  date='2026-12-21';
  const r=g.settle(true),{reward,sundayBonus:b}=r.bounty;
  assert.equal(s.data.bounties[sunday],1);assert(!s.data.bounties[date]);
  assert.equal(s.data.talentPoints,r.rewards.talentPoints+reward.talents+6);
  const shards=()=>ids.map(id=>s.redArmy(id).cards[id].shards);
  const before=shards();
  assert.equal(before[ids.indexOf(b.redId)],30+(r.rewards.drops[b.redId]??0)+(reward.cardId===b.redId?reward.cards:0)+(reward.redId===b.redId?reward.red:0));
  s.credit(r);
  assert.deepEqual(shards(),before);
  const points=s.data.talentPoints, base=structuredClone(r.rewards);
  for(const ok of [false,true,true]){
    const res=await s.watchRewardedAd('double',{report:r},async()=>ok);
    assert.equal(res.ok,ok && !base.doubled);
    base.doubled ||= ok;
    assert.equal(s.data.talentPoints,points+Number(ok)*base.talentPoints);
    assert.deepEqual(shards(),ids.map((id,i)=>before[i]+Number(ok)*(base.drops[id]??0)));
  }
}
console.log('PASS 3 fourteen days, two Sundays, midnight, replay, failed and repeated double');

leapContract(player());
for(const f of factions)for(const stage of [5,6,12,13,62])for(const start of [1,4,5]){
  const s=player(f,sunday,false), main=s.data[f==='horde'?'alliance':'horde'];
  main.stage=stage;s.army.stage=start;s.save();
  const allowed=stage>=6 && start<=4;
  assert.equal(!!s.leapSecondaryFaction(),allowed);
  assert.equal(s.army.stage,allowed?stage>=13?9:5:start);
  if(allowed){
    assert(s.army.starterBondGranted);
    const b=game.choices(s)[0];
    for(const id of [...b.ids,b.bonus[0]])assert.equal(s.army.cards[id].shards,15);
  }
  const before=structuredClone(s.data);
  s.refresh();s.leapSecondaryFaction();assert.deepEqual(s.data,before);assert.equal(main.stage,stage);
}
console.log('PASS 4 leap thresholds, collection and reload idempotence');

for(const f of factions)for(const rapid of [false,true])for(const stage of [1,2]){
  const sim=new Sim(player(f),{stage,rapid,seed:48});
  const guards=sim.towers.filter(t=>t.side===1&&t.type==='guard');
  assert.equal(guards.length,2);
  for(const t of guards)assert.equal(t.hp,t.maxHp),assert.equal(t.hp,stage===2?1470:rapid?525:f==='horde'?900:600);
}
const players=['horde','alliance'].map(faction=>army({name:faction,faction,deck:FIRST_BATTLE_DECK[faction]},true));
const match={players,seed:49,rule:'fair',arenaId:'ashenvale',banners:false,sigils:false};
const a=new Lockstep(match),b=new Lockstep(structuredClone(match));
const hashes=[];
for(let tick=0;tick<1200;tick++){
  if(tick%180===0)for(const side of [0,1]){
    const slot=a.sim.queues[side].findIndex((id,k)=>k<4&&game.UNITS[id].elixirCost<=a.sim.elixir[side]);
    if(slot<0)continue;
    const c={tick,side,kind:'deploy',slot,id:a.sim.queues[side][slot],x:4.2,z:side?-6.8:6.8};
    if(!a.apply(c)||!b.apply(c))throw Error('deployment');
  }
  if(!a.advance(tick+1)||!b.advance(tick+1)||a.hash()!==b.hash())throw Error('frame '+tick);
  if((tick+1)%300===0)hashes.push(a.hash());
}
assert.equal(a.log.length,13);
assert.deepEqual(hashes,['1f9171m','ftz556','z191fc','1lj7lp6'],'V48 9ce3238');
console.log('PASS 5 four guard profiles + stage 2 and 1200 fair frames',hashes);

execFileSync(process.execPath,['src/qa/stats-hosts.cjs']);
const sensitive=/(?:-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|(?:ghp_|github_pat_|hf_)[a-zA-Z0-9_]{25,}|(?:password|api[_-]?key|secret)\s*[:=]\s*['"][^'"]{12,}|https?:\/\/[^/\s:@]+:[^/\s@]+@|\b(?:\d{1,3}\.){3}\d{1,3}\b(?!\.))/i;
for(const path of readdirSync('src',{recursive:true}).filter(p=>/\.(?:[cm]?js|ts|css)$/.test(p))){
  const text=readFileSync('src/'+path,'utf8').replaceAll('127.0.0.1','localhost').replaceAll('0.0.0.0','localhost');
  const fixture=['qa/probe-test.cjs','qa/v41-presence.mjs'].includes(path);
  assert(!sensitive.test(fixture?text.replace(/\b192\.0\.2\.[134]\b/g,'example.test'):text),'sensitive pattern in '+path);
}
console.log('PASS 6 stats opt-in/denial and source credential pattern scan');
dailyContract();switchContract();legacyContract();
console.log('PASS 7 dispatch day, v4 round trip, atomic switch and leap');
stageContract();
console.log('PASS 8 five boss gates, Echo, flare windows, eight doctrines and talent curve');
const coverage = await endgameContract(await endgameFixture());
console.log('PASS 9 endgame rotation, rule isolation, first clears, double and ranks',coverage);
await releaseContract(await releaseFixture());
console.log("PASS 10 release hashes, idle wake, cooldown, cross-day, offline and in-flight guards");
await portalContract(await portalFixture());
console.log('PASS 11 v4 transfer, carry, all starters, boss timing and base parity');
assert(process.uptime()<5,'invariant runtime');
console.log('elapsed ms',Math.round(process.uptime()*1000));

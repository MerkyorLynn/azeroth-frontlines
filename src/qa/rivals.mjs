// Offline rotation, save migration and reward invariants. No wall-clock waits.
import {writeFileSync,statSync} from 'node:fs';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const source=(await build({stdin:{contents:`
export {CombatSim} from './src/engine/CombatSim';
export {motionVersion} from './src/data/motionLayout';
export {PlayerStore,memoryStore} from './src/state/PlayerStore';
export {UNITS,FIRST_BATTLE_DECK,RAID_BOSSES} from './src/data/units';
export * from './src/data/rivals';`, resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].text;
const {PlayerStore,memoryStore,CombatSim,motionVersion,UNITS,FIRST_BATTLE_DECK,RAID_BOSSES,DOCTRINES,arenaRival,dailyBounty,TIERS,playerTalents,commandMask,cardMask,healthy,ROLE_POOLS,opponent,campaignIntel}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
for(const d of DOCTRINES)for(const f of ['alliance','horde'])assert(healthy(d[f]),d.name+f);
let day='2026-12-14';
const storage=memoryStore(), fresh=()=>new PlayerStore(()=>day,storage,true);
let store=fresh();
for(const n of [0,1,2,2]){
  assert.equal(store.data.deployTaught,n===2);
  assert.equal(store.data.deployCount,n);
  store.recordDeployment();
  store=fresh();
}
const pairs=new Set();
for(let d=0;d<56;d++){
  day=new Date(Date.UTC(2026,11,14+d)).toISOString().slice(0,10);
  const t=dailyBounty(store);
  pairs.add(t.rule.id+':'+t.rival.id);
  for(const f of ['horde','alliance']){
    store.switchFaction(f);
    const game=new CombatSim(store,{mode:'bounty',tier:2});
    assert.equal(game.bounty.tier,0,'cannot enter a locked tier');
    assert.equal(game.bounty.date,day);
    assert.equal(game.bounty.rule.id,t.rule.id);
    assert.equal(game.doubleAt,t.rule.id==='arcane'?30:60);
    assert.equal(!!game.sigils,t.rule.id==='bridges');
    assert.equal(game.enemy.rival.id,t.rival.id);
    assert.equal(new Set(game.queues[1]).size,8);
    if(t.rule.id==='bridges') assert(game.queues[1].filter(k=>UNITS[k].rarity===5).length>=2);
  }
  day=new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
  assert.equal(dailyBounty(store).rule.id,t.tomorrow.rule.id);
  assert.equal(dailyBounty(store).rival.leader,t.tomorrow.rival.leader);
}
assert.equal(pairs.size,56);
for(const f of ['horde','alliance']){
  store.switchFaction(f);
  store.army.deck=[...FIRST_BATTLE_DECK[f]];
  store.save();
  const styles=new Set(), rosters=new Set();
  for(let n=0;n<8;n++){
    const rival=arenaRival(store);
    const g=new CombatSim(store,{mode:'arena'});
    assert.equal(g.enemy.rival.id,rival.id);
    styles.add(rival.id);rosters.add(g.queues[1].join());
    assert.equal(new Set(g.queues[1]).size,8);
    assert(g.queues[1].every(k=>UNITS[k].faction===g.factions[1]||UNITS[k].isNeutral));
    const r=g.settle(false,'认输');
    store.credit(r);
    store=fresh();
    assert.equal(store.army.ladderRuns,n+1);
  }
  assert.equal(styles.size,8);assert.equal(rosters.size,8);
  for(let stage=1;stage<=30;stage++){
    const g=new CombatSim(store,{stage});
    const enemy=g.enemy;
    assert.equal(!!enemy.rival,stage>=3);
    assert.equal(enemy.counter,stage>=9);
    assert.equal(new Set(g.queues[1]).size,8);
    const nodes=enemy.mask.toString(2).replaceAll('0','').length;
    if(stage<=2){assert.equal(nodes,0);assert.equal(enemy.command,0);}
    else if(stage<5){assert.equal(g.towers[3].maxHp,2181);assert.equal(nodes,1);}
    else if(stage<13){assert(nodes>=1 && nodes<=(stage<=7?1:stage<=10?2:5));assert(enemy.command>0);}
    else{assert(enemy.level>=6);assert.equal(enemy.command,0x3ffff);}
    if(stage===10)assert.equal(enemy.level,4);
  }
}
// Check all campaign bands, arena brackets and bounty tiers against real loadouts.
const count=n=>n.toString(2).replaceAll('0','').length;
const valid=(mask,length,width)=>{
  for(let i=0;i<length;i++)if(i%width && mask & (1<<i))assert(mask & (1<<(i-1)), 'missing prerequisite at '+i);
};
let checks=0;
for(const faction of ['horde','alliance'])for(const [kind,n,cmd] of [
    ['unspent',0,0],['low',2,2],['core',12,0],['legion',0,18],['trained',6,6],['store',12,18]]) {
  const s=new PlayerStore(()=>day,memoryStore(),true);
  s.switchFaction(faction);
  s.army.deck=[...FIRST_BATTLE_DECK[faction]];
  s.army.command=commandMask(cmd);
  s.data.talentPoints=1000;
  s.data.bounties[day]=3;
  for(const id of s.deck)s.army.cards[id].mask=cardMask(kind==='core' && UNITS[id].rarity!==5?0:n);
  const read=playerTalents(s);
  assert.equal(read.playerCoreNodes,kind==='core'?7.5:n);
  assert.equal(read.playerCmdNodes,cmd);
  if(kind==='store')assert.equal(s.affordableTalent,undefined);
  else assert(s.affordableTalent);
  for(const mode of ['campaign','arena','bounty']){
    for(const k of mode==='campaign'?[1,2,3,4,5,7,8,9,10,11,12,13,15,21]:mode==='arena'?[0,300,749,900,1200,2400]:[0,1,2]){
      if(mode==='arena')s.army.rating=k;
      const g=new CombatSim(s,{mode,stage:mode==='campaign'?k:1,tier:mode==='bounty'?k:0});
      const {mask,command}=g.enemy;
      checks++;
      valid(mask,12,4);valid(command,18,6);
      const mn=count(mask),cn=count(command);
      if(mode==='campaign'&&k<=2){assert.equal(mn+cn,0);continue;}
      const early=mode==='campaign'&&k<5;
      const cap=mode==='campaign'?k<=10:mode==='arena'?k<=1200:k<2;
      if(cap){
        assert(mn<=read.playerCoreNodes+3);assert(cn<=cmd+4);
      }
      if(mode==='campaign' && (k===11 || k===12)){
        const delta = k===11 ? 3 : 4;
        assert(mn<=read.playerCoreNodes+delta);
        assert(cn<=cmd+delta+1);
        assert(g.enemy.level >= (k===11 ? 4 : 4.5));
      }
      if(mode==='campaign' ? k<13 : mode==='arena'||k<2){
        if(!read.spring)assert(!(command&(1<<6)));
        if(!read.echo)assert(!(mask&(1<<11)));
      }
      if(kind==='store'){
        assert(mn>=12-(early?2:1) && cn>=18-(early?2:1));
        if(early)assert(mn<12 && cn<18);
        assert(mask&(1<<11));assert(command&(1<<6));
      }
      assert.equal(g.elixir[1],5+Number(!!(command&(1<<6))));
    }
  }
}
console.log('PASS',checks,'talent mirror fixtures and legal prerequisites');
const start=tier=>new CombatSim(store,{mode:'bounty',tier});
for(let tier=0;tier<3;tier++){
  const loss=start(tier).settle(false,'认输');
  assert(!loss.bounty.reward);
  const t=TIERS[tier];
  const g=start(tier);
  const before=store.data.talentPoints;
  const win=g.settle(true);
  assert.equal(win.bounty.stars,tier+1);
  const {reward}=win.bounty;
  assert.equal(reward.red,t.red);assert.equal(reward.cards,t.cards);
  assert.equal(reward.talents,t.talents);assert(win.deck.includes(reward.cardId));
  assert.equal(store.data.talentPoints-before,t.talents+win.rewards.talentPoints);
  const check=store.data.talentPoints;
  store.credit(win);
  assert.equal(store.data.talentPoints,check);
  const redBefore=store.army.cards[reward.redId].shards;
  assert((await store.watchRewardedAd('double',{report:win},async()=>true)).ok);
  assert.equal(store.data.talentPoints,check+win.rewards.talentPoints/2);
  assert.equal(store.army.cards[reward.redId].shards,redBefore+(win.rewards.drops[reward.redId]??0)/2);
  store=fresh();store.switchFaction(store.faction==='horde'?'alliance':'horde');
  assert.equal(dailyBounty(store).stars,tier+1);
  assert(!start(tier).settle(true).bounty.reward,'replay duplicated bonus');
}
day='2027-02-25'; store=fresh();
const crossing=start(0);
day='2027-02-26';
assert.equal(crossing.settle(true).bounty.date,'2027-02-25');
store=fresh();
assert.equal(dailyBounty(store).stars,0);
assert.equal(store.data.bounties['2027-02-25'],1);
assert.equal(start(0).settle(true).bounty.stars,1);
console.log('PASS 56 pairs, 112 daily lineups, 2x8 ladder, 60 campaign plans, 3 grants, replays, rollover and tutorial persistence');
const rosterAudit=[];
const sizes=new Map();
function bytes(key) {
  if(!sizes.has(key))sizes.set(key,['webp','bin'].reduce((n,e)=>n+statSync('public/assets/motion/'+motionVersion(key)+'/'+key+'.'+e).size,0));
  return sizes.get(key);
}
for(const faction of ['alliance','horde']){
  const freshStore=memoryStore();
  const s=new PlayerStore(()=>day,freshStore,true);
  s.switchFaction(faction);s.army.deck=[...FIRST_BATTLE_DECK[faction]];
  s.save();
  const foe=faction==='alliance'?'horde':'alliance';
  const pool=ROLE_POOLS[foe];
  assert.equal(Object.keys(pool).length,6);
  assert.equal(new Set(Object.values(pool).flat()).size,55);
  const seen=new Set(), rows=[],campaign=new Set(),ladder=new Set();
  let costMin=100,costMax=0;
  for(let seed=0;seed<4096;seed++){
    for(const mode of ['campaign','arena','boss_raid','practice','bounty']){
      const stage=1+seed%30;
      s.army.ladderRuns=seed%8;
      s.army.rating=seed%1801;
      const daily=mode==='bounty'?dailyBounty(s):undefined;
      const enemy=daily?.faction??foe;
      const plan=opponent(s,mode,stage,enemy,0,daily,seed);
      const {deck,rival}=plan;
      assert(healthy(deck),JSON.stringify({seed,stage,mode,faction,deck}));
      assert(deck.every(k=>UNITS[k].faction===enemy||UNITS[k].isNeutral));
      const cost=deck.reduce((x,id)=>x+UNITS[id].elixirCost,0);
      costMin=Math.min(costMin,cost);costMax=Math.max(costMax,cost);
      if(rival)assert(deck.includes(rival.leader),'leader missing');
      if(mode==='arena'){
        for(const k of deck)ladder.add(k);
        const lead=UNITS[deck[DOCTRINES[rival.id].open]];
        const fits=[pool.dive.includes(lead.id),lead.roleClass==='tank' && lead.elixirCost>=4,lead.healerFollow,
          lead.elixirCost<=3,deck.filter(k=>UNITS[k].rarity===5).length===2,lead.isFlying,lead.buildingOnly,
          lead.elixirCost<=3 && !lead.isFlying];
        if(faction==='alliance' && !s.army.ladderRuns && s.army.rating<150 && stage===1){
          // Same doctrine after a full rotation, without the first-match grace.
          s.army.ladderRuns=DOCTRINES.length;
          const veteran=opponent(s,mode,stage,enemy,0,daily,seed);
          s.army.ladderRuns=0;
          assert.deepEqual([...veteran.deck].sort(),[...deck].sort());
          assert.equal(rival.id,0);
          assert(pool.dive.includes(veteran.deck[DOCTRINES[rival.id].open]));
          const scout=unit=>unit.elixirCost<=3&&!unit.isFlying&&!unit.assassinDash&&!unit.buildingOnly&&!unit.chargeTrait;
          if(deck.some(id=>scout(UNITS[id])))assert(scout(lead));
          else assert(fits[rival.id]);
        }else assert(fits[rival.id],JSON.stringify({seed,rival,deck}));
      }
      if(mode==='campaign'){
        for(const k of deck)campaign.add(k);
        const red=deck.filter(k=>UNITS[k].rarity===5).length;
        if(stage<=8) {
          assert(red<=(stage<=4?0:1));
          assert(deck.filter(k=>UNITS[k].rarity===4).length<=1);
        } else if(stage<=10) {assert.equal(red,2);assert(rival.warning.includes('双红压阵'));}
        if(stage===11){
          const k=foe==='horde'?151:251;
          assert([k,k+1,k+2,k+3].every(id=>deck.includes(id)));
          assert.equal(rival.leader,k);
        }
        if(stage===12){assert.equal(red,3);assert.equal(rival.name,'六神终考');}
        if(stage>=9){
          assert(deck.some(k=>pool.dive.includes(k)),'no answer to backline');
          assert(deck.some(k=>pool.caster.includes(k)),'no answer to heavy');
        }
      }
      if(mode==='boss_raid'||mode==='campaign'&&stage%5===0){
        assert.equal(deck[2],RAID_BOSSES[faction][Math.max(0,Math.floor(stage/5)-1)%6]);
        assert.equal(rival.leader,deck[2]);
      }
      if(seed<64){
        const actual=new CombatSim(s,{mode,stage,seed});
        assert.deepEqual(actual.queues[1],deck);
        assert.deepEqual(actual.queues[1],new CombatSim(s,{mode,stage,seed}).queues[1]);
      }
    }
  }
  const worst=[0,0],fixedStage=new Set();
  for(let seed=0;seed<4096;seed++){
    for(const k of opponent(s,'campaign',8,foe,0,undefined,seed).deck)fixedStage.add(k);
    const foeDeck=opponent(s,'campaign',1,foe,0,undefined,seed).deck;
    const ids=new Set([...s.deck,...foeDeck]);
    if(ids.has(244))ids.add(901);
    if(ids.has(136)||ids.has(144))ids.add(902);
    for(const epoch of [0,1]){
      const size=[...ids].reduce((n,k)=>n+bytes(epoch && UNITS[k]?.rarity===5?k+1000:k),0);
      worst[epoch]=Math.max(worst[epoch],size);
      assert(size<3500000);
    }
  }
  console.log(faction,'4096 starting hands, largest bytes',worst);
  const history=[],styles=new Set(),warnings=new Set(),sameStage=new Set();
  for(let i=0;i<512;i++){
    const preview=campaignIntel(s,11);
    const g=new CombatSim(s,{stage:11});
    assert.deepEqual(g.enemy.rival,preview);
    const replay=new CombatSim(s,{stage:11,seed:g.matchVariant});
    assert.deepEqual(replay.enemy,g.enemy);
    assert.deepEqual(replay.queues[1],g.queues[1]);
    const signature=g.queues[1].slice().sort().join();
    assert(!history.slice(-8).includes(signature));
    history.push(signature);seen.add(signature);
    styles.add(preview.name);warnings.add(preview.warning);
    for(const k of g.enemy.deck)sameStage.add(k);
    rows.push(g.queues[1]);
  }
  assert.equal(new PlayerStore(()=>day,freshStore,true).data.matchVariant,512);
  console.log(faction,'distinct 512 rematches',seen.size,'campaign / arena coverage',campaign.size,ladder.size,'cost',costMin,costMax);
  console.log('stage 11',styles.size,'formations',warnings.size,'warnings',sameStage.size,'cards');
  assert(styles.size>=4 && warnings.size>=8);
  assert(seen.size>300);
  assert.equal(campaign.size,55);
  assert.equal(ladder.size,55);
  assert(fixedStage.size>=12 && fixedStage.size<24);assert(!fixedStage.has(144) && !fixedStage.has(145));
  rosterAudit.push({faction,worst,total:4096*5,distinct:seen.size,stage8:[...fixedStage].sort(),styles:[...styles],warnings:[...warnings],sameStage:[...sameStage].sort(),campaign:[...campaign].sort(),arena:[...ladder].sort(),costMin,costMax,examples:rows.slice(0,8)});
}
if(process.env.AF_ROSTER_OUT)writeFileSync(process.env.AF_ROSTER_OUT,JSON.stringify(rosterAudit,null,2));

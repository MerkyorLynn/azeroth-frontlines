// Compare the actual UI plan with the opponent at the very same seed.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const code=(await build({stdin:{contents:`
export { PlayerStore, memoryStore } from './src/state/PlayerStore';
export { CombatSim } from './src/engine/CombatSim';
export { BONDS } from './src/data/bonds';
export { bondStage, bondPlan, applyBond, undoBond, allowedBond } from './src/ui/BondLineup';
export { healthy, opponent, campaignIntel } from './src/data/rivals';
export { UNITS, FIRST_BATTLE_DECK, RAID_BOSSES, opposite } from './src/data/units';`,
  resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].text;
const {PlayerStore,memoryStore,CombatSim,BONDS,bondStage,bondPlan,applyBond,undoBond,allowedBond,healthy,
  opponent,campaignIntel,UNITS,FIRST_BATTLE_DECK,RAID_BOSSES,opposite}=
  await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
let unchanged=0, twins=0, changed=0;
for (const f of ['alliance','horde']) {
  const store = new PlayerStore(()=>'2026-12-14',memoryStore(),true);
  store.switchFaction(f);
  const start=FIRST_BATTLE_DECK[f].slice(), foe=opposite(f);
  store.army.deck=start.slice();
  const slots=f==='alliance'?[0,1,2,6,9]:[3,5,4,7,8];
  for(const [i,key] of slots.entries()){
    const plan=bondPlan(store,i), b=BONDS[key];
    assert(healthy(plan));
    assert([...b.ids,b.bonus[0]].every(id=>plan.includes(id)));
    assert.equal(b.stage,i===4?11:5+i);
    assert(applyBond(store,i));assert.deepEqual(store.deck,plan);
    assert(undoBond(store));assert.deepEqual(store.deck,start);
    assert(!undoBond(store));
  }
  for(const stage of [1,2,3,4,5,6,7,8,9,10,11,12,13]){
    for(const victory of [true,false]) {
      assert.equal(bondStage({mode:'campaign',stageNumber:stage,victory}),stage+Number(victory));
      assert.equal(bondStage({mode:'arena',stageNumber:stage,victory}),0);
    }
    const allowed = stage>=1&&stage<=4?[0,1,2,3]:stage===11?[4]:stage>=12?[0,1,2,3,4]:stage===9||stage===10?[0,1,2,3]:stage>=5&&stage<=8?[stage-5]:[];
    for(let i=-1;i<=5;i++)assert.equal(allowedBond(stage,i),allowed.includes(i));
    assert.equal(allowedBond(stage),allowed.length>0);
    if(stage<=4||stage===13)continue;
    if(stage===11||stage===12){
      const trial=campaignIntel(store,stage);
      assert.deepEqual(new CombatSim(store,{stage,ai:false}).enemy.rival,trial);
      assert.equal(trial.leader,foe==='horde'?151:251);
      continue;
    }
    const info=campaignIntel(store,stage);
    assert.deepEqual(new CombatSim(store,{stage,ai:false}).enemy.rival,info);
    if(stage%5===0){
      const game=new CombatSim(store,{stage,seed:42,bossId:144});
      assert.equal(game.bossId,RAID_BOSSES[f][stage/5-1]);
      if(stage===5) {
        assert(!game.fireSkyArrow(1));
        game.elapsed=18;
        game.elixir[1]=UNITS[game.bossId].elixirCost;
        assert(game.deploy(2,4.2,-6,1));
        assert(!game.fireSkyArrow(1));
        game.elapsed=52;
      } else {
        assert.equal(game.skyArrowWait,28);
        assert(!game.fireSkyArrow());
        game.elapsed=28;
      }
      for(const side of [0,1]){assert(game.fireSkyArrow(side));assert(!game.fireSkyArrow(side));}
      store.credit(game.settle(true));
    }
    const variants = new Set();
    const guided=slots.map((_,i)=>bondPlan(store,i));
    for(let seed=0;seed<2048;seed++){
      store.army.deck=start.slice();
      const deal=()=>opponent(store,'campaign',stage,foe,0,undefined,seed);
      const a=deal();
      const units=a.deck.map(id=>UNITS[id]);
      assert(healthy(a.deck)&&a.deck.includes(a.rival.leader));
      assert.equal(a.counter,stage>=9);
      assert.equal(units.filter(u=>u.rarity===5).length,stage<9?1:2);
      if(stage%5===0)assert.equal(a.deck[2],RAID_BOSSES[f][stage/5-1]);
      variants.add(a.deck.slice().sort().join());
      if(stage===5)assert(units.some(u=>u.roleClass==='tank')&&units.some(u=>u.healerFollow)&&units.some(u=>u.attackType==='pierce'));
      if(stage===6)assert(units.filter(u=>u.roleClass==='tank'&&u.armorType==='heavy').length>=2&&
          units.some(u=>u.artillery)&&!units.some(u=>u.assassinDash));
      if(stage===7)assert(units.some(u=>u.chargeTrait)&&units.some(u=>u.assassinDash)&&units.filter(u=>u.elixirCost<=3).length>=4);
      if(stage===8)assert(units.filter(u=>u.isFlying).length>=2&&units.some(u=>u.attackRange>=6&&u.artillery));
      store.army.deck=guided[seed%4].slice();
      const b=deal();
      if(stage<=8) {
        assert.deepEqual(a.deck,b.deck);
        assert.deepEqual(a.rival,b.rival);
        unchanged++;
      } else {
        twins++;
        if(a.deck.join()!==b.deck.join())changed++;
      }
    }
    store.army.deck=start.slice();
    assert(variants.size>=12);
    console.log(f,stage,info.name,info.warning,variants.size);
  }
}
assert(changed>0);
console.log('PASS paired tutorial seeds',unchanged,'two-red exams',twins,'adaptive changes',changed);

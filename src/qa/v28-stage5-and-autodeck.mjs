// No DOM, network or persistent storage. Reproduce the funded 18 s decision
// at three tick rates and check both orders independently of win-rate sampling.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const code = (await build({stdin:{contents:`
  export {PlayerStore,memoryStore} from './src/state/PlayerStore';
  export {deckPlans,bondPlan,choices} from './src/state/DeckPlanner';
  export {CombatSim} from './src/engine/CombatSim';
  export {healthy} from './src/data/rivals';
  export {FIRST_BATTLE_DECK,UNITS} from './src/data/units';`,
  resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].text;
const {PlayerStore,memoryStore,deckPlans,bondPlan,choices,CombatSim,healthy,FIRST_BATTLE_DECK,UNITS} =
  await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
function setup(f,stage) {
  const s = new PlayerStore(()=>'2026-12-15',memoryStore(),true);
  s.switchFaction(f);
  s.data.firstStep = 'done';
  s.army.stage = stage;
  s.army.deck = FIRST_BATTLE_DECK[f].slice();
  return s;
}
const label = d => d.slice().sort((a,b)=>a-b).join();
let rotations=0, timers=0;
for (const f of ['horde','alliance']) {
  for (let stage=1;stage<=4;stage++) {
    const s=setup(f,stage);
    for(let i=0;i<6;i++) {
      const expected = bondPlan(s,i%4);
      if(!i) assert.deepEqual(s.recommendedDeck(),expected);
      s.autoDeck();
      assert.deepEqual(s.deck,expected);
    }
  }
  for (const stage of [5,6,7,8,9,10,11,12,15,30]) {
    const s=setup(f,stage);
    const best=choices(s)[2];
    for(const id of best.ids)s.army.cards[id].level=13;
    const expected=stage<9?stage:stage===11||stage===12?11:7;
    const count=stage<=10?4:5;
    const initial=s.recommendedDeck();
    assert.deepEqual(initial,bondPlan(s,expected===11?4:expected-5));
    const sets=new Set(),names=new Set();
    for(let i=0;i<=count;i++) {
      const picked=s.autoDeck();
      assert(healthy(s.deck) && s.deck.every(id=>s.army.cards[id]?.owned));
      if(!i)assert.deepEqual(s.deck,initial);
      if(i<count) {
        assert(picked.bond.ids.every(id=>s.deck.includes(id)));
        names.add(picked.bond.name);
      } else {
        assert(!picked.bond);
        assert.equal(s.deck.filter(id=>UNITS[id].rarity===5).length,2);
        assert(s.deck.some(id=>best.ids.includes(id)));
      }
      sets.add(label(s.deck));
      rotations++;
    }
    assert.equal(sets.size,count+1);
    assert.equal(names.size,count);
    s.autoDeck();
    assert.deepEqual(s.deck,initial);
    s.army.deck=bondPlan(s,expected === 8 ? 1 : 3);
    s.autoDeck();assert.deepEqual(s.deck,initial);
    s.army.stage=expected === 6 ? 5 : 6;
    s.autoDeck();assert.deepEqual(s.deck,bondPlan(s,s.army.stage-5));
    s.data.firstStep='deck';s.autoDeck();
    assert.deepEqual(s.deck,FIRST_BATTLE_DECK[f]);
  }
  const paired=setup(f,5);
  paired.autoDeck();
  const lesson=new CombatSim(paired,{stage:5,seed:0,ai:false});
  const [a,b]=choices(paired)[0].ids;
  lesson.elapsed=10;
  lesson.spawn(0,a,4,3);
  assert.equal(lesson.enemyFlareLockUntil,0);
  const partner=lesson.spawn(0,b,4,4);
  assert.equal(lesson.enemyFlareLockUntil,82);
  lesson.elapsed=18;
  lesson.elixir[1]=10;
  lesson.think();
  assert.equal(lesson.enemyFlareLockUntil,82);
  partner.hp=0;
  lesson.refreshBond(partner);
  lesson.elapsed=50;
  lesson.spawn(0,b,4,4);
  assert.equal(lesson.enemyFlareLockUntil,82);
  lesson.elapsed=81.99;
  assert(!lesson.fireSkyArrow(1));
  lesson.elapsed=82;
  assert(lesson.fireSkyArrow(1));
  assert(!lesson.fireSkyArrow(1));

  const s=setup(f,5);
  const trained=f==='horde'?107:208;
  s.army.cards[trained].level=15;
  assert(s.recommendedDeck().includes(trained));
  s.army.cards[trained].owned=false;
  s.army.cards[choices(s)[0].ids[1]].owned=false;
  const available=deckPlans(s);
  assert.equal(available.length,4);
  assert(available.every(p=>healthy(p.deck) && p.deck.every(id=>s.army.cards[id].owned)));
  for(const stage of [5,10]) for(const hz of [30,60,120]) for(const max of [false,true]) {
    const st=setup(f,stage);
    if(max) {
      for(const id of st.deck)st.army.cards[id].mask=4095;
      st.army.command=262143;
    }
    const make=()=>new CombatSim(st,{mode:'campaign',stage,seed:0,ai:false});
    const g=make();
    assert.equal(!!(g.enemy.mask & (1<<11)),max);
    const events=[];
    g.onMetric=(k,id,side)=>{if(side && (k==='boss_spawn'||k==='item'))events.push([k,g.elapsed]);};
    g.elixir[1]=10;
    g.towers[3].hp=g.towers[3].maxHp*.54;
    g.keeps[1].hp=g.keeps[1].maxHp*.32;
    g.elapsed=18;
    // An explicitly triggered arrow goes first in the stage 10 stress case.
    // At stage 5 even the cast API must not bypass the 14 s protection.
    const bossFirst=stage===5;
    assert.equal(g.fireSkyArrow(1),!bossFirst);
    g.think();
    assert.equal(events.length,1);
    assert.equal(events[0][0],bossFirst?'boss_spawn':'item');
    for(let i=1;i<=15*hz;i++) {
      g.elapsed=18+i/hz;
      g.think();
      if(i/hz < (bossFirst?14:6.5)) assert.equal(events.length,1);
    }
    assert.equal(events.length,2);
    assert(events[1][1]-events[0][1] >= (bossFirst?14:6.5));
    assert(g.spent[1]>=UNITS[g.bossId].elixirCost && !g.fireSkyArrow(1));
    const other=make();
    other.elapsed=18;
    other.elixir[1]=10;
    other.think();
    assert.equal(other.bossSpawnAt,18);
    other.elapsed=24.49;
    assert(!other.fireSkyArrow(1));
    if(stage===5) {
      other.elapsed=31.99;
      other.keeps[1].hp=1;
      assert(!other.bossFlareReady());
      other.elapsed=32;
      assert(other.bossFlareReady());
      other.keeps[1].hp=other.keeps[1].maxHp;
      assert(!other.bossFlareReady());
      other.towers[4].hp=other.towers[4].maxHp*.549;
      assert(other.bossFlareReady());
      other.towers[4].hp=other.towers[4].maxHp;
      other.elapsed=52;
      assert(other.bossFlareReady());
    }
    timers++;
  }
}
console.log('PASS', {rotations,timers});

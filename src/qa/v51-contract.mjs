import assert from 'node:assert/strict';
import {game,player} from './v49-fixture.mjs';

export function veteran(f,stage,slot=0) {
  const s=player(f);
  s.army.stage=stage;
  s.army.deck=game.bondPlan(s,slot);
  const core=f==='horde'?136:244;
  const trained=[core,...s.deck.filter(id=>id!==core).slice(0,3)];
  for(const id of s.deck)Object.assign(s.army.cards[id],{
    level:trained.includes(id)?9:8, mask:id===core?0xfff:0,
  });
  s.army.command=0x3ffff;
  s.data.arrowTaught=true;
  s.save();
  const t=game.playerTalents(s);
  assert.deepEqual([t.playerCoreNodes,t.echoCards,t.playerCmdNodes],[3.75,1,18]);
  return s;
}

export function stageContract(Sim=game.Sim) {
  for(const f of ['alliance','horde']){
    const store=veteran(f,20);
    const curve={};
    for(let stage=13;stage<=25;stage++) {
      const {enemy}=new Sim(store,{stage,seed:51});
      curve[stage]=enemy.mask.toString(2).replaceAll('0','').length;
      assert(!(enemy.mask&2048),'M3 single Echo mirrored at '+stage);
      if(stage===20)assert(curve[20]-curve[19]<=2,'M1 talent cliff '+curve[19]+' -> '+curve[20]);
      if(stage>20)assert(curve[stage]>=curve[stage-1] && curve[stage]-curve[stage-1]<=2);
    }
    assert.deepEqual(Object.values(curve),[3,3,3,3,3,3,3,5,6,7,8,9,9]);
    for(const seed of [0,1,7,51,173]){
      for(let stage=13;stage<=20;stage++){
        const {deck,rival}=new Sim(store,{stage,seed}).enemy;
        const u=deck.map(id=>game.UNITS[id]);
        assert.equal(rival.id,stage-13);
        assert(game.healthy(deck) && u.every(x=>x.isNeutral || x.faction!==f));
        assert.equal(u.filter(x=>x.rarity===5).length,2);
        const red=f==='horde'?244:136;
        assert([
          deck.includes(red), u.some(x=>x.roleClass==='tank'&&x.elixirCost>=4),
          u.some(x=>x.healerFollow), u.some(x=>x.elixirCost<=3),
          deck.includes(144)&&deck.includes(red), u.some(x=>x.isFlying),
          deck.includes(f==='horde'?246:150), deck.includes(145),
        ][rival.id],rival.name+' '+deck);
      }
      // On the 60th stage the scheduled boss also fills the healer slot.
      const late=new Sim(store,{stage:60,seed});
      assert.equal(new Set(late.enemy.deck).size,8);
      assert.equal(late.enemy.deck[2],late.bossId);
      assert(late.enemy.deck.includes(145));
      for(const stage of [5,10,15,20,25]){
        const sim=new Sim(store,{stage,seed});
        assert.equal(sim.enemy.deck[2],sim.bossId);
        if(stage===20){
          assert.equal(sim.enemy.deck[1],145);
          assert.equal(sim.enemy.deck[3],f==='horde'?206:104);
        }
        sim.deploy(0,4.2,2.5);
        while(!sim.result && sim.elapsed<18) {
          assert.equal(sim.bossSpawnAt,undefined,'M2 premature boss '+stage);
          sim.tick(1/30);
        }
        assert(!(sim.bossSpawnAt<18),'M2 premature boss '+stage);
        while(!sim.result && sim.elapsed<34 && sim.bossSpawnAt===undefined)sim.tick(1/30);
        assert(sim.bossSpawnAt>=18,'boss never appeared '+stage);
      }
    }
    for(const mode of ['campaign','boss_raid']){
      const sim=new Sim(store,{stage:20,mode,seed:51});
      sim.elixir[1]=10;
      sim.elapsed=17.999;
      assert(!sim.deploy(2,4.2,-5,1),'M2 paid boss escaped reserve');
      assert.equal(sim.elixir[1],10);
      sim.elapsed=18;
      assert(sim.deploy(2,4.2,-5,1));
      assert.equal(sim.supportGap,3.5);
      if(mode!=='campaign')continue;
      sim.elapsed=29.999;
      sim.keeps[1].hp=sim.keeps[1].maxHp*.55;
      assert(!sim.fireSkyArrow(1));
      sim.elapsed=30;
      assert(sim.bossFlareReady());
      sim.keeps[1].hp=sim.keeps[1].maxHp;
      assert(!sim.bossFlareReady());
      sim.towers[3].hp*=.54;
      assert(sim.bossFlareReady());
      sim.towers[3].hp=sim.towers[3].maxHp;
      sim.elapsed=63.999;
      assert(!sim.fireSkyArrow(1));
      sim.elapsed=64;
      assert(sim.fireSkyArrow(1));
    }
    // Independent unlocks: a second Echo below the average threshold,
    // a trained team with just one Echo, and the legendary bounty exception.
    const second=store.deck.find(id=>!store.mask(id));
    store.army.cards[second].mask=0xf00;
    const dual=game.playerTalents(store);
    assert(dual.echoCards===2 && dual.playerCoreNodes<7.5);
    assert(new Sim(store,{stage:20,seed:51}).enemy.mask&2048);
    for(const id of store.deck)if(store.mask(id)!==4095)store.army.cards[id].mask=255;
    const high=game.playerTalents(store);
    assert(high.echoCards===1 && high.playerCoreNodes>=7.5);
    assert(new Sim(store,{stage:20,seed:51}).enemy.mask&2048);
    for(const id of store.deck)store.army.cards[id].mask=0;
    store.data.bounties[store.bountyDate()]=2;
    for(const tier of [0,1,2])assert.equal(!!(new Sim(store,{mode:'bounty',tier,seed:51}).enemy.mask&2048),tier===2);
    for(const id of store.deck)store.army.cards[id].mask=0xfff;
    const trained=new Sim(store,{stage:21,seed:51});
    assert.equal(trained.enemy.mask,0xfff);
    const echo=new Sim(store,{stage:20,seed:51});
    echo.elixir[1]=10;echo.elapsed=18;
    assert(echo.deploy(2,4.2,-5,1));
    echo.elapsed=47.999;assert(!echo.fireSkyArrow(1));
    echo.elapsed=48;assert(echo.fireSkyArrow(1));
  }
}

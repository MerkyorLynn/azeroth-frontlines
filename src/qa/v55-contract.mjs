import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';

export async function v55Fixture(mutation) {
  let hits = 0;
  const {outputFiles} = await build({
    stdin:{resolveDir:process.cwd(),contents:`
      export {CombatSim,SoloCombatSim} from './src/engine/CombatSim';
      export {army,Lockstep} from './src/engine/PvpMatch';
      export {PlayerStore,memoryStore,KEY,dutyLoanStore,warbandFloor} from './src/state/PlayerStore';
      export {duty,dutyDeck,order} from './src/data/veteran';
      export {cardMask,commandMask} from './src/data/rivals';
      export {UNITS,FIRST_BATTLE_DECK} from './src/data/units';
      export {combatStats,strongholdStats,countLit} from './src/data/talents';`},
    bundle:true, write:false, platform:'node', format:'esm',
    plugins:mutation ? [{name:'v55-mutant',setup(api) {
      api.onLoad({filter:/\/(CombatSim|PlayerStore)\.ts$/},({path})=>{
        if (!path.endsWith('/'+mutation.file)) return;
        const source = readFileSync(path,'utf8');
        assert.equal(source.split(mutation.from).length,2,mutation.id+' must match exactly once');
        hits++;
        return {contents:source.replace(mutation.from,mutation.to),loader:'ts'};
      });
    }}] : [],
  });
  if (mutation) assert.equal(hits,1);
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
}

export function lockstepHashes(game) {
  const {army, FIRST_BATTLE_DECK, Lockstep} = game;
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
  return hashes;
}

function overtime({CombatSim, SoloCombatSim, PlayerStore, memoryStore}) {
  const ratio = '加时结束 · 塔防完好率判定', raw = '加时结束 · 塔群剩余生命判定';
  const fresh = [1,1,1];
  function finish(Sim, home, away, hz, stage=15) {
    const store = new PlayerStore(()=>'2026-12-21',memoryStore());
    const sim = new Sim(store,{mode:'campaign',stage,ai:false,seed:55});
    for (const [side,values] of [home,away].entries()) {
      const towers = sim.towers.filter(t=>t.side===side);
      assert.equal(towers.length,3);
      towers.forEach((t,i)=>{ t.hp = values[i] === 'last' ? 1 : t.maxHp*values[i]; });
      sim.crowns[1-side] = values.filter(v=>!v).length;
    }
    assert(sim.towers[3].maxHp > sim.towers[0].maxHp);
    sim.elapsed = 120-1/hz;
    sim.tick(1/hz);
    assert(sim.overtime && !sim.result);
    sim.elapsed = 180-1/hz;
    sim.tick(1/hz);
    assert.equal(sim.result.durationSec,180);
    assert.equal(sim.settle(!sim.result.victory),sim.result);
    return [sim.result.victory,sim.result.reason];
  }
  for (const hz of [30,60,120]) {
    const solo = (home,away,stage)=>finish(SoloCombatSim,home,away,hz,stage);
    const last = ['last',1,1];
    assert.deepEqual(solo(fresh,last),[true,ratio],'M1 boss 0-0 at one enemy HP');
    assert.deepEqual(finish(CombatSim,fresh,last,hz),[false,raw],'M3 raw boss 0-0');
    assert.deepEqual(finish(CombatSim,fresh,fresh,hz),[false,raw]);
    assert.deepEqual(solo(fresh,fresh),[false,'平局']);
    assert.deepEqual(solo([0,.85,1],[0,.42,1],16),[true,ratio]);
    assert.deepEqual(solo([0,.42,1],[0,.85,1]),[false,ratio]);
    assert.deepEqual(solo([0,1,1],[0,1,1]),[false,'平局']);
    // Closer to the next crown outweighs higher total health.
    assert.deepEqual(solo([.65,.65,.65],[.42,1,1]),[true,ratio]);
    assert.deepEqual(solo([.42,1,1],[.65,.65,.65]),[false,ratio]);
    // Equal minima and equal unweighted means. The king carries more weight.
    assert.deepEqual(solo([.4,.6,1],[.4,1,.6]),[true,ratio]);
    assert.deepEqual(solo([.4000005,1,.6],[.4,.6,1]),[false,ratio]);
    assert.deepEqual(solo([.5,.5,.5],[.5000005,.5000005,.5000005]),[false,'平局']);
  }
}

const factions = ['horde','alliance'];
export const week = Array.from({length:7},(_,i)=>'2026-12-'+(21+i));
const progression = data => factions.map(f=>({
  deck:data[f].deck.slice(), command:data[f].command,
  cards:Object.entries(data[f].cards).map(([id,c])=>[id,c.level,c.legacyFloor,c.mask]),
}));

function legal(mask, length, width) {
  assert.equal(mask >>> length,0);
  for (let i=0;i<length;i++) if (i%width && mask & (1<<i)) assert(mask & (1<<(i-1)),'missing prerequisite '+i);
}

function loans(api) {
  const {PlayerStore,memoryStore,KEY,UNITS,CombatSim,SoloCombatSim,duty,dutyDeck,dutyLoanStore,
    order,warbandFloor,cardMask,commandMask,strongholdStats,combatStats,countLit} = api;
  for (const date of week) for (const start of factions) for (const id of duty(date)) {
    const storage = memoryStore(), s = new PlayerStore(()=>date,storage);
    Object.assign(s.data,{faction:start,firstStep:'done',factionChosen:true});
    const {faction} = order(id,start), deck = dutyDeck(id,faction);
    // Train only the starting army. Leave the other faction's starter deck untouched.
    s.army.stage = 21;
    s.army.deck = Object.keys(s.army.cards).map(Number).filter(k=>!deck.includes(k) && !UNITS[k].isNeutral).slice(0,8);
    s.army.command = commandMask(9);
    for (const k of s.deck) Object.assign(s.army.cards[k],{level:8,legacyFloor:8.25,mask:cardMask(7)});
    if (faction !== start) s.data[faction].command = 1;
    s.data[faction].cards[id].mask = 1<<8;
    s.save();
    const before = progression(s.data);
    const unchanged = () => {
      assert.deepEqual(progression(s.data),before,'M2 saved decks and upgrades');
      assert.deepEqual(progression(JSON.parse(storage.get(KEY))),before,'persistent upgrades');
    };
    assert.deepEqual(warbandFloor(s),{floorLevel:8,floorPower:8.25,floorCore:7,floorCmd:9});
    if (start !== faction) assert.equal(dutyLoanStore(s,id),undefined);
    assert.deepEqual(s.prepareDutyLoan(id,date),{id,faction,deck});
    unchanged();
    const opts = {mode:'bounty',stage:1,dutyId:id,seed:55};
    assert.deepEqual(new CombatSim(s,opts).deck,s.deck);
    assert(!new SoloCombatSim(s,{...opts,mode:'campaign'}).dutyLoan);
    const sim = new SoloCombatSim(s,opts);
    assert(sim.dutyLoan && sim.store!==s);
    assert.deepEqual(sim.deck,deck);
    const view = sim.store, {data,army} = view, {cards} = army;
    const command = start===faction ? commandMask(9) : commandMask(8)|1;
    assert.equal(view.mask(0),command);
    assert.equal(army.command,command);
    legal(command,18,6);
    const forts = strongholdStats(8.25,7,command);
    for (const t of sim.towers.filter(t=>!t.side)) assert.equal(t.maxHp,forts[t.type].hp);
    view.deck.reverse();
    army.deck.pop();
    assert.deepEqual(view.deck,deck);
    assert.deepEqual(data[faction].deck,deck);
    const arrows = s.data.skyArrowCount;
    assert(view.consumeArrow());
    assert.equal(data.skyArrowCount,arrows-1);
    assert(data.arrowTaught);
    assert.equal(data.origins,s.data.origins);
    view.recordDeployment();
    view.takeVariant(sim.enemy.deck);
    unchanged();
    for (const k of deck) {
      const mask = k===id ? cardMask(6)|(1<<8) : cardMask(7);
      assert.equal(view.level(k),8);
      assert.equal(view.powerLevel(k),8.25);
      assert.equal(view.mask(k),mask);
      assert.deepEqual(cards[k],{...s.army.cards[k],level:8,legacyFloor:8.25,mask});
      legal(mask,12,4);
      const unit = sim.spawn(0,k,4.2,6);
      const stats = combatStats(UNITS[k],8.25,mask,command);
      assert.deepEqual(view.stats(k),stats);
      const bonus = unit.bondActive ? {雷霆血蹄:1.18, 血契兄弟:1.14, 邪能之血:1.12}[unit.bond.name] : 1;
      assert.deepEqual([unit.level,unit.mask,unit.command,unit.maxHp,unit.atk],
        [8.25,mask,command,stats.finalHp*(bonus ?? 1),stats.finalAtk]);
    }
    const r = sim.settle(true);
    assert.deepEqual(r.deck,deck);
    assert.equal(r.bounty.reward.redId,id);
    assert.equal(!!r.bounty.sundayBonus,date===week[6]);
    assert.equal(data.bounties[date],1);
    assert.equal(data.history[0].matchId,r.matchId);
    unchanged();
    const receipt = storage.get(KEY);
    view.credit(r);
    assert.equal(storage.get(KEY),receipt);
    s.refresh();
    assert.equal(data.history,s.data.history);
    assert.equal(data.bounties,s.data.bounties);
    assert.equal(cards[id].shards,s.army.cards[id].shards);
    assert.equal(cards[id].level,8);
    assert.deepEqual(army.deck,deck);
    view.save();
    view.refresh();
    unchanged();
    assert.deepEqual(new SoloCombatSim(s,{stage:s.army.stage,seed:55}).deck,before[factions.indexOf(faction)].deck);
  }

  const s = new PlayerStore(()=>week[1],memoryStore(),false);
  s.data.faction = 'horde';
  const deck = dutyDeck(244,'alliance');
  const army = s.data.alliance;
  for (const id of deck) army.cards[id].owned = true;
  assert(!s.canSwitch);
  assert.equal(s.prepareDutyLoan(244,week[1]),undefined);
  s.data.firstStep = 'done';
  army.cards[244].owned = false;
  assert.equal(s.prepareDutyLoan(244,week[1]),undefined);
  assert.equal(s.faction,'horde');
  army.cards[244].owned = true;
  assert.equal(s.prepareDutyLoan(244,week[0]),undefined);
  assert.equal(s.prepareDutyLoan(136,week[1]),undefined);
  for (const [i,k] of s.deck.entries()) Object.assign(s.army.cards[k],{level:i<4?7:8,mask:cardMask(i<2?12:4)});
  assert.deepEqual(warbandFloor(s),{floorLevel:8,floorPower:7.5,floorCore:9,floorCmd:0});
  for (const k of s.deck) s.army.cards[k].mask = cardMask(12);
  s.army.command = commandMask(18);
  Object.assign(army.cards[244],{level:10,mask:cardMask(12)});
  s.save();
  assert(s.prepareDutyLoan(244,week[1]));
  const view = dutyLoanStore(s,244);
  assert.equal(countLit(view.mask(0)),18);
  assert.equal(view.level(244),10);
  assert.equal(view.mask(244),4095);
  assert.equal(view.mask(deck[0]),2047);
  assert.equal(dutyLoanStore(s,136),undefined);
  army.cards[244].owned = false;
  assert.equal(dutyLoanStore(s,244),undefined);
  assert(!new SoloCombatSim(s,{mode:'bounty',dutyId:244}).dutyLoan);
}

function rollover({PlayerStore,memoryStore,KEY,dutyDeck,dutyLoanStore,SoloCombatSim}) {
  const sunday = week[6], monday = '2026-12-28';
  for (const unlockAll of [true,false]) {
    let date = sunday;
    const storage = memoryStore(), s = new PlayerStore(()=>date,storage,unlockAll);
    Object.assign(s.data,{faction:'horde',factionChosen:true,firstStep:'done'});
    for (const k of dutyDeck(251,'alliance')) s.data.alliance.cards[k].owned = true;
    for (const k of s.deck) s.army.cards[k].level = 8;
    s.save();
    const before = progression(s.data);
    assert(s.prepareDutyLoan(251,sunday));
    const sim = new SoloCombatSim(s,{mode:'bounty',dutyId:251,seed:55});
    const view = sim.store, live = view.data, arrows = live.skyArrowCount;
    view.rememberArrowLesson();
    assert(live.arrowTaught && view.consumeArrow());
    view.returnInterruptedArrow(sunday);
    assert.equal(live.skyArrowCount,arrows);
    assert(view.consumeArrow());
    date = monday;
    view.refresh();
    assert.equal(live.date,monday);
    assert.equal(dutyLoanStore(s,251),undefined);
    assert.equal(s.prepareDutyLoan(251,sunday),undefined);
    assert.equal(view.level(251),8);
    const result = sim.settle(true);
    assert.equal(result.bounty.date,sunday);
    assert.equal(result.bounty.reward.redId,251);
    assert.equal(result.bounty.sundayBonus.red,30);
    assert.deepEqual(live.bounties,{[sunday]:1});
    const receipt = storage.get(KEY);
    view.credit(result);
    assert.equal(storage.get(KEY),receipt);
    s.refresh();
    assert.equal(live.history.length,1);
    assert.deepEqual(progression(s.data),before);
  }
}

function pacing({PlayerStore,memoryStore,SoloCombatSim,countLit,cardMask,commandMask}) {
  for (const level of [2,7]) for (const faction of factions) for (const trained of [false,true]) {
    const s = new PlayerStore(()=>week[0],memoryStore());
    s.data.faction = faction;
    s.army.stage = level===2 ? 4 : 21;
    for (const k of s.deck) Object.assign(s.army.cards[k],{level,mask:cardMask(trained?6:0)});
    s.army.command = commandMask(trained?10:0);
    s.data.bounties[week[0]] = 2;
    const levels = level===2 ? [1,2.5,4] : [6,6.75,7.25];
    let previous;
    for (const tier of [0,1,2]) {
      const {enemy,bounty} = new SoloCombatSim(s,{mode:'bounty',tier,stage:1,seed:55});
      assert.equal(bounty.tier,tier);
      assert.equal(enemy.level,levels[tier]);
      legal(enemy.mask,12,4);
      legal(enemy.command,18,6);
      assert.equal(!!(enemy.mask&2048),tier===2);
      assert.equal(countLit(enemy.mask),(trained?[5,5,8]:[2,3,4])[tier]);
      assert.equal(countLit(enemy.command),(trained?[9,9,12]:[2,4,5])[tier]);
      if (previous) assert(previous.level<enemy.level && countLit(previous.mask)<=countLit(enemy.mask)
        && countLit(previous.command)<=countLit(enemy.command));
      previous = enemy;
    }
  }
}

export function v55Contract(api, hashes) {
  overtime(api);
  loans(api);
  rollover(api);
  pacing(api);
  assert.deepEqual(hashes ?? lockstepHashes(api),['1f9171m','ftz556','z191fc','1lj7lp6']);
}

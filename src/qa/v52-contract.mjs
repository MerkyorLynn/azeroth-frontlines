import assert from 'node:assert/strict';
import {build} from 'esbuild';

// All probes use the same code paths. Mutations affect one in-memory build only.
export async function endgameFixture(plugins = []) {
  const {outputFiles} = await build({
    stdin: {resolveDir:process.cwd(),contents:`
      export * from './src/data/arenas';
      export * from './src/data/rivals';
      export * from './src/data/veteran';
      export {FIRST_BATTLE_DECK, UNITS} from './src/data/units';
      export {PlayerStore, memoryStore} from './src/state/PlayerStore';
      export {bondPlan} from './src/state/DeckPlanner';
      export {SoloCombatSim as Sim} from './src/engine/CombatSim';
      export {army} from './src/engine/PvpMatch';
      export {resultDispatch} from './src/ui/Dispatch';
    `},
    platform:'node', format:'esm', bundle:true, write:false, loader:{'.css':'empty'}, plugins,
  });
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
}

export function profile(g, stage, faction = 'alliance', all = true, date = ()=>'2026-12-22') {
  const s = new g.PlayerStore(date, g.memoryStore(), all);
  Object.assign(s.data, {faction, factionChosen:true, firstStep:'done', introMatches:2, arrowTaught:true});
  s.army.stage = stage;
  if (all) s.army.deck = [...g.FIRST_BATTLE_DECK[faction]];
  s.save();
  return s;
}

export function rotation(g) {
  const {ARENAS, LAWS, stageArena, stageBand, campaignLaw, Sim} = g;
  const s = profile(g, 61), maps = new Set(), pairs = new Set();
  assert.equal(stageBand(5),'51–60+');
  for (let stage = 1; stage <= 125; stage++) {
    const map = stageArena(stage), law = campaignLaw(stage);
    if (stage <= 60) {
      assert.equal(map, ARENAS[Math.floor((stage-1)/10)]);
      assert.equal(law, undefined, 'M3 campaign law leaked at '+stage);
      assert.equal(new Sim(s,{stage,seed:52}).rule,undefined,'M3 campaign simulation at '+stage);
      continue;
    }
    const grand = stage % 25 === 0;
    assert.equal(map, ARENAS[grand ? 5 : Math.floor((stage-61)/5)%6], 'M1 map at '+stage);
    if (stage <= 90) maps.add(map.id);
    if (grand) assert.equal(map.id,'icecrown');
    assert.equal(law, LAWS[grand ? 3 : (stage-61)%7]);
    const sim = new Sim(s, {stage,seed:52});
    assert.equal(sim.arena, map);
    assert.equal(sim.rule, law);
    assert.equal(sim.bounty, undefined);
    assert.equal(!!sim.sigils, law.id === 'bridges');
    assert.equal(sim.doubleAt, law.id === 'arcane' ? 30 : 60);
    if (sim.boss) assert.equal(sim.enemy.deck[2], sim.bossId);
    if (law.id === 'bridges') assert.equal(sim.enemy.deck.filter(id=>g.UNITS[id].rarity===5).length,2);
    const warning = stage === 100 ? '百关诸神大考' : grand ? '诸神试炼警报' : '法则';
    assert(sim.enemy.rival.warning.startsWith(warning+' · '+law.name+' · '));
    assert(sim.title.endsWith(stage === 100 ? '百关诸神试炼' : grand ? '诸神里程试炼' : law.name));
    assert.equal(sim.enemy.rival.id,(stage-13)%8);
    if (stage <= 116) pairs.add(law.id+'/'+sim.enemy.rival.id);
  }
  assert.equal(maps.size,6);
  // The two fixed bridge exams replace two otherwise unique pairs.
  assert.equal(pairs.size,54);
  assert.equal(campaignLaw(100).id,'bridges');
  return {maps:[...maps], pairs:pairs.size};
}

export function isolation(g) {
  const s = profile(g,100);
  const players = ['alliance','horde'].map(faction=>g.army({name:faction,faction,deck:g.FIRST_BATTLE_DECK[faction]},true));
  for (const stage of [61,100]) {
    const pvp = {players,seed:52,rule:'fair',arenaId:'ashenvale'};
    for (const opts of [{pvp,arenaId:pvp.arenaId},{mode:'practice'},{mode:'boss_raid'},{mode:'arena'}]) {
      const sim = new g.Sim(s,{stage,seed:52,...opts});
      assert.equal(sim.rule,undefined,'M3 campaign law leaked into '+(opts.mode ?? 'PvP'));
      assert.equal(sim.bounty,undefined);
      assert(!sim.sigils && sim.doubleAt===60);
    }
    const daily = new g.Sim(s,{mode:'bounty',stage,seed:52});
    assert.equal(daily.rule, g.dailyBounty(s).rule);
    assert.equal(daily.rule, daily.bounty.rule);
    assert.equal(daily.arena.id,'icecrown');
  }
}

function ranks(g) {
  const s = profile(g,1);
  const names = ['新锐卫兵','先锋百夫长','荣耀督军','双阵营统帅','艾泽拉斯大元帅','远征霸主','六神共主','艾泽拉斯不朽传奇'];
  const levels = [0,12,30,60,120,200,320,500];
  // Synthetic zero stages also cover scores 0 and 1 below a new profile's two stages.
  s.data.horde.stage = s.data.alliance.stage = 0;
  for (const [i,min] of levels.entries()) {
    const next = levels[i+1];
    for (let score=min; score<(next ?? 502); score++) {
      s.army.wins = score;
      const info = g.honor(s);
      assert.equal(info.rank, names[i]);
      assert.deepEqual(info.nextRank, next ? {name:names[i+1],remaining:next-score} : undefined);
    }
  }
}

export async function rewards(g, stage, faction = 'alliance', all = true) {
  let date = '2026-12-22';
  const s = profile(g,stage,faction,all,()=>date);
  const redId = faction === 'alliance' ? 136 : 244;
  for (const id of g.mythics) if (id !== redId) s.redArmy(id).cards[id].level = 15;
  s.save();
  const totals = () => [s.data.arenaPoints,s.data.talentPoints,s.redArmy(redId).cards[redId].shards,
    s.day.arenaPoints,s.day.talentPoints,s.day.heroShards];
  const delta = before => totals().map((v,i)=>v-before[i]);
  const fight = () => new g.Sim(s,{stage,seed:52}).settle(true);
  const grand = stage % 25 === 0;
  const [red,talents,arena] = grand ? [45,18,400] : [15,8,150];
  const before = totals(), r = fight();
  const ordinary = ({arenaPoints:a,talentPoints:t,drops,heroShards:h}) => [a,t,drops[redId]??0,a,t,h];
  const base = ordinary(r.rewards);
  assert.deepEqual(r.milestone,{stage,redId,red,talents,arena,grand});
  assert.deepEqual(delta(before),[arena,talents,red,arena,talents,red].map((v,i)=>v+base[i]));
  assert.equal(s.army.stage,stage+1);
  const paid = totals();
  s.credit(r);
  s.refresh();
  assert.deepEqual(s.data.history[0].milestone,r.milestone);
  assert.deepEqual(totals(),paid);
  const ad = ok => s.watchRewardedAd('double',{report:r},async()=>ok);
  assert(!(await ad(false)).ok);
  assert.deepEqual(totals(),paid);
  assert((await ad(true)).ok);
  assert(!(await ad(true)).ok);
  assert.deepEqual(delta(paid),base,'M2 bonus doubled at '+stage);
  assert.deepEqual(s.data.history[0].milestone,r.milestone);
  date = '2026-12-23';
  s.daily();
  const after = totals(), replay = fight();
  assert.equal(replay.milestone,undefined,'M2 replay receipt at '+stage);
  assert.deepEqual(delta(after),ordinary(replay.rewards),'M2 replay credit at '+stage);
}

export async function endgameContract(g) {
  const coverage = rotation(g);
  isolation(g);
  ranks(g);
  for (const stage of [65,100]) await rewards(g,stage);
  for (const [stage,frontier,won,reason,mode] of [
    [60,60,true],[66,66,true],[100,99,true],[100,100,false],
    [100,100,true,'认输'],[100,100,true,'胜利','boss_raid'],
  ]) {
    const sim = new g.Sim(profile(g,frontier),{stage,mode,seed:52});
    assert.equal(sim.settle(won,reason).milestone,undefined);
  }
  return coverage;
}

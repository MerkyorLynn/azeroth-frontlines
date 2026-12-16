// Offline simulation, not live telemetry. Seed controls the opponent, timing,
// formation jitter and lane decisions. Log every match, including losses.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { game, player } from './v37-fixture.mjs';

const { CombatSim, cardMask, commandMask, playerTalents, UNITS, healthy, formation } = game;
const hz = 30, n = Number(process.env.RUNS ?? 200);
const brackets = { fresh:[1,2,3,4], normal:[5,8,10,11,12], veteran:[8,10,11,12,'bounty','arena'] };
brackets.control = brackets.veteran;
const profiles = process.env.PROFILES?.split(',') ?? Object.keys(brackets);
if (process.env.GATE !== '0') {
  assert(Number.isInteger(n) && n>=200);
  assert.deepEqual([...profiles].sort(),Object.keys(brackets).sort(),'V37 requires all brackets');
}

function simulate(profile, encounter, faction, seed,slot) {
  const mode = typeof encounter === 'string' ? encounter : 'campaign';
  const stage = mode === 'campaign' ? encounter : 12;
  const veteran = profile === 'veteran' || profile === 'control';
  const normal = profile === 'normal';
  const openingIds = faction === 'alliance' ? [241,238,242] : [127,134,135];
  const level = veteran ? 14 + seed%2 : normal ? (stage >= 11 ? 6 : 4) + seed%2 : 1;
  // Cover all seven bounty rules and all eight ladder doctrines.
  const date = new Date(Date.UTC(2026,11,16) + (mode === 'bounty' ? seed%56 : 0)*86400000).toISOString().slice(0,10);
  const s = player(faction, stage > 1, date);
  if (profile==='fresh') {
    s.beginGuide(faction);
    assert(s.selectStarterBond(slot));
    s.acceptCommander();
    s.autoDeck();
    s.pauseGuide();
    assert.equal(s.army.starterBond,slot);
    assert.equal(formation(s.deck).size,3);
  }
  s.army.stage = stage;
  if (veteran) {
    // 241 fronts the reported push. 227 is the actual third Night Elf member.
    s.army.deck = faction==='alliance'?[238,242,241,204,206,203,244,profile === 'veteran' ? 227 : 247]
       : [134,135,127,103,104,109,136,profile === 'veteran' ? 143 : 122];
    assert(healthy(s.deck));
    assert.equal(formation(s.deck).get(faction==='alliance'?238:134).full, profile === 'veteran');
    s.army.rating = 2100;
    s.army.ladderRuns = seed%8;
  }
  for (const id of s.deck) {
    const main = UNITS[id].rarity === 5;
    const nodes = veteran ? 12 : !normal ? 0 : stage >= 11 ? (main ? 6 : 2) : main ? 4 : 0;
    Object.assign(s.army.cards[id], { level, mask:cardMask(nodes) });
  }
  s.army.command = commandMask(veteran ? 18 : normal ? (stage >= 11 ? 5 : 3) : 0);
  // Arrow inventory and settlement both reload the persistent save.
  s.save();
  const core = playerTalents(s).playerCoreNodes;
  assert.equal(core, veteran ? 12 : normal ? stage >= 11 ? 4.5 : 2.5 : 0);
  const sim = new CombatSim(s, {stage, mode, seed});
  const verify = () => {
    assert.equal(s.army.command,sim.command);
    assert.deepEqual(s.deck,sim.deck);
    assert.equal(playerTalents(s).playerCoreNodes,core);
    for (const id of sim.deck) {
      assert.equal(s.powerLevel(id),level);
      if (veteran) assert.equal(s.mask(id),game.FULL_CARD);
    }
  };
  verify();
  let v = Math.imul(seed+1,2654435761) >>> 0;
  const rand = () => (v = (Math.imul(v,1664525)+1013904223) >>> 0) / 4294967296;
  const lane = rand() < .5 ? -4.2 : 4.2;
  const arrowTime = veteran ? 0 : seed%4 === 0 ? Infinity : 4 + rand()*17;
  const focus = rand();
  let next = 1+rand()*4, moves = 0, lost = null, arrow = null, flare = null, spent = 0, bond = false;
  sim.onMetric = (kind,id,side) => {
    if (kind === 'breach' && side && lost === null) lost = sim.elapsed;
    if (kind === 'deploy' && side) spent += UNITS[id].elixirCost;
    if (kind === 'item' && side && id === 'arrow') {
      assert.equal(flare, null);
      flare = sim.elapsed;
    }
  };
  let firstDead = null, firstReady = null, earlyLoss = false;
  const openers = [];
  while (!sim.result && sim.elapsed < 181) {
    if (firstReady === null && !sim.skyArrowWait) firstReady = sim.elapsed;
    if (arrow === null && sim.elapsed >= arrowTime && !sim.skyArrowWait) {
      assert(sim.fireSkyArrow());
      verify();
      arrow = sim.elapsed;
    }
    if (sim.elapsed >= next) {
      // Same cadence, defender and commander preferences as balance.mjs.
      // The veteran leads with the tank, then healer and carry in one lane.
      const opening = veteran && moves < 3;
      const foe = !normal && !veteran ? null : sim.units.filter(a => a.side && a.z>0 && a.stealth<=0).sort((a,b)=>b.z-a.z)[0];
      const leader = sim.units.find(a => !a.side && !a.summonName && a.unit.id === (faction==='alliance'?244:136));
      const guard = leader && foe && Math.hypot(leader.x-foe.x,leader.z-foe.z)<4.6;
      const x = opening ? lane : guard ? leader.x : foe && foe.z>3 ? foe.x : rand()<.35*focus ? -lane : lane;
      const hand = sim.queue.slice(0,4).map((id,i)=>{
        const u=UNITS[id];
        const score=rand()*1.6 + (u.rarity===5 ? 1.45 : 0) + (guard && u.archetype==='melee'?4:0)
          + (foe?.isFlying && u.canTargetAir ? 3 : 0) - (foe && u.buildingOnly ? 1 : 0);
        return {i,u,score};
      }).sort((a,b)=>b.score-a.score);
      const first = hand[0];
      const chosen = opening ? hand.find(p=>p.u.id===openingIds[moves]) :
        moves && first.u.rarity===5 && !guard && (!foe || foe.z<2.5) && rand()<.84 ? first : hand.find(p=>p.u.elixirCost<=sim.energy);
      if (chosen && chosen.u.elixirCost <= sim.energy) {
        const ranged = chosen.u.attackRange >= 3;
        const z = opening ? [10.8,5.4,2.1][moves] : guard ? leader.z-.8 :
          foe ? Math.min(10,foe.z+(ranged?3:1)) : 2+rand()*2.5+(ranged?1:0);
        if(sim.deploy(chosen.i,x+.9*(rand()-.5),Math.max(1.88,z))){
          if (moves < 3) openers.push(chosen.u.id);
          moves++;
        }
      }
      next += .65 + rand()*1.55;
    }
    sim.tick(1/hz);
    if (firstDead === null && (sim.towers[0].hp <= 0 || sim.towers[1].hp <= 0 || sim.towers[2].hp <= 0)) {
      firstDead = sim.elapsed;
      earlyLoss = sim.elapsed <= 18 + 1e-7;
    }
    if ((veteran || profile==='fresh') && !bond) bond = sim.units.some(a=>!a.side && a.bondActive && (profile==='fresh' || a.unit.id===(faction==='alliance'?238:134)));
  }
  verify();
  assert(sim.result && spent === sim.spent[1]);
  if (veteran) assert(arrow !== null && arrow <= 28+1e-8);
  if (veteran) {
    assert.equal(firstReady, arrow);
    assert.deepEqual(openers,openingIds);
  }
  return {seed,slot,profile,encounter,faction,level,core,firstReady,earlyLoss,firstDead,openers,command:s.army.command,deck:sim.deck,
    rival:sim.enemy.rival?.id,rule:sim.bounty?.rule.id,enemy:sim.enemy.level,
    win:sim.result.victory,seconds:sim.elapsed,crowns:sim.crowns,arrow,flare,bond,lost,moves,spent,boss:sim.bossSpawnAt};
}

// Fixed 30 Hz V36 replays at seeds 0..199. Always compare the same seeds,
// even when a larger sample is requested for the other targets.
const freshFloor = { alliance: {3:192,4:194}, horde: {3:198,4:200} };
const summary=[], results=[];
for (const profile of profiles) {
  const trained = profile==='veteran'||profile==='control';
  for (const slot of profile==='fresh' ? [0,1,2,3] : [undefined])
  for (const encounter of brackets[profile]) for (const faction of ['alliance','horde']) {
    const runs = Array.from({length:n},(_,seed)=>simulate(profile,encounter,faction,seed,slot));
    results.push(...runs);
    const count = test => runs.filter(test).length;
    const times = runs.map(r=>r.seconds).sort((a,b)=>a-b);
    const median = (times[Math.floor((n-1)/2)] + times[Math.floor(n/2)])/2;
    const wins=count(r=>r.win), early=count(r=>r.earlyLoss);
    const trivial=count(r=>r.crowns[0]===3 && r.seconds<=45+1e-8);
    const rate=wins/n;
    const pass=trained ? early===0 && trivial===0 && median>=68 && median<=112 :
      profile==='fresh' ? early===0 && trivial===0 && (encounter<=2 ? rate>=.95 :
        runs.slice(0,200).filter(r=>r.win).length>=freshFloor[faction][encounter]) :
        rate>=.6 && rate<=.8;
    const row={profile,slot,encounter,faction,n,wins,rate,median:+median.toFixed(3),early,trivial,
      double:count(r=>r.seconds>=60-1e-8),bosses:count(r=>r.boss!==undefined),
      arrows:count(r=>r.arrow!==null),flares:count(r=>r.flare!==null),bonds:count(r=>r.bond),pass};
    summary.push(row);
    console.log(JSON.stringify(row));
  }
}
if (process.env.OUT) writeFileSync(process.env.OUT,JSON.stringify({hz,n,summary,results}));
if (process.env.GATE !== '0') {
  assert(n>=200 && summary.every(r=>r.pass),'V37 balance gate failed');
  console.log('PASS',results.length,'matches at',hz,'Hz');
}

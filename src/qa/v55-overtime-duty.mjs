import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {v55Contract,v55Fixture} from './v55-contract.mjs';

const out = join(process.env.AF_QA_OUT || 'artifacts/qa','v55');
mkdirSync(out,{recursive:true});
const game = await v55Fixture();
v55Contract(game);
console.log('PASS V55 contract');

const mutations = [
  {id:'M1',file:'CombatSim.ts',from:'protected override settleOvertimeTie() {',
    to:'protected override settleOvertimeTie() { return super.settleOvertimeTie();',expected:'M1 boss 0-0 at one enemy HP'},
  {id:'M2',file:'PlayerStore.ts',from:'return { id, faction, deck };',
    to:'this.army.deck = deck; return { id, faction, deck };',expected:'M2 saved decks and upgrades'},
  {id:'M3',file:'CombatSim.ts',from:'difference += t.side ? -t.hp : t.hp;',
    to:'difference += (t.side ? -t.hp : t.hp) / t.maxHp;',expected:'M3 raw boss 0-0'},
];
for (const mutation of mutations) {
  const mutant = await v55Fixture(mutation);
  assert.throws(()=>v55Contract(mutant),
    e=>e.code==='ERR_ASSERTION' && e.message.startsWith(mutation.expected),
    mutation.id+' survived or missed the intended assertion');
  mutation.status = 'KILLED';
  console.log(mutation.id,mutation.status,mutation.expected);
}
writeFileSync(join(out,'mutations.json'),JSON.stringify(mutations,null,2));

// One full 7-law × 8-rival cycle. Reuse the same date, faction and decision
// stream for all three tiers, and let the simulator enforce costs and placement.
function simulate(level,tier,seed) {
  const {PlayerStore,memoryStore,SoloCombatSim,cardMask,commandMask,UNITS,duty} = game;
  const date = new Date(Date.UTC(2026,11,21+seed)).toISOString().slice(0,10);
  const s = new PlayerStore(()=>date,memoryStore());
  Object.assign(s.data,{firstStep:'done',factionChosen:true,faction:seed%2?'alliance':'horde',arrowTaught:true});
  s.data.bounties[date] = tier;
  s.army.stage = level===2 ? 4 : 21;
  s.army.command = commandMask(level===2 ? 2 : 10);
  for (const id of s.deck) Object.assign(s.army.cards[id],{level,mask:cardMask(level===2?1:6)});
  s.save();
  const ids = duty(date), dutyId = ids[Math.floor(seed/7)%ids.length];
  assert(s.prepareDutyLoan(dutyId,date));
  const sim = new SoloCombatSim(s,{mode:'bounty',stage:1,tier,dutyId,seed});
  assert(sim.dutyLoan && sim.bounty.tier===tier && sim.average===level);
  let state = Math.imul(seed+1,2654435761) >>> 0;
  const random = ()=> (state = (Math.imul(state,1664525)+1013904223) >>> 0)/4294967296;
  const lane = random()<.5 ? -4.2 : 4.2;
  let next = .5+random()*2, moves = 0, arrow = false;
  for (let tick=0; !sim.result && tick<180*30+1; tick++) {
    if (sim.elapsed>=next) {
      const threats = sim.units.filter(u=>u.side && u.hp>0 && u.stealth<=0 && u.z>0).sort((a,b)=>b.z-a.z);
      const foe = threats[0];
      if (!arrow && !sim.skyArrowWait && (threats.length>=3 || foe?.z>5 || sim.overtime))
        arrow = sim.fireSkyArrow();
      const choice = sim.queue.slice(0,4).map((id,i)=>{
        const u = UNITS[id];
        const score = random()*2 + (u.rarity===5 ? 1.5 : 0) + (foe?.isFlying && u.canTargetAir ? 3 : 0)
          + (foe && !u.buildingOnly ? 1 : 0);
        return {u,i,score};
      }).filter(c=>c.u.elixirCost<=sim.energy).sort((a,b)=>b.score-a.score)[0];
      if (choice) {
        const ranged = choice.u.attackRange>=3;
        const x = foe && foe.z>3 ? foe.x : random()<.85 ? lane : -lane;
        const z = foe ? Math.min(10,foe.z+(ranged?3:1)) : 2+random()*2+(ranged?1:0);
        if (sim.deploy(choice.i,x+random()-.5,Math.max(1.88,z))) moves++;
      }
      next += 1.4+random()*2;
    }
    sim.tick(1/30);
  }
  assert(sim.result && moves && sim.result.durationSec<=180,'unfinished seed '+seed);
  assert.deepEqual(sim.result.deck,game.dutyDeck(dutyId,s.faction));
  return {date,level,tier,seed,dutyId,faction:s.faction,law:sim.rule.id,rival:sim.enemy.rival.id,
    moves,arrow,win:sim.result.victory,reason:sim.result.reason,seconds:sim.result.durationSec,crowns:sim.crowns};
}

const games = [], summary = [];
for (const level of [2,7]) for (const tier of [0,1,2]) {
  const runs = Array.from({length:56},(_,seed)=>simulate(level,tier,seed));
  assert.equal(new Set(runs.map(r=>r.law+':'+r.rival)).size,56);
  games.push(...runs);
  const wins = runs.filter(r=>r.win).length;
  const row = {level,tier,n:runs.length,wins,draws:runs.filter(r=>r.reason==='平局').length,rate:wins/runs.length};
  summary.push(row);
  console.log(JSON.stringify(row));
}
writeFileSync(join(out,'bounty.json'),JSON.stringify({hz:30,summary,games},null,2));
assert.equal(games.length,336);
// Broad playability guardrails for this bot, not estimates of live player outcomes.
for (const r of summary) assert(r.rate>=[.5,.3,.1][r.tier],JSON.stringify(r));

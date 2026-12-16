// Exercise the same combat callback and first-activation lifecycle as the DOM HUD.
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = (await build({
  stdin: { resolveDir:process.cwd(), contents:`
    export { CombatSim } from './src/engine/CombatSim';
    export { PlayerStore, memoryStore } from './src/state/PlayerStore';
    export { BONDS, formation } from './src/data/bonds';
    export { BattleCues } from './src/ui/BattleCues';` },
  bundle:true, write:false, platform:'node', format:'esm',
})).outputFiles[0].text;
const { CombatSim, PlayerStore, memoryStore, BONDS, formation, BattleCues } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle).toString('base64'));

globalThis.document = { baseURI:'https://frontlines.invalid/__frontlines_qa',
  createElement:()=>({remove(){this.removed=true}}) };
globalThis.cancelAnimationFrame = () => {};
let cases=0;
for (const bond of BONDS) for (const mate of [bond.ids[1], ...bond.bonus]) {
  const s = new PlayerStore(()=>'2026-12-15',memoryStore(),true);
  s.switchFaction(bond.faction);
  s.army.deck = [...new Set([...bond.ids,mate,...s.deck])].slice(0,8);
  const sim = new CombatSim(s,{stage:5,ai:false,seed:5});
  const enemy = BONDS.find(b => b.stage===bond.stage && b.faction!==bond.faction);
  sim.formations[1] = formation(enemy.ids);
  const fx = [], banners = [];
  sim.onFx = e => {if (e.text?.startsWith('✦ 羁绊 · ')) fx.push(e)};
  const stage = {append:x=>banners.push(x), replaceChildren(){}};
  const cues = new BattleCues(sim,{}, {querySelector:()=>stage});
  const lead = bond.ids[0];
  const spawn = (id, side=0, guard=false) => sim.spawn(side,id,4,side ? -7 : 7,guard);
  spawn(enemy.ids[0],1); spawn(enemy.ids[1],1);
  spawn(lead); spawn(lead); spawn(mate,0,true);
  assert.equal(banners.length,0);
  const trio = bond.stage===11 && mate!==bond.ids[1];
  if (trio) {
    const bonus = spawn(mate);
    assert(!bonus.bondActive);
    assert.equal(banners.length,0);
    assert.equal(fx.length,1);
  }
  const partner = spawn(trio ? bond.ids[1] : mate);
  assert.equal(fx.length,2);
  assert.equal(banners.length,1);
  const shot=banners[0];
  assert(shot.innerHTML.includes('✦ 羁绊觉醒 · ' + bond.name));
  const medals = trio ? [...bond.ids,mate] : [lead,mate];
  assert.deepEqual([...shot.innerHTML.matchAll(/data-medal="(\d+)"/g)].map(m=>+m[1]),medals);
  const files=medals.map(id=>id+([151,251].includes(id)?'-card':'')+'.webp?v='+([227,235].includes(id)?37:[151,253].includes(id)?34:trio||bond.stage===11?33:29));
  assert.deepEqual([...shot.innerHTML.matchAll(/\/retina\/([^"]+)/g)].map(m=>m[1]),files);
  assert(!shot.innerHTML.includes('/portraits/'));
  sim.elapsed=2.18; cues.update(''); assert(!shot.removed);
  sim.elapsed=2.21; cues.update(''); assert(shot.removed);
  partner.revived=true;
  sim.damage(sim.keeps[1],partner,1e6);
  spawn(trio ? bond.ids[1] : mate); assert.equal(fx.length,3); assert.equal(banners.length,1);
  cues.destroy();
  cases++;
}
console.log('PASS',cases,'bond HUD pairings, activation, expiry and reactivation');

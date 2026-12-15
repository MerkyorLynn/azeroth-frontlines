// Exercise actual instance matrices and card writes without a browser or network.
import { build } from 'esbuild';
import assert from 'node:assert/strict';

const result = await build({
  stdin: {
    contents: `export { Actor } from './src/engine/CombatSim';
      export { CombatEffects } from './src/engine/CombatEffects';
      export { BattleHud } from './src/ui/BattleHud';
      export { BONDS } from './src/data/bonds';
      export { UNITS } from './src/data/units';
      export { SKILLS } from './src/data/skills';`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'node', format: 'esm', loader: {'.css': 'empty'},
});
const { Actor, CombatEffects, BattleHud, BONDS, UNITS, SKILLS } =
  await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));

const motion = {matches: true};
globalThis.matchMedia = () => motion;
const batches = [];
const c = .66, dt = 1/60;
const fx = new CombatEffects({ add(...objects) { batches.push(...objects); } }, Math.acos(c), c,
  { ripple() {}, flash() {} });
assert.equal(batches.length,2);
const [front, floor] = batches;
assert.equal(front.material, floor.material);
assert.deepEqual([front.instanceMatrix.count, floor.instanceMatrix.count],[768,128]);
const actor = (id,side=0) => Object.assign(new Actor(side,side ? 2 : -2,side ? -1 : 1,'unit'),
  {unit:UNITS[id], hp:100, maxHp:100, age:2});
const sim = {units:[], banners:[], towers:[]};
const target = actor(103,1);
function seals(delta=dt) {
  fx.render(sim,1,delta);
  assert(front.count <= 768 && floor.count <= 128);
  const shapes = floor.geometry.getAttribute('shape');
  const list=[];
  for(let i=0;i<floor.count;i++) {
    const glyph=shapes.getX(i);
    if(glyph < 23) continue;
    const m=floor.instanceMatrix.array;
    list.push({glyph, x:m[i*16+12], z:m[i*16+14], d:m[i*16], phase:shapes.getZ(i), strength:shapes.getY(i)});
  }
  return list;
}
// Collapse response is visual only, bounded and respects reduced motion.
const fallen=Object.assign(new Actor(1,1,2,'tower'),{hp:0});
const collapse=()=>fx.emit({kind:'ring',from:fallen,to:fallen,color:'#ffbb00'});
collapse();collapse();
assert.equal(fx.trauma,.18);
seals(.09);assert(Math.abs(fx.trauma-.045)<.00001);
seals(.091);assert.equal(fx.trauma,0);
motion.matches=false;
collapse();assert.equal(fx.trauma,0);
motion.matches=true;
seals(1.2);
const gold = Object.values(UNITS).filter(u=>u.rarity===4);
assert.equal(gold.length,14);
const extra = new Map([[152,33],[153,34],[252,35],[253,36]]);
const different = new Set();
const cast = a => fx.emit({kind:'hit',signature:a.unit.id,from:a,to:target,color:'#ffff00'});
for(const {id} of gold) {
  const a=actor(id);sim.units=[a];
  fx.emit({kind:'hit',from:a,to:target,color:'#ffdfff',text:'39'});
  a.windup=.5;
  assert.deepEqual(seals(),[], 'basic attack');
  a.charging=true;
  const windup=seals();
  assert.equal(windup.length,1);
  assert.equal(windup[0].x,a.x);
  a.charging=false;a.windup=0;
  cast(a);
  const hit=seals();
  assert.equal(hit.length,1);
  const mark=hit[0];
  different.add(mark.glyph);
  assert.equal(windup[0].glyph,mark.glyph);
  if(extra.has(id))assert.equal(mark.glyph,extra.get(id));
  const origin=extra.has(id)||[133,134,138].includes(id) ? target : a;
  assert.deepEqual([mark.x,mark.z],[origin.x,origin.z]);
  assert(Math.abs(mark.d*.915*.5 - SKILLS[id].radius)<.001, 'radius '+id);
  assert(seals(.51)[0].strength < mark.strength);
  assert.deepEqual(seals(.2),[]);
  motion.matches=false;
  cast(a);
  const still=seals();
  assert.equal(still.length,1);
  assert.deepEqual(seals(.10),still);
  assert.deepEqual(seals(.2),[]);
  assert.deepEqual(seals(.5),[]);
  motion.matches=true;
}
assert.equal(different.size,14);
const ambush=actor(133);
ambush.mask=1<<9;
assert(ambush.has(9));
cast(ambush);
assert.equal(seals()[0].x,ambush.x);
assert.deepEqual(seals(.7),[]);
for(let i=0;i<50;i++) cast(actor(gold[i%gold.length].id));
assert.equal(seals().length,24);
assert.deepEqual(seals(.7),[]);
// Reserve 126 / 128 floor slots for pre-existing formation cues. No gameplay
// cue can be evicted by a decorative afterglow, even if the burst pool is full.
motion.matches=false;
sim.units=Array.from({length:126},()=>Object.assign(actor(245),{bondFull:true}));
for(let i=0;i<24;i++)cast(actor(240));
assert.equal(seals().length,2);
assert.equal(floor.count,128);
sim.units.push(sim.units[0],sim.units[1]);
assert.equal(seals().length,0);
assert.equal(floor.count,128);
const shapes=floor.geometry.getAttribute('shape');
for(let i=0;i<128;i++)assert.equal(shapes.getX(i),16);
motion.matches=true;
fx.dispose();

// Mock only the HUD shell. The same four buttons are reused to catch stale
// badges and repeated accessibility writes across death and hand updates.
let writes=0;
const button=()=>({
  dataset: {}, attrs: {},classList:{toggle(){writes++}},
  setAttribute(k,v){this.attrs[k]=v;writes++},removeAttribute(k){delete this.attrs[k];writes++}
});
for(const group of BONDS){
  const [id,other]=group.ids,third=group.bonus[0];
  const sim={deck:[id,other,third,101],queue:[id,other,third,101],energy:10,units:[],hasBanners:false};
  const cards=sim.queue.map(button);
  const hand={querySelectorAll:()=>cards},panel={querySelector:()=>hand};
  const hud=new BattleHud({querySelector:()=>panel,querySelectorAll:()=>[]},sim);
  const refresh=()=>hud.highlight(-1,-1);
  const partner=actor(other);
  sim.units=[partner];
  refresh();
  assert(!cards[0].dataset.resonance,'no formation on reinforcements');
  if(group.stage===11){
    hud.highlight(2,-1);
    assert.equal(cards[2].dataset.resonance,'缺2人');
  }
  hud.highlight(0,-1);
  assert.equal(cards[0].dataset.resonance,'缺1人');
  partner.bond=group;
  partner.side=1;refresh();
  assert(!cards[0].dataset.resonance,'enemy');
  partner.side=0;refresh();
  assert.equal(cards[0].dataset.resonance,'即觉醒');
  assert(cards[0].attrs['aria-description'].includes(group.name));
  assert(!cards[1].dataset.resonance, 'same hero');
  if(group.stage===11){
    assert(!cards[2].dataset.resonance,'the bonus cannot replace a missing core');
    const reserve=actor(third);
    reserve.bond=group;
    sim.units=[reserve];
    hud.highlight(0,-1);
    assert.equal(cards[0].dataset.resonance,'缺1人');
    assert(!cards[1].dataset.resonance);
    sim.units=[partner];refresh();
  }
  const saved=writes;
  for(let i=0;i<1000;i++)refresh();
  assert.equal(writes,saved);
  const second=actor(id);
  second.bond=group;
  second.bondActive=partner.bondActive=true;
  sim.units.push(second);refresh();
  assert.equal(cards[2].dataset.resonance,'并肩');
  assert(!cards[0].dataset.resonance);
  assert(!cards[0].attrs['aria-description']);
  partner.hp=second.hp=0;refresh();
  assert(cards.every(e=>!e.dataset.resonance));
}
console.log('PASS', different.size,'legend crests, hit and decay, reduced motion, capped bursts,',
  BONDS.length, 'formations and 10,000 stable hand updates');

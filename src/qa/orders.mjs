import { build } from 'esbuild';
import assert from 'node:assert/strict';
const code = (await build({
  stdin: { contents: `
    export * from './src/engine/DeploymentOrder'
    export { CombatSim } from './src/engine/CombatSim'
    export { PlayerStore, memoryStore } from './src/state/PlayerStore'
    export { UNITS } from './src/data/units'`, resolveDir: process.cwd() },
  bundle: true, write:false, platform:'node', format:'esm'
})).outputFiles[0].text;
const { DeploymentOrder,CombatSim,PlayerStore,memoryStore,UNITS } =
  await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const game = (side,stage=1,ai=false,rapid=false) => {
  const store=new PlayerStore(()=>'2026-12-15',memoryStore(),true);
  store.switchFaction(side);
  return new CombatSim(store,{mode:'campaign',stage,ai,seed:928,rapid});
};
const TICK_SECONDS=1/60;
let checks=0;
for (const side of ['horde','alliance']) for(const rapid of [true,false]){
  const s=game(side,1,false,rapid),o=new DeploymentOrder();
  const id=side==='alliance'?244:136;
  s.queue[3]=id;
  for (const gap of [3.500001,3.5,3.4,2.6,2.500001,2.5,1.4,0.001,0,-0.001]) {
    s.elixir[0]=6-gap;
    assert.equal(o.reserve(s,3,-5,3),gap>0&&gap<=3.5);
    assert.equal(s.energy,6-gap);
    o.clear();
  }
  s.elixir[0]=2.5;
  for (const args of [[3,0,0],[3,4,-3],[3,0,NaN],[3,Infinity,5],[-1,4,3],[0.5,4,3],[4,4,3]])
    assert.equal(o.reserve(s,...args),false);
  assert(o.reserve(s,3,5,4));assert(o.reserve(s,3,-3,6));
  assert(!o.reserve(s,3,2,-3));assert.equal(o.x,-3);
  s.queue[3]=144;assert.equal(o.check(s),'expired');s.queue[3]=id;
  o.clear();assert.equal(o.check(s),'idle');
  s.towers[3].hp=0;assert(o.reserve(s,3,-3,-3));s.towers[3].hp=2100;
  assert.equal(o.check(s),'expired');o.clear();
  assert(o.reserve(s,3,3,4));assert.equal(o.check(s),'waiting');
  const previous=s.queue.slice(),seconds=s.secondsToAfford(6);
  for(let i=0;i<Math.ceil(seconds/TICK_SECONDS)+1 && o.check(s)==='waiting';i++)s.tick(TICK_SECONDS);
  assert.equal(o.check(s),'ready');assert.equal(s.queue[3],id);
  assert(Math.abs(s.elapsed-seconds)<.018);
  assert(s.deploy(o.slot,o.x,o.z));assert.equal(o.check(s),'expired');
  assert.equal(s.queue[3],previous[4]);assert(s.energy<.02&&s.energy>=0);
  assert.equal(s.spent[0],6);
  o.clear();s.elixir[0]=4;s.queue[3]=id;
  assert(o.reserve(s,3,5,5));s.settle(false,'认输');assert.equal(o.check(s),'expired');
  assert(!o.reserve(s,3,5,5));checks++;
}
console.log('PASS',checks,'order groups at the native 60Hz simulation step');

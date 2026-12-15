// Fixed-seed physics parity with and without the visual river hook.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const script = (
  await build({
    stdin: {
      contents: `
    export { CombatSim } from './src/engine/CombatSim';
    export { PlayerStore, memoryStore } from './src/state/PlayerStore';
    export { UNITS } from './src/data/units';
    export { BANK } from './src/engine/geometry';`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  })
).outputFiles[0].text;
const { CombatSim, PlayerStore, memoryStore, UNITS, BANK } = await import(
  'data:text/javascript;base64,' + Buffer.from(script).toString('base64')
);
function setup(faction){
  const store=new PlayerStore(()=> '2026-12-15',memoryStore(),true);
  store.switchFaction(faction);
  return new CombatSim(store,{mode:'practice',ai:false,seed:17,banners:false,sigils:false});
}
let positive=0,negative=0,frames=0,volleys=0;
for (const hz of [30,60,120]) {
  for (const id of [102,103,122,126,129,134,147,204,244,247]) {
    const u=UNITS[id];
    for(const sign of [-1,1]) for(const side of [0,1]){
      const faction=side?(u.faction==='horde'?'alliance':'horde'):u.faction;
      const sim=setup(faction),control=setup(faction);
      const spawn=s=>s.spawn(side,id,sign*4.2,side?-2.8:2.8);
      const a=spawn(sim),b=spawn(control);
      const events=[];
      sim.onRiverImpact=(kind,actor)=>events.push([kind,actor.x,actor.z]);
      for(let step=0; step<hz*6 && (side? a.z<.1 : a.z>-.1);step++){
        sim.tick(1/hz);
        control.tick(1/hz);
        frames++;
        assert.deepEqual([a.x,a.z,a.hp,sim.elixir[side]],[b.x,b.z,b.hp,control.elixir[side]]);
      }
      assert(side?a.z>=.1:a.z<=-.1,'did not cross '+id);
      const heavy=!u.isFlying && (u.rarity>=4 || u.elixirCost>=5 || u.armorType==='heavy');
      assert.equal(events.length,Number(heavy),JSON.stringify({id,sign,side,hz,events}));
      if(heavy){
        const [[kind,x,z]]=events;
        assert.equal(kind,'heavy');
        assert(Math.sign(x)===sign && Math.abs(z)<=BANK && Math.sign(z)===(side?-1:1));
        positive++;
      }else negative++;
    }
  }
  for(const faction of ['alliance','horde']){
    const sim=setup(faction),events=[];
    sim.onRiverImpact=(kind,actor)=>events.push([kind,sim.elapsed,actor.unit.id,actor.summonName]);
    assert(sim.fireSkyArrow());
    assert(!sim.fireSkyArrow());
    for(let f=0;f<hz/2;f++)sim.tick(1/hz);
    assert.equal(events.length,4,JSON.stringify(events));
    assert.equal(new Set(events.map(e=>e[2])).size,4);
    assert(events.every(([kind,t])=>kind==='arrow' && t>=.14-1e-6 && t<.14+1/hz+1e-6),JSON.stringify(events));
    volleys++;
  }
}
console.log('PASS river triggers', {positive,negative,frames,volleys});

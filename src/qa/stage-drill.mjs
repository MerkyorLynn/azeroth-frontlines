import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
const source = buildSync({
  stdin: {contents: [
    'export {StageDrill} from "./src/ui/StageDrill";',
    'export {CombatSim} from "./src/engine/CombatSim";',
    'export {PlayerStore,memoryStore} from "./src/state/PlayerStore";',
    'export {UNITS,isPost} from "./src/data/units";',
  ].join('\n'), resolveDir:process.cwd()},
  bundle:true,platform:'node',format:'iife',globalName:'api',write:false
}).outputFiles[0].text;
const {UNITS,CombatSim,PlayerStore,memoryStore,StageDrill,isPost} =
  Function('require',source+';return api;')(createRequire(import.meta.url));
const ids=Object.keys(UNITS).map(Number).filter(id=>id<300);
assert.equal(ids.length,108);
const errors=new Set();
const cases=ids.flatMap(id => UNITS[id].isNeutral
  ? [[id,'horde'],[id,'alliance']] : [[id,UNITS[id].faction]]);
assert.equal(cases.length,110);
let rounds=0, worst=0;
for(const hz of [30,60,120]) for(const trained of [false,true]) for(const [id,side] of cases) {
  const u=UNITS[id], store=new PlayerStore(undefined,memoryStore(),true);
  store.switchFaction(side);
  const card=store.army.cards[id];
  card.level=trained?15:1;
  card.mask=trained?4095:u.rarity===1?8:0;
  store.army.command=trained?262143:0;
  const sim=new CombatSim(store,{mode:'practice',ai:false,arenaId:'durotar_elwynn',banners:false,seed:145});
  const drill=new StageDrill(sim,id,()=>{});
  for(const instant of [false,true,true]) {
    const hits=new Set();
    let cast=-1,first=-1,n=0;
    sim.onWeapon=(unit,x,special)=>{
      if(!special && cast<0 && unit?.id===(isPost(id)?drill.ally:id)){n++;first=sim.elapsed;}
    };
    sim.onFx=e=>{
      if(e.signature===id)cast=sim.elapsed;
      if(e.kind==='hit' && e.sourceId===id && e.from.side===1)hits.add(e.from);
    };
    drill.begin(instant);
    if(instant)drill.step(1/60);
    else for(let k=0;k<hz*1.8 && cast<0;k++) drill.step(1/hz);
    const check=(ok,what)=>{if(!ok)errors.add(side+' '+id+' '+(instant?'manual':'auto')+' '+what);};
    check(cast>=0 && cast<=(instant ? .017 : 1.8),'cast '+cast.toFixed(2));
    check(n===(instant?0:1),'basics '+n);
    if(!instant)check(first>0 && first<=.65 && cast-first>.6,'first '+first.toFixed(2));
    if([235,234,221,250,152].includes(id)) check(hits.size===4,'targets '+hits.size);
    worst=Math.max(worst,cast);
    rounds++;
  }
}
if(errors.size)console.error([...errors].join(', '));
assert.equal(errors.size,0);
console.log('PASS 108 cards, 30/60/120Hz, base/max, two immediate recasts, 4 deep hits', {rounds,worst});

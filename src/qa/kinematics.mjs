import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const bundle=await build({stdin:{contents:`
export { UNITS } from './src/data/units'
export { memoryStore,PlayerStore } from './src/state/PlayerStore'
export { CombatSim } from './src/engine/CombatSim'
export { motionCell } from './src/engine/motion'
export { layoutFor } from './src/data/motionLayout'
`,resolveDir:process.cwd()},platform:'node',bundle:true,format:'esm',write:false});
const {UNITS,memoryStore,PlayerStore,CombatSim,motionCell,layoutFor}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const rows=[];
for (const u of Object.values(UNITS)) {
  const s=new PlayerStore(()=> '2026-12-14',memoryStore(),true);
  s.switchFaction(u.faction);
  s.army.cards[u.id].mask=15;
  const g=new CombatSim(s,{mode:'practice',ai:false,banners:false});
  for(const t of g.towers){t.cd=90;t.hp=t.maxHp=100000;}
  if(u.id===154 || u.id===254) {
    const pulses=[];
    g.onMetric=(event,id)=>{ if (event==='skill' && id===u.id) pulses.push(g.elapsed); };
    const a=g.spawn(0,u.id,4,3);
    assert(a.post && a.fixed);
    for(let i=0;i<840;i++){
      g.tick(1/60);
      assert.equal(a.strikes,0);
      assert.deepEqual([a.x,a.z],[4,3]);
      if(i<839)assert(a.hp>0);
    }
    assert.equal(a.hp,0);
    const period=(u.id===154?2:3)*.78;
    assert.equal(pulses.length,Math.ceil(14/period));
    for(const [i,t] of pulses.entries())assert(Math.abs(t-i*period)<=1/60+1e-7);
    rows.push({id:u.id,post:true,period,pulses,bad:false});
    continue;
  }
  const b=g.towers[3], a=g.spawn(0,u.id,b.x,b.z+u.attackRange+2.3);
  g.units.splice(1);
  a.hp=a.maxHp=100000;
  const hits=[],cells=new Set();
  let start,finish,contact,tail=0;
  const l=layoutFor(u.rarity);
  g.onWeapon=(def,x,special)=>{
    if(def?.id!==u.id)return;
    if(special)contact=g.elapsed;
    hits.push({time:g.elapsed,special,cd:a.cd});
  };
  for(let i=0;i<900;i++){
    g.tick(1/60);
    const frame=motionCell(a);
    if(a.charging&&start===undefined)start=g.elapsed;
    if(a.casting && a.followThrough>0 && !a.swing)tail++;
    if(frame>=l.skill && frame<l.land)cells.add(frame);
    else if(contact){finish=g.elapsed;break;}
  }
  const basics=hits.findIndex(h=>h.special), sec=+(finish-start).toFixed(3);
  const gaps=hits.slice(1).map((h,j)=>+(h.time-hits[j].time-hits[j].cd).toFixed(4));
  const bad=basics<1||basics>2 || !tail || cells.size!==l.land-l.skill ||
    Math.abs(sec-(u.rarity===5?.92:.72))>.035 || !Number.isFinite(sec) ||
    gaps.some(d=>d<-.001||d>.017);
  rows.push({id:u.id,basics,sec,lead:+(contact-start).toFixed(3),tail,frames:cells.size,gaps,bad});
}
console.log('kinematics',rows.length,'actors',rows.filter(x=>x.bad).length,'failed');
if(process.env.OUT)writeFileSync(process.env.OUT,JSON.stringify(rows,null,2));
console.log(JSON.stringify(rows.filter(x=>x.bad).slice(0,5)));
assert.equal(rows.length,108);assert.equal(rows.filter(r=>r.post).length,2);assert(rows.every(x=>!x.bad));

import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {simulate} from './v47-simulation.mjs';

const dir=join(process.env.AF_QA_OUT||'qa-output','v47');
mkdirSync(dir,{recursive:true});
const med=a=>{a.sort((a,b)=>a-b);return +((a[(a.length-1)>>1]+a[a.length>>1])/2).toFixed(2)};
const out=[];
for(const stage of [1,0,10])
for(const rapid of (stage===1 ? [false,true]:[false]))
for(const faction of ['alliance','horde']){
 const n=stage===1?64:48;
 let rows=[];
 for(let slot=0;slot<4;slot++){
 const games=Array.from({length:n},(_,seed)=>simulate(faction,slot,rapid,stage,seed,stage===10?4.5:1,stage===1?seed%3!==0:seed%4===0));
 if(stage===1) assert(games.every(g=>g.breach!==null), 'tutorial did not finish');
 const row={faction,stage,rapid,slot,breach:med(games.map(g=>g.breach??180)),finish:med(games.map(g=>g.duration)),win:games.filter(g=>g.win).length,early:games.filter(g=>g.firstTower&&g.firstTower<24).length,n};
 rows.push(row);out.push({...row,games});
 }
 console.log(faction,stage,rapid,rows.map(x=>x.breach+'/'+x.finish+'/'+x.win+'w'+x.early+'e').join(' '));
}
writeFileSync(join(dir,'balance.json'), JSON.stringify(out));
for(const row of out.filter(r=>r.stage===1)){
  assert(row.breach>=22 && row.breach<=32,JSON.stringify([row.faction,row.slot,row.breach]));
  assert(row.finish>=50 && row.finish<=65);
  assert(row.win/row.n>=.92);
}
for(const stage of [0,10]){
  const rates=['alliance','horde'].map(f=>out.filter(r=>r.stage===stage && r.faction===f)
    .reduce((a,b)=>a+b.win,0)/192);
  assert(rates.every(v=>v>=(stage===10?.70:.90)),JSON.stringify(rates));
  assert(Math.abs(rates[0]-rates[1])<=.10);
  if(stage===10)assert(rates.every(v=>v<=.90));
  console.log('PASS',stage?'boss':'arena',rates);
}
console.log('PASS V47 balance',out.reduce((n,x)=>n+x.n,0));

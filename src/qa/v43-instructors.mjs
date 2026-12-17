import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { encode, decode } from '../../tools/pvp/replays.mjs';
import { build } from 'esbuild';
import WebSocket from 'ws';

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from './src/engine/PvpMatch';
  export * from './src/engine/PvpInstructors';
  export { formation, BONDS } from './src/data/bonds';
  export { healthy } from './src/data/rivals';
  export { UNITS, FIRST_BATTLE_DECK } from './src/data/units';
  export { FULL_CARD, FULL_COMMAND } from './src/data/talents';
`},bundle:true,write:false,format:'esm',platform:'node'});
const {army,Lockstep,instructors,rotation,Instructor,formation,BONDS,healthy,UNITS,FIRST_BATTLE_DECK,
  FULL_CARD,FULL_COMMAND}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const out=join(process.env.AF_QA_OUT||mkdtempSync(join(tmpdir(),'af-')),'v43');
mkdirSync(out,{recursive:true});
const foe=faction=>faction==='alliance'?'horde':'alliance';
const user=faction=>army({name:'远征者',deck:FIRST_BATTLE_DECK[faction],faction},true);
const bonds=new Set();
assert.equal(instructors.length,10);
for(const a of instructors){
  const deck=a.deck,team=formation(deck);
  assert(a.name.endsWith(' [AI]'));
  assert(!army(a,true).name.includes('[AI]'));
  assert.deepEqual(army(a,true).deck,deck);
  assert(healthy(deck)&&deck.includes(a.faction==='alliance'?244:136));
  assert.equal(team.size,3);
  for(const v of team.values()){assert(v.full);bonds.add(v.bond.name)}
  assert(a.levels.every(x=>x===9)&&a.masks.every(x=>x===FULL_CARD)&&a.command===FULL_COMMAND);
}
assert.deepEqual(bonds,new Set(BONDS.map(b=>b.name)));
for(const f of ['alliance','horde'])for(let seed=0;seed<30;seed++){
  const turns=Array.from({length:30},(_,i)=>rotation(f,seed,i));
  assert.equal(turns[0].profile.faction,foe(f));
  for(let i=0;i<=20;i++){
    assert.equal(new Set(turns.slice(i,i+10).map(t=>t.profile.name)).size,10);
    assert.equal(new Set(turns.slice(i,i+6).map(t=>t.arenaId)).size,6);
  }
}
function game(a,i) {
  const other=foe(a.faction);
  return new Lockstep({seed:2345678+i,players:[user(other),a],instructor:true,rule:'fair',
    arenaId:rotation(other,i,i).arenaId,banners:false,sigils:false});
}
// The first three priorities are tested separately from full 60 Hz games.
// Only the visible bridge incursion is varied. Hidden player state is unreadable.
for(const [id,check] of [[247,u=>u.canTargetAir],[114,u=>u.roleClass==='tank'],[243,u=>u.attackType==='magic']]){
  const g=game(instructors[0],0),s=g.sim,ai=new Instructor(g);
  s.queues[1].splice(0,4,204,202,206,244);
  const entry={side:0,x:4.2,z:-.1,hp:100,unit:UNITS[id],stealth:0};
  s.units.push(entry,{...entry,x:-4.2,z:-7,stealth:1});
  for(const a of [s.queues,s.elixir])Object.defineProperty(a,'0',{get(){throw Error('private information')}});
  let c;for(;g.tick<156&&!c;g.tick++)c=ai.next(-240);
  assert(c?.kind==='deploy'&&c.x>0&&c.z<0&&check(UNITS[c.id]),JSON.stringify({id,c}));
}
function play(a,i,verify,precise=false){
  const g=game(a,i),s=g.sim,ai=new Instructor(g);
  let last=-240,replyAt=-1,defenses=0;
  while(!s.result){
    if(g.tick===600){g.apply({side:0,tick:g.tick,kind:'emote',id:1});ai.onEmote()}
    if(g.tick%180===90){
      const slot=s.queues[0].findIndex((id,k)=>k<4&&UNITS[id].elixirCost<=s.elixir[0]);
      if(slot>=0)g.apply({side:0,tick:g.tick,kind:'deploy',slot,id:s.queues[0][slot],
        x:+((g.tick%360<180?4.2:-4.2)+(precise ? .15*Math.sin(g.tick) : 0)).toFixed(4),
        z:+(6.8+(precise ? .24*Math.cos(g.tick) : 0)).toFixed(4)});
    }
    const c=ai.next(last);
    if(c){
      const before=s.elixir[1];
      if(verify){
        assert.equal(c.tick,g.tick);assert.equal(c.side,1);
        if(c.kind==='deploy'){
          assert(c.slot<4&&c.id===s.queues[1][c.slot]&&before>=UNITS[c.id].elixirCost&&s.canDeploy(1,c.x,c.z));
          if(s.units.some(u=>u.side===0&&u.hp>0&&u.stealth<=0&&u.z<1.5&&u.x*c.x>=0))defenses++;
        }
      }
      if(!g.apply(c))throw Error('illegal order '+JSON.stringify(c));
      if(verify&&c.kind==='deploy')assert(Math.abs(before-s.elixir[1]-UNITS[c.id].elixirCost)<1e-6);
      if(c.kind==='emote'){
        if(verify)assert(g.tick-last>=240);
        last=g.tick;if(last>600&&replyAt<0)replyAt=last;
      }
    }
    g.advance(g.tick+1);
    if(g.tick>10802)throw Error('stalled');
  }
  if(!verify)return g.tick;
  const orders=g.log.filter(c=>c.side===1),messages=orders.filter(c=>c.kind==='emote'),arrows=orders.filter(c=>c.kind==='arrow');
  const moves=orders.filter(c=>c.kind==='deploy');
  const bytes=encode(g.record());
  const record=decode(bytes);
  assert.deepEqual(record,g.record());
  assert.equal(Lockstep.restore(record).hash(),g.hash());
  const row={name:a.name,tick:g.tick,hash:g.hash(),deploys:moves.length,defenses,replyAt,arrows:arrows.length,
    emotes:messages.map(c=>[c.tick,c.id]),bytes:bytes.length};
  console.log(JSON.stringify(row));
  assert(messages.length>=2&&messages.length<=4&&messages[0].tick>=150&&messages[0].tick<=270);
  assert.equal(messages[0].id,Number(a.faction==='alliance'));
  assert(replyAt>=675&&replyAt<=730&&[2,4].includes(messages.find(c=>c.tick===replyAt).id));
  assert(arrows.length===1&&arrows[0].tick>=960&&defenses>0);
  assert(moves.length>=3&&moves[0].z>=-8.5&&moves[0].z<=-6.5);
  assert(bytes.length<1100);
  return row;
}
const profiles=instructors.map((a,i)=>play(a,i,true));
const precise=instructors.map((a,i)=>play(a,i,true,true));

// Median of five complete warmed simulations. Includes both players' decisions,
// Lockstep.apply + CombatSim.tick; excludes assertions and replay decompression.
// Exercise the non-instrumented branch on every formation before sampling
// (the first validation pass also runs costly assertions on every command).
for(const [i,a] of instructors.entries())play(a,i,false);
for(const [i,a] of instructors.entries()){
  const runs=[];
  for(let n=0;n<5;n++){
    const start=process.cpuUsage();
    const ticks=play(a,i,false),elapsed=process.cpuUsage(start);
    assert.equal(ticks,profiles[i].tick);
    runs.push((elapsed.user+elapsed.system)/ticks);
  }
  const micros=runs.sort((x,y)=>x-y)[2];
  console.log('CPU',a.name,micros.toFixed(3),'us/tick');
  assert(micros<15);
  Object.assign(profiles[i],{micros,runs});
}

const lab=mkdtempSync(join(tmpdir(),'af-spar-')), db=join(lab,'replays.sqlite3'), origin='https://frontlines.invalid';
const server=spawn(process.execPath,['dist-pvp/server.mjs'],{
  env:{PATH:process.env.PATH,PVP_TEST:'local',PVP_ORIGIN:origin,PVP_DB:db,PVP_PORT:'0'},stdio:['ignore','pipe','inherit']
});
const closed=once(server,'exit');
const rows=()=>Number(execFileSync('python3',['-I','-c',
  'import sqlite3,sys;print(sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True).execute("select count(*) from replays").fetchone()[0])',db]));
const peers=[];
async function wait(check,label,timeout=5000){
  const start=Date.now();
  while(Date.now()-start<timeout){
    if(server.exitCode!==null)throw Error('lost test server');
    const ok=await check();if(ok)return ok;
    await delay(20);
  }
  throw Error(label);
}
async function duel(){
  const port=Number(String((await once(server.stdout,'data'))[0]).trim().split(' ').pop());
  const addr='127.0.0.1:'+port+'/pvp';
  const headers={'User-Agent':'v43-test'};
  const beacon=()=>fetch('http://'+addr,{headers}).then(r=>r.json());
  async function connect(){
    const ws=new WebSocket('ws://'+addr,{origin,headers});
    const p={ws,events:[],hashes:new Map(),send:m=>ws.send(JSON.stringify(m))};
    peers.push(p);
    ws.on('message',raw=>{
      const m=JSON.parse(raw);
      if(m.type==='state'){
        p.g=Lockstep.restore(m.data);
        if(m.preparing)p.send({type:'loaded',seed:p.g.match.seed});
      }else if(['cmd','audit','sync','end'].includes(m.type)){
        assert(p.g.advance(m.tick));
        if(m.type==='cmd')assert(p.g.apply(m));
        else assert.equal(m.hash,p.g.hash());
        if(m.type==='sync')p.hashes.set(m.tick,m.hash);
        if(m.type!=='end')return;
      }
      if(m.type==='reject')throw Error(m.reason);
      p.events.push(m);
    });
    await once(ws,'open');
    return p;
  }
  const a=await connect();
  a.send({type:'match',army:user('alliance'),preload:true,bg:false});
  await wait(()=>a.events.some(e=>e.type==='queue'),'queue');
  a.send({type:'spar'});
  await wait(()=>a.g?.tick>300,'AI opening');
  const during=await beacon(),old=a.g.match.seed;
  assert.deepEqual(during,{waiting:1,playing:0,online:1});
  assert(a.g.match.instructor&&a.g.log.some(c=>c.kind==='emote')&&a.g.log.some(c=>c.kind==='deploy'));
  const b=await connect();
  b.send({type:'match',army:user('horde'),preload:true,bg:true});
  await wait(()=>b.g?.tick>10,'human takeover');
  const real=await beacon();
  assert.deepEqual(real,{waiting:0,playing:2,online:2});
  const takeover=a.events.findIndex(e=>e.type==='preempt');
  assert(takeover>=0&&a.events[takeover+1].type==='seat'&&!a.g.match.instructor);
  assert(!a.events.some(e=>e.type==='end'));
  assert.equal(rows(),0);
  a.hashes.clear();
  a.send({type:'cmd',seed:old,kind:'surrender'});
  for(const p of [a,b])p.send({type:'cmd',kind:'emote',id:2});
  await wait(()=>b.g.tick>=7230,'240+ checkpoints',27000);
  assert.equal(b.g.log.length,2);
  b.send({type:'cmd',kind:'surrender'});
  await wait(()=>peers.every(p=>p.events.some(e=>e.type==='end')),'real settlement');
  const checkpoints=[...a.hashes.keys()].filter(t=>b.hashes.has(t));
  assert(checkpoints.length>=240);
  for(const t of checkpoints)assert.equal(a.hashes.get(t),b.hashes.get(t));
  assert.equal(rows(),1);
  const reader=await connect();
  reader.send({type:'replay',id:a.events.find(e=>e.type==='end').replay});
  const entry=await wait(()=>reader.events.find(e=>e.type==='replay'),'archive');
  assert.equal(Lockstep.restore(entry.data).hash(),b.g.hash());
  return {during,real,checkpoints:checkpoints.length,divergences:0,orphanArchives:0};
}
try{
  const takeover=await duel();
  writeFileSync(join(out,'instructors.json'),JSON.stringify({passed:true,profiles,precise,takeover},null,2));
  console.log('PASS 10 instructors',takeover);
}finally{
  for(const p of peers)p.ws.terminate();
  server.kill('SIGTERM');await closed;
  rmSync(lab,{recursive:true,force:true});
}

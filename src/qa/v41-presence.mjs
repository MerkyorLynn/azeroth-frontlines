import assert from 'node:assert/strict';
import { Presence } from '../../tools/pvp/presence.mjs';

let now=0;
const active=new Presence(()=>now);
const alice=active.key('192.0.2.3','browser A');
assert.equal(alice,active.key('192.0.2.3','browser A'));
assert.notEqual(alice,new Presence().key('192.0.2.3','browser A'));
assert.match(alice,/^[a-f0-9]{32}$/);
active.touch(alice);
active.touch(alice);
assert.equal(active.size,1);
active.touch(active.key('192.0.2.3','browser B'));
active.touch(active.key('192.0.2.4','browser A'));
assert.equal(active.size,3);
now=89999;
active.touch(alice);
assert.equal(active.size,3);
now=90000;
assert.equal(active.size,1);
now=179999;
assert.equal(active.size,0);
for(let i=0;i<2049;i++)active.touch(active.key('192.0.2.1','test-'+i));
assert.equal(active.size,2048);
now+=90000;
active.prune();
assert.equal(active.size,0);
console.log('PASS anonymous presence, per-process salts, rotation, cutoff and 2048 limit');

const {build}=await import('esbuild');
const out=await build({stdin:{resolveDir:process.cwd(),contents:`
  export {CombatSim} from './src/engine/CombatSim';
  export {PlayerStore,memoryStore} from './src/state/PlayerStore';
`},platform:'node',format:'esm',bundle:true,write:false});
const {CombatSim,PlayerStore,memoryStore}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
for(const unlock of [true,false])for(const nextDay of [true,false])for(const settled of [true,false]){
  let date='2026-04-01';
  const db=memoryStore(),store=new PlayerStore(()=>date,db,unlock);
  const sim=new CombatSim(store,{mode:'campaign',stage:1,ai:false,seed:9});
  const original=store.data.skyArrowCount;
  assert(sim.fireSkyArrow());assert.equal(store.data.skyArrowCount,original-1);
  if(settled)sim.settle(false,'认输');
  if(nextDay){date='2026-04-02';store.daily()}
  const before=store.data.skyArrowCount;
  sim.releaseForMatch();sim.releaseForMatch();
  const restored=new PlayerStore(()=>date,db,unlock);
  assert.equal(restored.data.skyArrowCount,before+Number(!settled&&(unlock||!nextDay)));
  assert.equal(restored.data.days.find(day=>day.date==='2026-04-01').arrowsUsed,Number(settled));
  assert.equal(restored.data.history.length,Number(settled));
}
console.log('PASS 8 interrupted, settled, idempotent, day-rollover arrow cases');

// Verify wire behavior on an ephemeral, isolated server as well as the map.
import { spawn } from 'node:child_process';
import { mkdtempSync,rmSync,statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import WebSocket from 'ws';

const dir=mkdtempSync(join(tmpdir(),'af-presence-'));
const origin='https://frontlines.invalid';
const worker=spawn(process.execPath,['dist-pvp/server.mjs'],{
  env:{PVP_ORIGIN:origin,PVP_PORT:'0',PVP_DB:join(dir,'replays.sqlite3')},stdio:['ignore','pipe','inherit']
});
const sockets=[];
try{
  const [chunk]=await once(worker.stdout,'data',{signal:AbortSignal.timeout(10000)});
  const port=String(chunk).match(/afpvp ready (\d+)/)[1];
  const url=`http://127.0.0.1:${port}/azeroth-frontlines/pvp`;
  const request=(ua,extra={},method='GET')=>fetch(url,{method,headers:{origin,'User-Agent':ua,...extra}});
  const check=async n=>{
    const response=await request('alpha');
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{online:n,waiting:0,playing:0});
  };
  assert.equal((await request('head',{},'HEAD')).status,200);
  for(const h of [{origin:'https://other.invalid'},{'sec-fetch-site':'cross-site'},{'x-af-probe':'bad'}]){
    assert.equal((await request('rejected',h)).status,403);
  }
  await check(1);await check(1);
  for(const [ua,n] of [['alpha',1],['beta',2]]){
    const ws=new WebSocket(url.replace('http:','ws:'),{origin,headers:{'User-Agent':ua}});
    sockets.push(ws);
    const [msg]=await once(ws,'message',{signal:AbortSignal.timeout(5000)});
    assert.deepEqual(JSON.parse(String(msg)),{type:'hello',roomSpar:true,online:n,waiting:0,playing:0});
    await check(n);
    if (ua==='alpha') {
      // The HTTP listener can start before the SQLite worker opens the file.
      // Finish a valid read on the empty archive before tearing down its directory.
      const reply=once(ws,'message',{signal:AbortSignal.timeout(5000)});
      ws.send(JSON.stringify({type:'replay',id:'0'.repeat(24)}));
      assert.deepEqual(JSON.parse(String((await reply)[0])),{type:'reject',reason:'replay'});
      assert(statSync(join(dir,'replays.sqlite3')).size>0);
    }
    ws.close();await once(ws,'close');
  }
  await check(2);
  assert.equal((await request('beta')).status,200);await check(2);
  assert.equal((await request('gamma')).status,200);await check(3);
  console.log('PASS same-origin GET and WS deduplication, HEAD, 403, no private fields');
}finally{
  for(const ws of sockets)ws.terminate();
  if(worker.exitCode===null&&worker.signalCode===null){worker.kill();await once(worker,'exit')}
  rmSync(dir,{recursive:true,force:true});
}

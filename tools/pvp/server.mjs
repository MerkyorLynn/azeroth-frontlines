import { createServer } from 'node:http';
import { chmodSync, readFileSync } from 'node:fs';
import { randomInt, randomBytes, createHash } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Lockstep, army } from '../../src/engine/PvpMatch.ts';
import { ARENAS } from '../../src/data/arenas.ts';
import { Presence } from './presence.mjs';
import { archive } from './replays.mjs';

const env=process.env, socket=env.PVP_SOCKET;
const labs=!socket&&env.PVP_TEST==='local';
const port=Number(env.PVP_PORT||8787);
const origins=new Set((env.PVP_ORIGIN||'http://localhost:4173').split(',').map(x=>new URL(x.trim()).origin));
const db=archive(env.PVP_DB||'replays.sqlite3');
const rooms=new Map(), waiting=new Set(), counts=new Map(), clients=new Set();
// The optional, short-lived smoke lane has no access to the public queue.
// Its digest lives beside the runtime socket, never in a URL or web bundle.
const testWaiting=new Set();
const activity=new Presence();
setInterval(()=>activity.prune(),30000).unref();
function lane(req,ws=false){
  const protocol=req.headers['sec-websocket-protocol'];
  const token=ws ? protocol?.slice(3) : req.headers['x-af-probe'];
  if((ws?protocol:token)===undefined)return false;
  if(!socket || (ws && !protocol.startsWith('qa.')) || !/^[a-f0-9]{64}$/.test(token))return null;
  try{
    const [digest,until]=readFileSync(socket+'.probe','utf8').trim().split(' ');
    if(Date.now()<Number(until) && digest===createHash('sha256').update(token).digest('hex'))return true;
  }catch{}
  return null;
}
const line=probe=>probe?testWaiting:waiting;
function beacon(probe){
  let online=0,playing=0;
  for(const w of clients){
    if(w.probe!==probe||w.readyState!==1)continue;
    online++;
    if(w.side<2&&(w.room?.phase==='battle'||w.room?.phase==='countdown'))playing++;
  }
  const queued=line(probe).size;
  return {online:Math.max(online,queued+playing,probe?0:activity.size),waiting:queued,playing};
}
const clock=()=>performance.now(), secret=()=>randomBytes(18).toString('base64url');
const send=(w,m)=>{
  if(w?.readyState!==1)return;
  if(w.bufferedAmount>262144)return w.terminate();
  w.send(JSON.stringify(m));
};
function broadcast(r,m) {
  for(const p of r.seats)send(p?.ws,m);
  for(const w of r.watch)send(w,m);
}
const reject=(w,reason)=>send(w,{type:'reject',reason});
function info(r) {
  return {type:'room',room:r.id,options:r.options,quick:r.quick,phase:r.phase,
    seats:r.seats.map(p=>p?{army:p.army,ready:p.ready,connected:!!p.ws,rtt:p.ws?.rtt??0}:null),
    spectators:r.watch.size};
}
function open(quick=false){
  if(rooms.size>=256)throw Error('战场已满');
  let id;
  do id=String(randomInt(1000,10000));while(rooms.has(id));
  const r={id,quick,seats:[null,null],watch:new Set(),phase:'room',updated:clock(),
    options:{rule:'fair',arenaId:ARENAS[quick?randomInt(6):0].id,banners:false,sigils:false}};
  rooms.set(id,r);
  return r;
}
function remove(r,reason) {
  rooms.delete(r.id);
  broadcast(r,{type:'gone',reason});
  for(const w of [...r.watch,...r.seats.map(p=>p?.ws)])if(w)w.room=null;
  r.watch.clear();
}
function snapshot(w,r) {
  if(r.phase==='battle'||r.phase==='end'||r.phase==='countdown'||r.phase==='saving'){
    send(w,{type:'state',data:r.game.record(),phase:r.phase,replay:r.replay,preparing:!!r.prepareUntil,ms:r.prepareUntil?0:Math.max(0,r.start-clock())});
  }
}
function join(w,r,side,a,previous) {
  if(side===2) {
    if(r.watch.size>=20)throw Error('旁观席已满');
    r.watch.add(w);
  }else{
    const p=previous??{army:a,token:secret(),ready:false,lastEmote:-240};
    const old=p.ws;
    p.ws=w;p.until=0;r.seats[side]=p;
    if(r.prepareUntil)p.loaded=!w.preload;
    if(old&&old!==w){old.room=null;old.close(4001)}
  }
  w.room=r;w.side=side;
  send(w,{type:'seat',side,room:r.id,token:r.seats[side]?.token});
  broadcast(r,info(r));snapshot(w,r);
}
function start(r){
  const players=r.seats.map(p=>army(p.army,r.options.rule==='fair'));
  r.game=new Lockstep({...r.options,players,seed:randomInt(0x7fffffff)});
  r.replay='';r.bytes=0;
  for(const p of r.seats){p.ready=false;p.lastEmote=-240;p.loaded=!p.ws.preload}
  // Older clients have no asset receipt. Only opted-in combatants hold the start.
  r.prepareUntil=r.seats.every(p=>p.loaded)?0:clock()+30000;
  r.start=r.prepareUntil?0:clock()+(labs?80:3000);
  r.phase='countdown';
  broadcast(r,info(r));
  broadcast(r,{type:'state',phase:r.phase,data:r.game.record(),preparing:!!r.prepareUntil,
    ms:r.prepareUntil?0:Math.ceil(r.start-clock())});
}
async function finish(r) {
  if(r.phase!=='battle')return;
  r.phase='saving';
  const data=r.game.record(),id=secret();
  try{r.bytes=await db.save(id,data);r.replay=id}catch{console.error('Archive failed')}
  r.phase='end';r.updated=clock();
  broadcast(r,{type:'end',tick:data.tick,hash:data.hash,replay:r.replay,bytes:r.bytes});
  broadcast(r,info(r));
}
function order(w,m,r,p) {
  const game=r.game;
  const c={tick:game.tick,side:w.side,kind:m.kind};
  switch(m.kind) {
    case 'deploy':
      if(!Number.isInteger(m.slot)||m.slot<0||m.slot>3||!Number.isInteger(m.id)||
        !Number.isFinite(m.x)||!Number.isFinite(m.z)||!game.sim.canDeploy(w.side,m.x,m.z))return reject(w,'zone');
      Object.assign(c,{id:m.id,slot:m.slot,x:Math.round(m.x*10000)/10000,z:Math.round(m.z*10000)/10000});
      break;
    case 'emote':
      if(game.tick-p.lastEmote<240)return reject(w,'cooldown');
      c.id=m.id;break;
    case 'banner':c.lane=m.lane;break;
    case 'surrender':case 'arrow':break;
    default:return reject(w,'invalid');
  }
  if(!game.apply(c))return reject(w,'invalid');
  if(c.kind==='emote')p.lastEmote=c.tick;
  broadcast(r,{type:'cmd',...c});
  if(game.sim.result)void finish(r);
}
async function receive(w,m) {
  if(!m||typeof m.type!=='string')return reject(w,'invalid');
  if(m.type==='ping'){
    w.rtt=Number.isFinite(m.rtt)?Math.min(9999,Math.max(0,Math.round(m.rtt))):0;
    return send(w,{type:'pong',at:Number(m.at),...beacon(w.probe)});
  }
  if(m.preload===true)w.preload=true;
  const r=w.room,now=clock();
  if(!r) {
    const waiting=line(w.probe);
    if(m.type==='cancel'){waiting.delete(w);return send(w,{type:'cancelled'})}
    if(waiting.has(w))return reject(w,'queued');
    if(m.type==='replay'){
      if(typeof m.id!=='string'||!/^[\w-]{24}$/.test(m.id)||now-w.readAt<1000)return reject(w,'replay');
      w.readAt=now;
      const data=await db.load(m.id);
      return data?send(w,{type:'replay',id:m.id,data}):reject(w,'replay');
    }
    if(m.type==='resume'||m.type==='join') {
      const room=rooms.get(m.room);
      if(!room||room.probe!==w.probe)return reject(w,'missing');
      if(m.type==='resume'){
        const i=room.seats.findIndex(p=>p&&p.token===m.token);
        if(i<0||room.seats[i].until&&room.seats[i].until<now)return reject(w,'expired');
        return join(w,room,i,null,room.seats[i]);
      }
      if(room.seats[1]||room.phase!=='room')return join(w,room,2);
      return join(w,room,1,army(m.army,false));
    }
    if(m.type==='create') {
      const a=army(m.army,false);
      const created=open(); created.probe=w.probe;
      return join(w,created,0,a);
    }
    if(m.type==='match'){
      if(now-(w.queuedAt??-Infinity)<500)return reject(w,'queued');
      w.queuedAt=now;
      w.army=army(m.army,true);
      let opponent;
      for(const candidate of waiting){
        if(candidate.readyState===1){opponent=candidate;break}
        waiting.delete(candidate);
      }
      if(!opponent){waiting.add(w);return send(w,{type:'queue'})}
      const room=open(true);room.probe=w.probe;
      waiting.delete(opponent);
      join(opponent,room,0,opponent.army);
      join(w,room,1,w.army);
      return start(room);
    }
    return reject(w,'invalid');
  }
  if(m.type==='resync'){
    if(now-w.lastSync<500)return;
    w.lastSync=now;return snapshot(w,r);
  }
  const p=r.seats[w.side];
  if(!p||p.ws!==w)return reject(w,'spectator');
  if(m.type==='loaded'){
    if(r.prepareUntil&&m.seed===r.game.match.seed)p.loaded=true;
    return;
  }
  if(r.phase==='battle'&&m.type==='cmd')return order(w,m,r,p);
  if(r.phase!=='room'&&r.phase!=='end')return reject(w,'locked');
  if(m.type==='options'&&w.side===0&&!r.quick){
    if(!['free','fair'].includes(m.rule)||!ARENAS.some(a=>a.id===m.arenaId))return reject(w,'options');
    r.options={rule:m.rule,arenaId:m.arenaId,sigils:m.sigils===true,banners:m.banners===true||m.sigils===true};
    for(const s of r.seats)if(s)s.ready=false;
  }else if(m.type==='army'||m.type==='ready'){
    p.army=army(m.army,r.quick);
    p.ready=m.type==='ready'&&m.ready===true;
  }else return reject(w,'invalid');
  r.updated=now;
  if(r.seats.every(s=>s?.ready&&s.ws))return start(r);
  broadcast(r,info(r));
}

const paths=new Set(['/pvp','/azeroth-frontlines/pvp']);
const web=createServer((req,res)=>{
  if(!paths.has(req.url))return res.writeHead(404).end();
  if(req.method!=='GET'&&req.method!=='HEAD')return res.writeHead(405,{Allow:'GET, HEAD'}).end();
  const probe=lane(req);
  if(probe===null)return res.writeHead(403).end();
  const source=req.headers.origin,site=req.headers['sec-fetch-site'];
  if((source&&!origins.has(source))||(site&&site!=='same-origin'&&site!=='none'))
    return res.writeHead(403).end();
  if(!probe&&req.method==='GET'){
    const ip=socket?req.headers['x-real-ip']:req.socket.remoteAddress;
    if(ip)activity.touch(activity.key(ip,req.headers['user-agent']));
  }
  const body=JSON.stringify(beacon(probe));
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'Content-Length':Buffer.byteLength(body)});
  res.end(req.method==='HEAD'?undefined:body);
});
const ws=new WebSocketServer({noServer:true,maxPayload:2048,perMessageDeflate:false});
web.on('upgrade',(req,s,head)=>{
  const ip=socket?req.headers['x-real-ip']:s.remoteAddress;
  const address=activity.key(ip),peer=activity.key(ip,req.headers['user-agent']);
  const probe=lane(req,true);
  if(probe===null || !ip || !origins.has(req.headers.origin) || !paths.has(req.url) ||
    (counts.get(address)||0)>=12 || clients.size>=512) return s.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  ws.handleUpgrade(req,s,head,w=>{
    counts.set(address,1+(counts.get(address)||0));clients.add(w);
    let budget=24,last=clock();
    Object.assign(w,{probe,lastSync:-Infinity,readAt:-Infinity,alive:true});
    w.on('error',()=>w.terminate());
    if(!probe)activity.touch(peer);
    w.on('pong',()=>{w.alive=true;if(!probe)activity.touch(peer)});
    w.on('message',(raw,binary)=>{
      const now=clock();
      budget=Math.min(24,budget+(now-last)*.012)-1;last=now;
      if(binary||budget<0)return w.close(1008);
      try{void receive(w,JSON.parse(raw.toString())).catch(()=>reject(w,'invalid'))}
      catch{reject(w,'invalid')}
    });
    w.on('close',()=>{
      if(!probe)activity.touch(peer);
      if(counts.get(address)===1)counts.delete(address);else counts.set(address,counts.get(address)-1);
      clients.delete(w);line(probe).delete(w);
      const r=w.room;if(!r)return;
      r.watch.delete(w);
      const p=r.seats[w.side];
      if(p?.ws===w){p.ws=null;p.ready=false;p.until=clock()+15000}
      broadcast(r,info(r));
    });
    send(w,{type:'hello',...beacon(probe)});
  });
});
setInterval(()=>{for(const w of clients){
  if(!w.alive)w.terminate();
  else {w.alive=false;w.ping()}
}},10000).unref();

function step(r,now){
  if(r.phase==='countdown' && r.prepareUntil){
    if(now>=r.prepareUntil)return remove(r,'战场资源准备超时，请检查网络后重试');
    if(r.seats.every(p=>p.loaded&&p.ws?.readyState===1)){
      r.prepareUntil=0;
      const ms=labs?80:3000;
      r.start=now+ms;
      broadcast(r,{type:'counting',ms});
    }
  }
  if(r.phase==='countdown'&&!r.prepareUntil&&now>=r.start){r.phase='battle';broadcast(r,{type:'go'})}
  if(r.phase==='saving')return;
  for(let side=0;side<2;side++){
    const p=r.seats[side];
    if(!p||!p.until||now<p.until)continue;
    if(r.phase==='battle'){
      const c={tick:r.game.tick,side,kind:'timeout'};
      r.game.apply(c);broadcast(r,{type:'cmd',...c});
      p.until=now+15000;
      return void finish(r);
    }
    if(!side||r.phase!=='room')return remove(r);
    r.seats[side]=null;
    broadcast(r,info(r));
  }
  if(r.phase!=='battle'){
    if(now-r.updated>(r.phase==='end'?180000:600000))remove(r);
    return;
  }
  const g=r.game,s=g.sim;
  const target=Math.min(g.tick+12,Math.floor((now-r.start)*.06*(labs?8:1)));
  while(g.tick<target&&!s.result){
    g.advance(g.tick+1);
    if(labs)broadcast(r,{type:'audit',tick:g.tick,units:s.units.map(a=>[a.x,a.z,a.hp]),towerHp:s.towers.map(a=>a.hp),elixir:s.elixir,crowns:s.crowns,hash:g.hash()});
    if(g.tick%30===0)broadcast(r,{type:'sync',tick:g.tick,hash:g.hash(),unitCount:s.units.length,
      towerHp:s.towers.map(t=>t.hp),elixir:s.elixir,crowns:s.crowns});
    else if(!labs)broadcast(r,{type:'frame',tick:g.tick});
  }
  if(s.result)void finish(r);
}
setInterval(()=>{
  const now=clock();
  for(const r of rooms.values()){
    try{step(r,now)}catch{console.error('Room aborted');remove(r)}
  }
},8);
if(socket)web.listen(socket,()=>{chmodSync(socket,0o660);console.log('afpvp ready')});
else web.listen(port,'127.0.0.1',()=>console.log('afpvp ready',web.address().port));

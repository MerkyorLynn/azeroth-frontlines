import { createServer } from 'node:http';
import { chmodSync, readFileSync } from 'node:fs';
import { randomInt, randomBytes, createHash } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Lockstep, army } from '../../src/engine/PvpMatch.ts';
import { Instructor, rotation } from '../../src/engine/PvpInstructors.ts';
import { ARENAS } from '../../src/data/arenas.ts';
import { Presence } from './presence.mjs';
import { archive, encode, decode } from './replays.mjs';

const env=process.env, socket=env.PVP_SOCKET;
const labs=!socket&&env.PVP_TEST==='local';
const port=Number(env.PVP_PORT||8787);
const origins=new Set((env.PVP_ORIGIN||'http://localhost:4173').split(',').map(x=>new URL(x.trim()).origin));
const db=archive(env.PVP_DB||'replays.sqlite3');
const rooms=new Map(), waiting=new Set(), counts=new Map(), clients=new Set();
// The optional, short-lived smoke lane has no access to the public queue.
// Its digest lives beside the runtime socket, never in a URL or web bundle.
const testWaiting=new Set();
// Exercise the production codec without inserting smoke replays into the archive.
const smokeRecords=new Map();
function saveSmoke(id,data){
  const bytes=encode(data);
  if(smokeRecords.size>=32)smokeRecords.delete(smokeRecords.keys().next().value);
  smokeRecords.set(id,bytes);
  return bytes.length;
}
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
    if(w.side<2&&!w.room?.bot&&(w.room?.phase==='battle'||w.room?.phase==='countdown'))playing++;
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
  return {type:'room',room:r.id,bot:!!r.bot,options:r.options,quick:r.quick,phase:r.phase,
    seats:r.seats.map(p=>p?{army:p.army,ready:p.ready,connected:!!p.ws||!!p.bot,rtt:p.ws?.rtt??0}:null),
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
  if(r.home && r.seats[0]?.ws?.home===r.home)return backToRoom(r.seats[0].ws);
  if(r.seats[0]?.ws?.home===r)exitPractice(r.seats[0].ws);
  if(r.bot)line(r.probe).delete(r.seats[0]?.ws);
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
function join(w,r,side,a,previous,hold=false) {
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
  send(w,{type:'seat',side,room:r.id,bot:!!r.bot,friendWarm:!!r.home,token:r.bot?undefined:r.seats[side]?.token});
  if(!hold)broadcast(r,info(r));
  snapshot(w,r);
}
function start(r){
  const players=r.seats.map(p=>army(p.army,r.options.rule==='fair'));
  if(r.bot)players[1].name=r.seats[1].army.name;
  r.game=new Lockstep({...r.options,players,seed:randomInt(0x7fffffff),instructor:r.bot||undefined});
  if(r.bot)r.driver=new Instructor(r.game);
  r.replay='';r.bytes=0;
  for(const p of r.seats){p.ready=!!p.bot;p.lastEmote=-240;p.loaded=p.bot||!p.ws.preload}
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
  if(r.home)return backToRoom(r.seats[0].ws);
  r.phase='saving';
  const data=r.game.record(),id=secret();
  try{r.bytes=r.probe?saveSmoke(id,data):await db.save(id,data);r.replay=id}catch{console.error('Archive failed')}
  if(rooms.get(r.id)!==r)return;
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
  if(!commit(r,p,c))return reject(w,'invalid');
  if(r.bot&&c.kind==='emote')r.driver.onEmote();
  if(game.sim.result)void finish(r);
}
function commit(r,p,c){
  if(c.kind==='emote'&&c.tick-p.lastEmote<240)return false;
  if(!r.game.apply(c))return false;
  if(c.kind==='emote')p.lastEmote=c.tick;
  broadcast(r,{type:'cmd',...c});
  return true;
}
// Keep the real socket in its own lane. No fake WebSocket, disconnect timer,
// resumption token or surrender is needed for a disposable instructor room.
function detach(w){
  const r=w.room;
  if(!r?.bot || r.seats[0]?.ws!==w)return;
  rooms.delete(r.id);
  r.seats[0].ws=null;
  w.room=null;
  for(const viewer of r.watch){viewer.room=null;send(viewer,{type:'gone',reason:'陪练结束'})}
  r.watch.clear();
}
// The waiting room owns the original token and options. Private practice
// never enters the public queue, resolves a ranked result or writes a replay.
function exitPractice(w){
  const home=w.home;
  detach(w);
  w.home=null;
  w.room=home;
  home.updated=clock();
  return home;
}
function backToRoom(w,by=''){
  const home=exitPractice(w);
  send(w,{type:'preempt',friend:true,by});
  join(w,home,0,null,home.seats[0],!!by);
}
function spar(w,home=null){
  if(w.room)detach(w);
  const r=open(true);
  if(home){
    w.home=home;
    r.home=home;
    home.updated=clock();
    home.seats[0].ready=false;
    w.army=army(home.seats[0].army,true);
  }
  w.rotation??=randomInt(30000);
  const {profile,arenaId}=rotation(w.army.faction,w.rotation,w.round??0);
  w.round=(w.round??0)+1;
  r.options.arenaId=arenaId;
  r.probe=w.probe;r.bot=true;
  r.seats[1]={army:profile,bot:true,ready:true,loaded:true,lastEmote:-240};
  join(w,r,0,w.army);
  start(r);
}
function foreground(w,on){
  w.bg=!on;
  w.foregroundAt=clock();
}
async function receive(w,m) {
  if(!m||typeof m.type!=='string')return reject(w,'invalid');
  if(m.type==='ping'){
    w.rtt=Number.isFinite(m.rtt)?Math.min(9999,Math.max(0,Math.round(m.rtt))):0;
    return send(w,{type:'pong',at:Number(m.at),...beacon(w.probe)});
  }
  if(m.preload===true)w.preload=true;
  const r=w.room,now=clock();
  const waiting=line(w.probe);
  if(waiting.has(w)){
    if(m.type==='cancel'){
      detach(w);waiting.delete(w);return send(w,{type:'cancelled'});
    }
    if(m.type==='bg'){
      if(m.bg===true&&r?.bot&&r.phase==='countdown'){
        detach(w);send(w,{type:'queue'});
      }
      foreground(w,m.bg===false);return;
    }
    if(m.type==='spar'&&(!r||r.phase==='end'))return spar(w);
  }
  if(!r) {
    if(m.type==='cancel'){waiting.delete(w);return send(w,{type:'cancelled'})}
    if(waiting.has(w))return reject(w,'queued');
    if(m.type==='replay'){
      if(typeof m.id!=='string'||!/^[\w-]{24}$/.test(m.id)||now-w.readAt<1000)return reject(w,'replay');
      w.readAt=now;
      const data=w.probe?(smokeRecords.has(m.id)?decode(smokeRecords.get(m.id)):null):await db.load(m.id);
      return data?send(w,{type:'replay',id:m.id,data}):reject(w,'replay');
    }
    if(m.type==='resume'||m.type==='join') {
      const room=rooms.get(m.room);
      if(!room||room.probe!==w.probe||(room.bot&&m.type==='resume'))return reject(w,'missing');
      if(m.type==='resume'){
        const i=room.seats.findIndex(p=>p&&p.token===m.token);
        if(i<0||room.seats[i].until&&room.seats[i].until<now)return reject(w,'expired');
        const owner=room.seats[i].ws;
        if(owner?.home===room)exitPractice(owner);
        return join(w,room,i,null,room.seats[i]);
      }
      if(room.seats[1]||room.phase!=='room')return join(w,room,2);
      const guest=army(m.army,false);
      const host=room.seats[0].ws;
      const returning=host?.home===room;
      if(returning)backToRoom(host,guest.name);
      if(returning)send(w,{type:'friend-arrived'});
      return join(w,room,1,guest);
    }
    if(m.type==='create') {
      const a=army(m.army,false);
      const created=open(); created.probe=w.probe;
      return join(w,created,0,a);
    }
    if(m.type==='match'||m.type==='spar'){
      if(now-(w.queuedAt??-Infinity)<500)return reject(w,'queued');
      w.queuedAt=now;
      w.army=army(m.army??w.army,true);
      foreground(w,m.bg===false); // old clients never opt into auto-sparring
      let opponent;
      for(const candidate of waiting){
        if(candidate!==w&&candidate.readyState===1){opponent=candidate;break}
        waiting.delete(candidate);
      }
      if(!opponent){
        waiting.add(w);
        if(m.type==='spar')return spar(w);
        return send(w,{type:'queue'});
      }
      const displaced=opponent.room?.bot;
      if(displaced)detach(opponent);
      const room=open(true);room.probe=w.probe;
      waiting.delete(opponent);waiting.delete(w);
      if(displaced)send(opponent,{type:'preempt',by:w.army.name});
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
  if(m.type==='room-spar'){
    if(w.home || w.side!==0 || r.quick || r.phase!=='room' || r.seats[1] || m.room!==r.id)return;
    p.army=army(m.army,false);
    return spar(w,r);
  }
  if(m.type==='room-return'){
    if(w.home && r.home===w.home && m.room===r.id)return backToRoom(w);
    return;
  }
  if(m.type==='loaded'){
    if(r.prepareUntil&&m.seed===r.game.match.seed)p.loaded=true;
    return;
  }
  if(m.type==='cmd'&&m.seed!==undefined&&m.seed!==r.game?.match.seed)return;
  if(r.phase==='battle'&&m.type==='cmd')return order(w,m,r,p);
  if(r.bot||r.phase!=='room'&&r.phase!=='end')return reject(w,'locked');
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
      if(w.home)exitPractice(w);
      const r=w.room;if(!r)return;
      if(r.bot&&w.side===0)return detach(w);
      r.watch.delete(w);
      const p=r.seats[w.side];
      if(p?.ws===w){p.ws=null;p.ready=false;p.until=clock()+15000}
      broadcast(r,info(r));
    });
    send(w,{type:'hello',roomSpar:true,...beacon(probe)});
  });
});
setInterval(()=>{for(const w of clients){
  if(!w.alive)w.terminate();
  else {w.alive=false;w.ping()}
}},10000).unref();

function step(r,now){
  if(r.phase==='countdown' && r.prepareUntil){
    if(now>=r.prepareUntil)return remove(r,'战场资源准备超时，请检查网络后重试');
    if(r.seats.every(p=>p.loaded&&(p.bot||p.ws?.readyState===1))){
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
    if(r.seats[0]?.ws?.home===r)return;
    if(!r.bot&&now-r.updated>(r.phase==='end'?180000:600000))remove(r);
    return;
  }
  const g=r.game,s=g.sim;
  const target=Math.min(g.tick+12,Math.floor((now-r.start)*.06*(labs?8:1)));
  while(g.tick<target&&!s.result){
    if(r.bot){
      const p=r.seats[1],c=r.driver.next(p.lastEmote);
      if(c&&!commit(r,p,c))throw Error('invalid instructor command');
    }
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
  for(const lane of [waiting,testWaiting])for(const w of lane){
    if(w.readyState!==1||w.bg||w.room||now-w.foregroundAt<6000)continue;
    try{spar(w)}catch{lane.delete(w);reject(w,'busy')}
  }
  for(const r of rooms.values()){
    try{step(r,now)}catch{console.error('Room aborted');remove(r)}
  }
},8);
if(socket)web.listen(socket,()=>{chmodSync(socket,0o660);console.log('afpvp ready')});
else web.listen(port,'127.0.0.1',()=>console.log('afpvp ready',web.address().port));

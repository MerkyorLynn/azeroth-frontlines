// Fixed-step contract test. The shipped server listens on a random loopback port,
// with no connection to a preview site, collector, production DB or external clock.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';

const require = createRequire(resolve('package.json'));
const WebSocket = require('ws');
const { outputFiles } = await require('esbuild').build({
  stdin:{ resolveDir:process.cwd(), contents:`
    export { Lockstep } from './src/engine/PvpMatch';
    export { DeploymentOrder } from './src/engine/DeploymentOrder';
    export { BRIDGE_X } from './src/engine/geometry';
    export { PvpView } from './src/ui/PvpView';
    export { ARENAS } from './src/data/arenas';
    export { FIRST_BATTLE_DECK, UNITS } from './src/data/units';
    export { FULL_CARD, FULL_COMMAND } from './src/data/talents';
  ` }, bundle:true, write:false, platform:'node', format:'esm',
});
const { Lockstep, DeploymentOrder, BRIDGE_X, PvpView, ARENAS, FIRST_BATTLE_DECK, UNITS, FULL_CARD, FULL_COMMAND } =
  await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
const lab = mkdtempSync(join(tmpdir(), 'af-duel-'));
const db = join(lab, 'local.sqlite3'), origin = 'https://frontlines.invalid';
const server = spawn(process.execPath, ['dist-pvp/server.mjs'], {
  env:{ PATH:process.env.PATH, PVP_TEST:'local', PVP_DB:db, PVP_PORT:'0', PVP_ORIGIN:origin },
  stdio:['ignore','pipe','pipe'],
});
const peers = new Set();
const stats = { matches:[], rejections:{}, rateLimit:false, frames:0, directAudits:0, sync:0, recovered:0 };
let url, errors='', failure;
server.stderr.on('data', b=>errors+=b.toString());
const start=performance.now();
async function until(check,label,timeout=3500) {
  const at=performance.now();
  for (;;) {
    if (failure) throw failure;
    assert.equal(server.exitCode,null,'server exited: '+errors);
    const value=check();
    if(value)return value;
    assert(performance.now()-at<timeout,'Timed out: '+label+' '+errors);
    await delay(3);
  }
}
function army(faction,name,max=false,deck=FIRST_BATTLE_DECK[faction]) {
  return { name, faction, deck:[...deck], levels:Array(8).fill(max?15:1),
    masks:Array(8).fill(max?FULL_CARD:0), command:max?FULL_COMMAND:0 };
}
const leveled = a=>({...a, levels:Array(8).fill(9), masks:Array(8).fill(FULL_CARD), command:FULL_COMMAND});
const point=(side,x,z)=>side?{x:-x,z:-z}:{x,z};
const seq=[0,1];
function verifyFrame(game,m) {
  assert.equal(m.tick,game.tick+1);
  assert(game.advance(m.tick));
  const s=game.sim;
  assert.equal(game.hash(),m.hash,'checksum '+m.tick);
  assert.deepEqual(s.elixir,m.elixir);
  assert.deepEqual(s.crowns,m.crowns);
  assert.deepEqual(s.towers.map(t=>t.hp),m.towerHp);
  // Compare IEEE values before rounding to the checksum's fixed precision.
  assert.equal(s.units.length,m.units.length);
  for(let i=0;i<s.units.length;i++){
    const a=s.units[i], b=m.units[i];
    assert(a.x===b[0]&&a.z===b[1]&&a.hp===b[2], 'unit '+i+' at '+m.tick);
  }
}
function checkView(view,s) {
  view.update();
  const v=view.sim, side=view.side;
  assert.equal(v.energy,s.elixir[side]);
  assert.deepEqual(v.queue,s.queues[side]);
  assert.equal(v.skyArrowEmergency,s.emergencyFor(side));
  for(const i of seq) {
    const j=i^side;
    assert.equal(v.bannerFaction(i), s.opts.pvp.players[j].faction, 'castle skin follows the commander');
    assert.equal(v.factions[i], s.factions[j]);
    assert.equal(v.crowns[i],s.crowns[j]);
    assert.equal(v.usedArrow[i],s.usedArrow[j]);
    assert.equal(v.banners[i].ready,s.banners[j].ready);
    assert(v.banners[i].lane===(side?-1:1)*s.banners[j].lane);
    assert.equal(v.sigils?.counts[i],s.sigils?.counts[j]);
    assert.equal(v.sigils?.pair?.[i],s.sigils?.pair?.[j]);
    assert.equal(v.sigils?.claimed[i]??null,s.sigils?.claimed[j]==null?null:s.sigils.claimed[j]^side);
  }
  const k=side?-1:1;
  function actor(a,b){
    assert(a.side===(b.side^side)&&a.hp===b.hp&&a.z===k*b.z&&a.x===k*b.x,'view position');
  }
  const mapping=side?[4,3,5,1,0,2]:[0,1,2,3,4,5];
  for(let i=0;i<6;i++)actor(v.towers[i],s.towers[mapping[i]]);
  for(let i=0;i<s.units.length;i++)actor(v.units[i],s.units[i]);
  assert(v.keeps[0].z>0&&v.keeps[1].z<0);
  for(const x of [-BRIDGE_X,BRIDGE_X]) for(const z of [-3,0,3]) {
    assert.equal(v.canDeploy(0,x,z),s.canDeploy(side,k*x,k*z));
  }
}

class Peer {
  events=[]; syncTicks=[]; frames=[]; side=-1;
  constructor(label) {
    this.label=label;
    this.ws=new WebSocket(url,{origin,headers:{'User-Agent':'node'}});
    peers.add(this);
    this.ws.on('close',code=>{this.closed=code;peers.delete(this)});
    this.ws.on('error',e=>{failure??=e});
    this.ws.on('message',data=>{
      if(failure)return;
      try {this.onMessage(JSON.parse(data))} catch(e) {failure=new Error(label+' '+e.message,{cause:e})}
    });
  }
  onMessage(m) {
    if(m.type==='seat'){this.side=m.side;this.token=m.token;this.id=m.room}
    if(m.type==='room')this.room=m;
    if(m.type==='state'){
      if(m.phase==='countdown'){
        this.frames=[];this.syncTicks=[];this.end=null;
      }
      if(m.phase==='battle'&&this.game)assert.deepEqual(this.game.record(),m.data);
      this.game=Lockstep.restore(m.data);
      this.view=new PvpView(this.game.sim,this.side===1?1:0);
      checkView(this.view,this.game.sim);
    }
    if(m.type==='cmd') {
      const {type,...c}=m;
      assert.equal(c.tick,this.game.tick);
      assert(this.game.apply(c),'rejected accepted order '+JSON.stringify(c));
      if(c.kind==='arrow')assert.deepEqual(this.game.sim.units.filter(a=>a.side===c.side&&a.arrowGuard&&!a.summonName).map(a=>a.unit.id),
        this.game.sim.factions[c.side]==='horde'?[133,138,135,142]:[245,243,237,240]);
      checkView(this.view,this.game.sim);
    }
    if(m.type==='audit'){
      verifyFrame(this.game,m);
      checkView(this.view,this.game.sim);
      assert(!this.frames[m.tick]);
      this.frames[m.tick]=m;
      if(this.countAudits)stats.directAudits++;
      return;
    }
    if(m.type==='sync'){
      const {tick,hash,unitCount,towerHp,elixir,crowns}=m;
      assert(tick%30===0&&tick===this.game.tick);
      assert.equal(hash,this.game.hash());
      const s=this.game.sim;
      assert.equal(s.units.length,unitCount);
      assert.deepEqual(s.towers.map(a=>a.hp),towerHp);
      assert.deepEqual(s.elixir,elixir);assert.deepEqual(s.crowns,crowns);
      this.syncTicks.push(tick);return;
    }
    if(m.type==='end'){
      assert(this.game.sim.result);
      assert.equal(this.game.tick,m.tick);assert.equal(this.game.hash(),m.hash);
      this.end=m;
    }
    this.events.push(m);
  }
  send(m){this.ws.send(JSON.stringify(m))}
  async message(type,m,filter=()=>true){
    const from=this.events.length;
    this.send(m);
    const response=await until(()=>this.events.slice(from).find(e=>e.type==='reject'||(e.type===type&&filter(e))),
      this.label+' '+type+' '+(m.kind||m.type));
    assert.equal(response.type,type,JSON.stringify(response));
    return response;
  }
  async reject(m,reason) {
    const reply=await this.message('reject',m);
    assert.equal(reply.reason,reason);
    stats.rejections[reason]=(stats.rejections[reason]||0)+1;
  }
  async order(payload){
    const m=await this.message('cmd',{type:'cmd',...payload},e=>e.kind===payload.kind&&e.side===this.side);
    assert.equal(m.side,this.side);
    return m;
  }
  card(slot,x=-BRIDGE_X,z=2.3){
    return {kind:'deploy',slot,id:this.view.sim.queue[slot],...point(this.side,x,z)};
  }
  at(tick){return until(()=>this.game.tick>=tick,this.label+' frame '+tick,30000)}
  async close(){
    if(this.closed)return;
    this.ws.close();await until(()=>this.closed,this.label+' closed');
  }
}
async function connect(name){
  const p=new Peer(name);
  p.countAudits=['A','B','B2','C','Q0','Q1','watch'].includes(name);
  await until(()=>p.events[0]?.type==='hello',name+' hello');
  return p;
}
async function rejectUpgrade(path,header){
  const rejected=new WebSocket(path,{origin:header});
  const [err]=await once(rejected,'error');
  assert.match(err.message,/403/);
}
async function transport(){
  await rejectUpgrade(url,'https://elsewhere.invalid');
  await rejectUpgrade(url+'/bad',origin);
  const endpoint=url.replace('ws:','http:');
  for(const path of ['/pvp','/azeroth-frontlines/pvp']){
    const u=new URL(path,endpoint);
    for(const method of ['GET','HEAD']){
      const res=await fetch(u,{method});
      assert.equal(res.status,200);
      assert.equal(res.headers.get('cache-control'),'no-store');
      assert.equal(res.headers.get('content-type'),'application/json; charset=utf-8');
      assert(+res.headers.get('content-length')<120);
      if(method==='HEAD')assert.equal(await res.text(),'');
      else assert.deepEqual(await res.json(),{online:1,waiting:0,playing:0});
    }
    assert.equal((await fetch(u,{method:'POST'})).status,405);
    assert.equal((await fetch(u,{headers:{'x-af-probe':'bad'}})).status,403);
  }
  const idle=await connect('queue');
  assert.deepEqual(idle.events[0],{type:'hello',roomSpar:true,online:1,waiting:0,playing:0});
  const sample=army('horde','旅人');
  await idle.message('queue',{type:'match',army:sample});
  const waiting={online:1,waiting:1,playing:0};
  assert.deepEqual(await (await fetch(endpoint)).json(),waiting);
  assert.deepEqual(await idle.message('pong',{type:'ping',at:2}),{type:'pong',at:2,...waiting});
  await idle.reject({type:'match',army:sample},'queued');
  await idle.message('cancelled',{type:'cancel'});
  await idle.reject({type:'create',army:{...sample,deck:Array(8).fill(101)}},'invalid');
  await idle.reject({type:'create',army:{...sample,levels:Array(8).fill(16)}},'invalid');
  await idle.reject({type:'create',army:{...sample,deck:FIRST_BATTLE_DECK.alliance}},'invalid');
  await idle.reject({type:'create',army:{...sample,command:FULL_COMMAND+1}},'invalid');
  await idle.reject({type:'create',army:{...sample,masks:Array(8).fill(FULL_CARD+1)}},'invalid');
  await idle.reject({type:'replay',id:'bad'},'replay');
  await idle.close();
  const large=await connect('message size');
  large.send({type:'ping',pad:'x'.repeat(2048)});
  assert([1006,1009].includes(await until(()=>large.closed,'payload limited')));
}
function checkMechanics(match) {
  for(const side of seq){
    const sim=new Lockstep(match).sim;
    const guard=sim.towers[3*side];
    guard.hp=guard.maxHp*.72;
    assert(!sim.fireSkyArrow(side));
    guard.hp-=1;
    assert(sim.emergencyFor(side)&&sim.fireSkyArrow(side)&&!sim.fireSkyArrow(side));
    const next=new Lockstep(match);
    next.advance(1679);
    assert(!next.sim.fireSkyArrow(side));
    next.advance(1680);
    assert(next.sim.fireSkyArrow(side));assert(!next.sim.fireSkyArrow(side));
    const enemy=3*(1-side);
    sim.towers[enemy].hp=0;
    const v=new PvpView(sim,side);
    checkView(v,sim);
    assert(sim.canDeploy(side,-BRIDGE_X,side?4:-4));
    assert(!sim.canDeploy(side,BRIDGE_X,side?4:-4));
    assert(!sim.canDeploy(side,-BRIDGE_X,side?4.21:-4.21));
  }
}
async function seatRoom(a,b,c,first,second){
  const seat=await a.message('seat',{type:'create',army:first});
  assert.match(seat.room,/^[1-9]\d{3}$/);
  assert.equal(seat.side,0);
  await b.message('seat',{type:'join',room:a.id,army:second});
  await c.message('seat',{type:'join',room:a.id});
  assert.equal(b.side,1);assert.equal(c.side,2);
  assert(!c.token&&a.token&&b.token&&a.token!==b.token);
  await until(()=>a.room.spectators===1&&b.room.spectators===1&&c.room.spectators===1,'audience');
  assert.equal(a.room.options.rule,'fair');
  const change={type:'options',arenaId:ARENAS[0].id,rule:'free'};
  await b.reject(change,'invalid');
  await c.reject(change,'spectator');
  await a.reject({...change,rule:'other'},'options');
  await a.reject({...change,arenaId:'unknown'},'options');
  for(const map of ARENAS){
    const m=await a.message('room',{...change,arenaId:map.id},r=>r.options.arenaId===map.id&&r.options.rule==='free');
    assert.equal(m.options.arenaId,map.id);
  }
}
async function begin(group,armies,rule,sigils=false){
  const [a,b,c]=group;
  const before=group.map(p=>p.game);
  const options={arenaId:ARENAS[5].id,rule,sigils,banners:sigils};
  await a.message('room',{type:'options',...options},m=>m.options.rule===rule&&m.options.sigils===sigils);
  a.send({type:'ready',army:armies[0],ready:true});
  b.send({type:'ready',army:armies[1],ready:true});
  await until(()=>group.every((p,i)=>p.game&&p.game!==before[i]&&p.game.tick>0),'start');
  assert.deepEqual(a.game.match,{...options,players:rule==='fair'?armies.map(leveled):armies,seed:a.game.match.seed});
  assert.deepEqual(a.game.sim.factions,armies.map(a=>a.faction));
  assert.deepEqual(c.game.match,b.game.match);
  assert.deepEqual(c.game.match,a.game.match);
}
// Replay the serialized stream at both playback rates. Fast playback consumes
// two physical simulation steps per display step and must never skip an order.
function replay(data,frames,speed){
  const game=new Lockstep(data.match);
  let i=0;
  function apply(){
    while(data.log[i]?.tick===game.tick)assert(game.apply(data.log[i++]));
  }
  apply();
  while(game.tick<data.tick)for(let j=0;j<speed&&game.tick<data.tick;j++){
    verifyFrame(game,frames[game.tick+1]);
    apply();
  }
  assert.equal(i,data.log.length);
  assert.deepEqual(game.record(),data);
  return game.sim.result;
}
async function complete(group,title){
  const [a]=group;
  await until(()=>group.every(p=>p.end&&p.room.phase==='end'),title+' settlement',30000);
  const end=a.end, record=a.game.record(), result=a.game.sim.result;
  assert.match(end.replay,/^[\w-]{24}$/);
  assert(end.bytes>0&&end.bytes<2048,'replay bytes '+end.bytes);
  assert(!Object.values(result.rewards).some(v=>typeof v==='number'&&v!==0));
  for(const p of group){
    assert.deepEqual(p.game.record(),record);
    assert.deepEqual(p.game.sim.result,result);
    assert.deepEqual(p.end,end);
    assert.equal(p.frames.length-1,end.tick);
    const expectedSync=[];
    for(let i=1;i<=end.tick;i++){
      if(p.offline&&i>=p.offline.from&&i<=p.offline.to){
        assert.equal(p.frames[i],undefined);
        continue; // Already compared one-to-one in reconnect(), independently of live frames.
      }
      if(i%30===0)expectedSync.push(i);
      assert(p.frames[i],p.label+' missing frame '+i);
      if(p!==a)assert.deepEqual(p.frames[i],a.frames[i]);
    }
    assert.deepEqual(p.syncTicks,expectedSync);
  }
  const reader=await connect('replay');
  const m=await reader.message('replay',{type:'replay',id:end.replay});
  assert.deepEqual(m.data,record);
  assert.deepEqual(Lockstep.restore(m.data).sim.result,result);
  for(const speed of [1,2])assert.deepEqual(replay(m.data,a.frames,speed),result);
  assert.throws(()=>Lockstep.restore({...m.data,hash:'invalid'}));
  await reader.close();
  stats.frames+=end.tick;stats.sync+=a.syncTicks.length;
  const report={title,factions:a.game.sim.factions,rule:record.match.rule,frames:end.tick,
    orders:record.log.length,reason:result.reason,crowns:result.crowns,hash:end.hash,bytes:end.bytes};
  stats.matches.push(report);
  console.log('PVP',report);
}
async function fight(group){
  const [a,b,c]=group;
  assert.equal(a.game.sim.formations[0].size,3);
  assert.equal(a.game.sim.formations[1].size,3);
  const deny=(p,payload,reason='invalid')=>p.reject({type:'cmd',...payload},reason);
  await deny(c,{kind:'surrender'},'spectator');
  await deny(c,a.card(0),'spectator');
  await deny(a,{kind:'arrow'});
  await deny(b,{kind:'banner',lane:1});
  await deny(a,a.card(0,-BRIDGE_X,-3),'zone');
  await deny(b,b.card(0,-BRIDGE_X,-3),'zone');
  await deny(a,a.card(0,-BRIDGE_X,0),'zone');
  await deny(a,{...a.card(0),slot:4},'zone');
  await deny(a,{...a.card(0),id:a.view.sim.queue[7]});
  await deny(a,{...a.card(0),id:a.view.sim.queue[1]});
  await deny(a,{kind:'emote',id:6});
  await deny(b,{kind:'timeout'});
  assert.equal(a.game.log.length,0);

  const emote=await a.order({kind:'emote',id:1,tick:99999,side:1});
  assert(emote.tick<240&&emote.side===0);
  await deny(a,{kind:'emote',id:2},'cooldown');
  const drop=await b.order(b.card(0));
  assert(drop.x===BRIDGE_X&&drop.z<0);
  const reserve=new DeploymentOrder();
  assert.equal(b.view.sim.queue[0],144);
  assert(reserve.reserve(b.view.sim,0,-BRIDGE_X,4.5));
  assert.equal(reserve.check(b.view.sim),'waiting');
  await deny(b,b.card(0));
  await until(()=>reserve.check(b.view.sim)==='ready','side 1 reserve');
  const pay=await b.order(b.card(reserve.slot,reserve.x,reserve.z));
  assert.equal(pay.id,144);assert.equal(pay.z,-4.5);
  assert.equal(reserve.check(b.view.sim),'expired');
  assert.equal(b.game.sim.spent[1],9);
  await a.at(492);
  const next=await a.order({kind:'emote',id:2});
  assert(next.tick>=emote.tick+240);
  await a.order(a.card(0));
  await a.order({kind:'banner',lane:-1});
  await b.order({kind:'banner',lane:1});
  await deny(b,{kind:'banner',lane:1});
  assert.equal(b.view.sim.banners[0].lane,-1);

  const extra=await connect('late viewer');
  await extra.message('seat',{type:'join',room:a.id});
  await until(()=>extra.game&&extra.room.spectators===2,'late viewer snapshot');
  assert.equal(extra.side,2);
  assert.deepEqual(extra.game.log,a.game.log);
  await extra.close();
  const limiter=await connect('budget');
  await limiter.message('seat',{type:'join',room:a.id});
  for(let i=0;i<48;i++)limiter.send({type:'ping',at:i});
  assert.equal(await until(()=>limiter.closed,'budget exhausted'),1008);
  stats.rateLimit=true;
  const pong=await a.message('pong',{type:'ping',at:123,rtt:17});
  assert.equal(pong.at,123);
  await a.at(1321);
  await a.order(a.card(2));
  await b.order(b.card(2));
  await a.at(1681);
  assert(a.game.sim.sigils.counts.some(Boolean),'bridge seal captured');
  for(const p of [a,b]){
    const cmd=await p.order({kind:'arrow'});
    assert(cmd.tick>=1680);
    await deny(p,{kind:'arrow'});
  }
  // A stale screen requests a fresh authority snapshot. Keep the audit copy
  // running concurrently, including frames the socket delivers before 'state'.
  await until(()=>c.game.log.length===a.game.log.length,'viewer orders');
  const stale=Lockstep.restore(c.game.record()),good=stale.hash();
  stale.sim.elixir[0]=-1;
  assert.notEqual(stale.hash(),good);
  const state=await c.message('state',{type:'resync'});
  assert.deepEqual(state.data.log,a.game.log);
  assert.deepEqual(Lockstep.restore(state.data).record(),state.data);
  await a.at(1861);
  for(let i=0;i<16;i++){
    await until(()=>a.end||a.game.tick>=(32+5*i)*60,'duel');
    if(a.end||a.game.sim.result)break;
    for(const p of [a,b]){
      if(p.game.sim.result)break;
      const s=p.view.sim;
      const slot=s.queue.slice(0,4).findIndex(id=>UNITS[id].elixirCost<=s.energy);
      if(slot>=0)await p.order(p.card(slot,i%3===0?BRIDGE_X:-BRIDGE_X));
    }
  }
  await complete(group,'cross-faction fair');
  assert(!['认输','断线超时'].includes(a.game.sim.result.reason));
  checkMechanics(a.game.match);
}
async function reconnect(group){
  const [a,b,c]=group;
  await b.at(60);
  await b.close();
  const at=performance.now();
  await until(()=>!a.room.seats[1].connected,'peer disconnected');
  await a.order({kind:'emote',id:0});
  const resumed=await connect('B2');
  await resumed.reject({type:'resume',room:b.id,token:'invalid'},'expired');
  await delay(5000);
  const startResume=performance.now();
  const seat=await resumed.message('seat',{type:'resume',room:b.id,token:b.token});
  assert.equal(seat.side,1);
  const resumedState=await until(()=>resumed.events.find(m=>m.type==='state'),'resumed state');
  assert.deepEqual(resumedState.data.log,a.game.log);
  assert.deepEqual(resumedState.data.match,b.game.match);
  assert(resumedState.data.tick>b.game.tick+300);
  stats.offlineMs=Math.round(startResume-at);
  stats.restoreMs=Math.ceil(performance.now()-startResume);
  assert(stats.offlineMs>=5000&&stats.restoreMs<1000);
  await until(()=>a.game.tick>=resumedState.data.tick,'catch-up audit');
  // Re-simulate the offline interval on the disconnected peer and compare
  // against every archived authoritative frame, including the peer's missed emote.
  let i=b.game.log.length;
  const data=resumedState.data;
  resumed.offline={from:b.game.tick+1,to:data.tick};
  for(let t=b.game.tick;t<=data.tick;t++){
    while(data.log[i]?.tick===t)assert(b.game.apply(data.log[i++]));
    if(t===data.tick)break;
    verifyFrame(b.game,a.frames[t+1]);
    stats.recovered++;
  }
  assert.deepEqual(b.game.record(),data);
  for(let t=1;t<resumed.offline.from;t++)resumed.frames[t]=b.frames[t];
  resumed.syncTicks=b.syncTicks.concat(resumed.syncTicks);
  group[1]=resumed;
  await resumed.order({kind:'emote',id:5});
  await a.at(7300);
  assert(a.game.sim.overtime);
  assert.equal(a.game.sim.units.length,0);
  assert.deepEqual(a.game.sim.spent,[0,0]);
  await complete(group,'alliance mirror · overtime + 5s reconnect');
  assert.equal(c.game.sim.result.reason,'平局');
  assert(c.game.tick>=10800);
}
async function quick(group){
  const [a,b,c]=group;
  const h=army('horde','甲',false,[103,101,104,136,144,134,135,143]);
  const j=army('horde','乙',true);
  await a.message('queue',{type:'match',army:h});
  await b.message('seat',{type:'match',army:j});
  await c.message('seat',{type:'join',room:b.id});
  await until(()=>group.every(p=>p.game?.tick>0),'queue to battle');
  assert(a.room.quick);
  assert.deepEqual(await (await fetch(url.replace('ws:','http:'))).json(),{online:3,waiting:0,playing:2});
  assert.deepEqual(a.game.match.players,[leveled(h),leveled(j)]);
  for(let i=0;i<3;i++)await a.order(a.card(i));
  await until(()=>b.game.sim.emergencyFor(1),'emergency',3500);
  const fired=await b.order({kind:'arrow'});
  assert(fired.tick<1680,'emergency before 28s');
  await a.at(1681);await a.order({kind:'arrow'});
  await complete(group,'horde mirror · match + emergency');
}
async function main(){
  let output='';
  server.stdout.on('data',buf=>output+=buf.toString());
  const ready=await until(()=>output.match(/afpvp ready (\d+)/),'server startup');
  url='ws://127.0.0.1:'+ready[1]+'/pvp';
  await transport();
  const group=await Promise.all(['A','B','C'].map(connect));
  const a=army('alliance','华光',true,[204,206,203,244,144,245,240,226]);
  const b=army('horde','雷霆',false,[103,104,114,136,144,134,135,143]);
  await seatRoom(...group,a,b);
  await begin(group,[a,b],'fair',true);
  await fight(group);
  const changed={...a,levels:[15,14,13,12,11,10,9,8],masks:[4095,1,0,3,7,15,31,63]};
  const guest=army('alliance','泰坦');
  await begin(group,[changed,guest],'free');
  assert.deepEqual(group[0].game.sim.elixir.map(Math.floor),[6,5]);
  assert(group[0].game.sim.towers[0].maxHp>group[1].game.sim.towers[3].maxHp);
  await group[1].order(group[1].card(0));
  await group[1].order({kind:'surrender'});
  await complete(group,'free rematch · surrender');
  assert(group[0].game.sim.result.victory&&group[1].game.sim.result.reason==='认输');
  await begin(group,[guest,a],'fair');
  await reconnect(group);
  await Promise.all(group.map(p=>p.close()));
  const trio=await Promise.all(['Q0','Q1','watch'].map(connect));
  await quick(trio);
  await Promise.all(trio.map(p=>p.close()));
  const rows=JSON.parse(execFileSync('python3',['-I','-c',`
import sys,sqlite3,json
db=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro", uri=True)
print(json.dumps(db.execute("SELECT length(data) FROM replays ORDER BY rowid").fetchall()))
`,db]));
  assert.deepEqual(rows.flat(),stats.matches.map(m=>m.bytes));
  assert.equal(stats.directAudits+stats.recovered,stats.frames*3);
  assert.equal(errors,'');
  stats.durationMs=Math.ceil(performance.now()-start);
  console.log('PASS PvP',JSON.stringify(stats));
  if(process.env.AF_QA_OUT)mkdirSync(process.env.AF_QA_OUT,{recursive:true});
  if(process.env.AF_QA_OUT)writeFileSync(join(process.env.AF_QA_OUT,'v39-pvp.json'),JSON.stringify(stats,null,2));
}
try{
  await main();
}finally{
  for(const p of peers)p.ws.terminate();
  if(server.exitCode==null&&server.kill())await once(server,'exit');
  rmSync(lab,{recursive:true,force:true});
}

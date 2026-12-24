import type { BattleSettlementReport, FactionId } from '../types';
import type { CombatSim } from '../engine/CombatSim';

// The game owns no accounts. An opaque first-party browser ID is the only visitor key.
// No URLs, free text, input values, device identifiers or precise pointer coordinates.
// An absent or empty allowlist is an offline build. Never infer permission from the current host.
const hosts = (import.meta.env.VITE_STATS_HOSTS ?? '').split(',')
  .map((host: string) => host.trim().toLowerCase()).filter(Boolean);
const supported = location.protocol==='https:' && hosts.includes(location.hostname) &&
 location.pathname.startsWith('/azeroth-frontlines/') && !navigator.webdriver;
const privacyLock = navigator.doNotTrack==='1' || (navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl;
const path='/azeroth-frontlines/events';
const pref='af.stats.choice', ident='af.stats.browser', spool='af.stats.pending';
export const isMetricsKey=(key:string|null)=>key?.startsWith('af.stats.');
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
type Row=[number,number,string,string,string,string,string,number,string];
type Batch={u:string;s:string;rows:Row[]};
let enabled=false,player='',session='',seq=0,last=0,input=0;
let match='',finished=false,abandoned=false;
let currentSim:CombatSim|undefined;
let pageName=()=>'hall', faction=():FactionId|''=>'';
let backlog:Batch[]=[], sending=false,flushRequested=false,failures=0,nextAttempt=0;
const safe=(value:string|number)=>/^[a-zA-Z0-9._:-]{1,40}$/.test(String(value))?String(value):'';
function save() {
 try {
  if(!enabled||!backlog.length)sessionStorage.removeItem(spool);
  else sessionStorage.setItem(spool,JSON.stringify(backlog));
 } catch { /* No storage access must block gameplay. */ }
}
// Older collectors reject the entire batch if a combat ID is outside
// the launch roster. Preserve one sequence number per event and the
// side, match, timing and original ID in a backwards-readable envelope.
const rosterEvents = new Set(['deploy','skill','summon','revive','detonate','charge','dash','demo','no_elixir','bad_zone','hand_only']);
function push(k:string,v:string|number='',x:string|number='',n=0) {
 if(!enabled)return;
 if(rosterEvents.has(k) && /^[12]5[1-4]$/.test(String(v))){
  v='unit:'+v+':'+k;
  k='enter';
 }
 let b=backlog[backlog.length-1];
 if(!b||b.s!==session||b.rows.length>=48){b={u:player,s:session,rows:[]};backlog.push(b)}
 b.rows.push([++seq,Date.now(),k,safe(v),safe(x),safe(pageName()),match,Math.max(0,Math.round(n)),faction()]);
 if(backlog.length>20)backlog.splice(sending?1:0,1);
 if(b.rows.length===48)void flush();
}
async function flush(final=false){
 if(!enabled || !backlog.length)return;
 save();
 if(final){
  // The next page may retry a queued beacon. The backend deduplicates (browser,session,seq).
  for(const b of backlog.slice(0,3)){
   try{navigator.sendBeacon(path,new Blob([JSON.stringify(b)],{type:'application/json'}))}catch{}
  }
  return;
 }
 // A new receipt can join the very batch whose serialized prefix is in flight.
 // Coalesce explicit flushes without sending every low-priority interaction.
 if(sending){flushRequested=true;return}
 if(Date.now()<nextAttempt)return;
 sending=true;flushRequested=false;
 const first=backlog[0],size=first.rows.length;
 const c=new AbortController(),tid=window.setTimeout(()=>c.abort(),8000);
 try{
  const r=await fetch(path,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',keepalive:true,
   headers:{'Content-Type':'application/json'},body:JSON.stringify(first),signal:c.signal});
  if(r.status!==204 && ![400,413,422].includes(r.status))throw Error();
  if(backlog[0]===first){ first.rows.splice(0,size); if(!first.rows.length)backlog.shift(); }
  failures=nextAttempt=0;
 }catch{ nextAttempt=Date.now()+Math.min(60000,1000*2**Math.min(++failures,6)) }
 finally{ clearTimeout(tid);sending=false;save() }
 if(!failures && (flushRequested || backlog.length>1))void flush();
}
function pulse(){
 const now=performance.now();
 if(enabled&&last>0){
  const until=match&&!finished?now:Math.min(now,input+90000);
  const elapsed=Math.min(until-last,20000);
  if(elapsed>=1)push('time',match&&!finished?'battle':'browse','',elapsed);
 }
 last=document.hidden?0:now;
}
// One header per session. Only domain labels and a small enumeration leave this device.
export function sourceHost(ref:string, origin:string) {
 if(!ref)return 'direct';
 try {
  const u=new URL(ref);
  if(u.protocol!=='https:'&&u.protocol!=='http:')return '';
  if(u.origin===origin)return 'same';
  const name=u.hostname.toLowerCase().replace(/^www\./,'').replace(/\.$/,'');
  if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(name))return '';
  const parts=name.split('.');
  while(parts.length>2&&parts.join('.').length>40)parts.shift();
  return parts.join('.').length<=40?parts.join('.'):'';
 } catch {return ''}
}
// 1xyz = format, system, container, input class. Append only.
export function deviceClass(ua:string,touch:boolean,shortEdge:number){
 const os=/harmonyos|openharmony/i.test(ua)?3:
  /iphone|ipad|ipod/i.test(ua)||touch&&/macintosh/i.test(ua)?1:
  /android/i.test(ua)?2:/mac os|macintosh/i.test(ua)?4:/windows/i.test(ua)?5:/linux/i.test(ua)?6:7;
 const host=/micromessenger|wechat/i.test(ua)?1:/zhihu/i.test(ua)?2:
  /aweme|douyin|musical_ly/i.test(ua)?3:/\b(?:m?qqbrowser|qq)\//i.test(ua)?4:
  /bilibili/i.test(ua)?5:/weibo/i.test(ua)?6:7;
 return 1000+os*100+host*10+(touch?(shortEdge<600?1:2):3);
}
function start(){
 if(!supported||privacyLock||enabled)return;
 try{
  if(localStorage.getItem(pref)==='off')return;
  let id=localStorage.getItem(ident);
  if(!id||!/^([a-f0-9]{32})$/.test(id)){id=token();localStorage.setItem(ident,id)}
  player=id;session=token();seq=0;
  try{const data=JSON.parse(sessionStorage.getItem(spool)||'[]');
   if(Array.isArray(data))backlog=data.filter(b=>b?.u===id&&Array.isArray(b.rows)&&b.rows.length<=48).slice(-16);
  }catch{backlog=[]}
  enabled=true;input=performance.now();last=document.hidden?0:input;
  let host='', device=0;
  try{
   host=sourceHost(document.referrer,location.origin);
   device=deviceClass(navigator.userAgent||'',navigator.maxTouchPoints>0,Math.min(window.innerWidth,window.innerHeight));
  }catch{ /* Optional context must never suppress the session header. */ }
  push('enter',pageName(),host,device);save();
 }catch{enabled=false}
}
function stop(){
 currentSim=undefined;
 enabled=false;flushRequested=false;backlog=[];player=session=match='';save();
 try{localStorage.removeItem(ident)}catch{}
}
function choice(on:boolean){
 try{localStorage.setItem(pref,on?'on':'off')}catch{}
 if(on)start();else stop();
}
export function privacyEntry(){
 if(!supported)return '';
 return '<button type="button" class="af-privacy" data-action="privacy">匿名统计 · '+(enabled?'已开启':'已关闭')+'</button>';
}
export function privacyPanel(){
 return '<div class="af-policy"><h2>游玩统计</h2><p>用于了解哪些卡好用、哪里容易卡关。本站用一个随机浏览器编号，记录进入时间、前台活跃时长、页面和按钮、出牌、部署提示、战技、破塔、对局结果与升级，统计回访。含来源域名与屏幕机型大类，不采集完整网址或设备指纹。</p><p>数据保存在自有服务器，明细保留 90 天，滚动备份另保留最近 7 份。不采集姓名、聊天、精确位置或设备指纹。关闭后停止发送，清除本机编号和待发送记录，不影响游戏进度。</p>'+
 (privacyLock?'<p>已按浏览器隐私设置关闭统计。</p>':'<button data-action="privacy-change" class="primary">'+(enabled?'关闭统计':'开启统计')+'</button>')+'</div>';
}
function leaveMatch(reason:'back'|'pagehide'){
 const s=currentSim;
 if(s)push('checkpoint',s.crowns.join('-'),reason,s.elapsed*1000);
 push('leave',reason);
}
function entry(){
 const now=performance.now();
 if(now-input>90000&&(!match||finished)) last=now;
 input=now;
}
export const metrics={
 init(screen:()=>string,side:()=>FactionId|''){
  if(!supported)return;
  pageName=screen;faction=side;
  start();
  window.addEventListener('storage',e=>{
   if(e.key===pref||e.key===ident||e.key===null){
    if(e.key===pref&&e.newValue==='on')start();
    else if(e.key!==ident||e.newValue!==player)stop();
    document.querySelectorAll('.af-privacy').forEach(el=>el.textContent='匿名统计 · '+(enabled?'已开启':'已关闭'));
   }
  });
  document.addEventListener('pointerdown',entry,{passive:true,capture:true});
  document.addEventListener('keydown',entry,true);
  document.addEventListener('click',e=>{
   if(!e.isTrusted||!(e.target instanceof Element))return;
   const b=e.target.closest<HTMLElement>('button,summary');
   if(!b||b.hasAttribute('disabled'))return;
   const d=b.dataset;
   if(b.closest('dialog.pvp,.net-bg-queue'))return;
   if(d.action==='card'||d.action?.startsWith('privacy'))return;
   const action=d.action||(d.local?'demo-'+d.local:d.study?'study-'+d.study:b.closest('.war-ledger')?'damage-table':'drops');
   const forge = ['upgrade','forge-max','forge-deck','forge-result'].includes(action);
   push('button',action,d.value||b.closest<HTMLElement>('[data-hero],[data-guide]')?.dataset.hero||'',forge ? 13 : 0);
  },true);
  document.addEventListener('change',e=>{
   const el=e.target;
   if(el instanceof Element&&el.closest('.pvp'))return;
   if(el instanceof HTMLSelectElement)push('button',el.id==='hero'?'hero-select':'study-unit',Number(el.value));
   if(el instanceof HTMLInputElement&&el.type==='range')push('button','study-slider',Number(el.value));
  },true);
  document.addEventListener('visibilitychange',()=>{
   if(document.hidden){pulse();push('hide');void flush(true)}
   else{last=input=performance.now();push('resume')}
  });
  window.addEventListener('pagehide',()=>{
   pulse();last=0;
   if(match&&!finished){abandoned=true;leaveMatch('pagehide')}
   push('exit');void flush(true);
  });
  window.addEventListener('pageshow',e=>{
   if(e.persisted){abandoned=false;last=input=performance.now();push('resume')}
  });
  setInterval(()=>{if(enabled&&!document.hidden){pulse();void flush()}},15000);
  setInterval(()=>{if(backlog.length&&enabled&&!document.hidden)void flush()},6000);
 },
 toggle(){choice(!enabled)},
 pvp(action:'open'|'bg'|'rtt'|'room'|'replay'|'match'|'queue-next'|'bot-start'|'bot-preempt'|'bot-win'|'bot-loss'|'bot-draw'|'bot-rematch',n=0){push('button','pvp-'+action,'',n)},
 pvpEvent(kind:string,id:number|string,ally:boolean,t:number){
  if(match&&!finished&&kind!=='boss_spawn'&&kind!=='breach')push(kind,id,ally?'ally':'enemy',t*1000);
 },
 begin(mode:string,map:string,stage:number,sim?:CombatSim){
  if(!enabled)return;
  pulse();match=token();finished=abandoned=false;
  currentSim=sim;
  push('start',mode,map,stage);
  if(sim && stage===1 && (mode==='campaign'||mode==='rapid'))push('opening',sim.rapid?'v3':'v2');
  if(sim)sim.onMetric=(kind,id,side)=>{
    if(kind==='boss_spawn')push('enter','boss_spawn',id,sim.elapsed*1000);
    else push(kind,id,side?'enemy':'ally',sim.elapsed*1000);
  };
  void flush();
 },
 // Screen milestones share the deployed 'enter' transport. Only trusted
 // clicks count as buttons. Visits are keyed by session, not screen entries.
 talent(step:'learned'|'shown'|'joined',source:''|'direct'|'other'=''){
  push('enter','talent-'+step,source);
  if(step!=='learned')void flush();
 },
 finish(r:BattleSettlementReport,talentWin=false){
  if(!match||finished)return;
  pulse();finished=true;currentSim=undefined;
  if(talentWin)push('enter','talent-win');

  push('finish',r.reason==='认输'?'surrender':r.reason==='平局'?'draw':r.victory?'win':'loss',r.crowns.join('-'),r.durationSec);
  void flush();
 },
 leave(){if(match){pulse();if(!finished&&!abandoned)leaveMatch('back');currentSim=undefined;match='';finished=false}},
 attempt(kind:'no_elixir'|'bad_zone'|'hand_only',id:number,seconds:number,marker:''|'snap'=''){
  if(!match||finished)return;
  // Direct attempts require an empty x. The unit envelope keeps the marker
  // on both rosters without counting a corrected drop as a rejection.
  if(kind==='bad_zone' && marker==='snap')push('enter',`unit:${id}:bad_zone`,marker,seconds*1000);
  else push(kind,id,'',seconds*1000);
 },
 arrowReminder(reason:'short'|'idle'|'bridge'|'crisis',elapsed:number){
  if(match&&!finished)push('enter','arrow-reminder',reason,elapsed*1000);
 },
 forge(source:'result'|'deck'|'upgrade'|'max', count:number, levelSum:number){
  // Store the exact eight-card sum. A second rounding step would lose eighths.
  push('enter','forge-paid',source+':'+count,levelSum);
  void flush();
 },
 forgeOffer(count:number){
  if(match&&finished)push('enter','forge-offer','',count);
 },
 // Non-click lifecycle receipts use the existing enter protocol. Do not
 // inflate the interactive-visitor count or record a board coordinate.
 order(step:'reserve'|'move'|'cancel'|'replace'|'expired'|'deployed'|'far',id:number,seconds:number){
  if(match&&!finished)push('enter','queue-'+step,id,Math.round(seconds*1000));
 },
 resultBridge(step:'mvp'|'back',id:number){if(match&&finished)push('enter','result-'+step,id)},
 select(id:number){if(match&&!finished)push('button','card',id)},
 preview(id:number){push('demo',id)},
 artPage(id:number){push('button','art-page',id)},
};

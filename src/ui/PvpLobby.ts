import { CHAMPION_GHOSTS } from '../data/champions';
import { championDuel, type ChallengeSelection } from '../engine/ChampionDuel';
import { PvpAssets } from './PvpAssets';
import { PvpArena, medal, key } from './PvpArena';
import { Lockstep, type Command, type RecordData } from '../engine/PvpMatch';
import type { PvpArmy } from '../engine/CombatSim';
import { choices, starterDeck } from '../state/DeckPlanner';
import { PlayerStore, memoryStore } from '../state/PlayerStore';
import { ARENAS } from '../data/arenas';
import { UNITS } from '../data/units';
import { BONDS } from '../data/bonds';
import type { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';
import { metrics } from '../platform/analytics';
import '../styles/pvp.css';

type Phase='lobby'|'handoff'|'queue'|'room'|'countdown'|'battle'|'replay'|'end'|'closed';
type Seat={army:PvpArmy;ready:boolean;connected:boolean;rtt:number};
type Options={rule:'fair'|'free';arenaId:string;banners:boolean;sigils:boolean};
type Packet=Partial<Command>&{
  type:string;hash:string;room:string;token:string;online:number;at:number;seats:(Seat|null)[];
  phase:Phase;options:Options;spectators:number;quick:boolean;data:RecordData;
  ms:number;replay:string;reason:string;bot?:boolean;by?:string;preparing?:boolean;roomSpar?:boolean;friendWarm?:boolean;friend?:boolean;
};
const codename=(s:string)=>Array.from(s.replace(/[^\p{L}\p{N} _-]/gu,'').trim()).slice(0,10).join('');
const bond=(a:PvpArmy)=>BONDS.filter(b=>b.faction===a.faction&&b.ids.every(id=>a.deck.includes(id))).map(b=>b.name).join(' · ')||'自选阵容';
const hero=(a:PvpArmy)=>{
  const tag=a.name.match(/·(.+?) \[AI\]$/)?.[1];
  return (tag&&a.deck.find(id=>UNITS[id].name.includes(tag)))||a.deck.reduce((x,y)=>UNITS[x].rarity>=UNITS[y].rarity?x:y);
};

export class PvpLobby {
  private phase:Phase='lobby';
  private socket?:WebSocket;
  private wsUrl=new URL('pvp',location.href);
  private root=document.createElement('dialog');
  private body=document.createElement('div');
  private alert=document.createElement('div');
  private temp=new PlayerStore(undefined,memoryStore(),true);
  private preset=-1;
  private name='远征者';
  private room='';
  private replay='';
  private token='';
  private side=2;
  private online=0;
  private rtt=0;
  private seats:(Seat|null)[]=[];
  private opts:Options={rule:'fair',arenaId:ARENAS[0].id,banners:false,sigils:false};
  private quick=false;
  private bot=false;
  private roomSpar=false;
  private friendWarm=false;
  private hostRoom='';
  private roomNotice='';
  private humanOnly=false;
  private requestedSpar=false;
  private arrival='';
  private ignoreSpar=false;
  private get noAuto(){return this.humanOnly||this.background||document.hidden}
  private visibility=()=>{
    if(this.phase!=='queue'||!this.connected)return;
    if(!this.noAuto){this.waiting=false;this.queueAt=performance.now();this.search()}
    this.send({type:'bg',bg:this.noAuto});
  };
  private spectators=0;
  private arena?:PvpArena;
  private game?:Lockstep;
  private record?:RecordData;
  private speed=1;
  private started=0;
  private queueAt=0;
  private waiting=false;
  private countdown=0;
  private loaded=false;
  private last=performance.now();
  private frame=0;
  private nextPing=0;
  private retry=0;
  private offline=0;
  private alertUntil=0;
  private resync=false;
  private tracking='';
  private assets=new PvpAssets();
  private staged?:HTMLElement;
  private pill?:HTMLElement;
  private lastSecond=-1;
  private queuedArmy?:PvpArmy;
  private intent='';
  get background(){return !!this.pill}
  private preload(armies:PvpArmy[]){
    this.assets.warmPvpAssets(armies,this.store.data.origins);
  }
  private minimize(){
    if(this.phase!=='queue'||this.pill)return;
    this.root.close();
    const pill=this.pill=document.createElement('aside');
    pill.className='net-bg-queue net-pill';
    pill.setAttribute('aria-label','后台排位');
    pill.innerHTML='<span></span>'+key('expand','展开')+key('cancel','取消');
    pill.onclick=e=>{
      const action=(e.target as Element).closest('button')?.dataset.pvp;
      if(action==='expand')this.expand();
      if(action==='cancel')this.cancelBackground();
    };
    document.body.append(pill);
    this.placeFlag();
    document.documentElement.classList.add('net-queued');
    this.lastSecond=-1;this.updatePill(performance.now());
    this.visibility();this.onLayer(false);metrics.pvp('bg');
  }
  placeFlag(){
    if(!this.pill)return;
    const field=!!document.querySelector('#app .duel');
    this.pill.classList.toggle('in-field',field);
    document.documentElement.classList.toggle('net-field',field);
    this.pill.querySelector<HTMLButtonElement>('[data-pvp=expand]')!.hidden=field;
    this.pill.querySelector('button[data-pvp=cancel]')!.textContent=field?'撤旗':'取消';
    this.lastSecond=-1;this.updatePill(performance.now());
  }
  private updatePill(now:number){
    const t=Math.max(0,Math.floor((now-this.queueAt)/1000));
    if(this.lastSecond===t||!this.pill)return;
    this.lastSecond=t;
    this.pill.querySelector('span')!.textContent=(this.connected?(this.pill.classList.contains('in-field')?'⚑ 求战中 ':'● 排位寻敌中 '):'正在连接 ')+
      Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
  }
  private unpin(){
    this.pill?.remove();this.pill=undefined;
    document.documentElement.classList.remove('net-queued','net-field');
  }
  expand(matched=false){
    if(!this.pill)return;
    if(!matched&&document.querySelector('#app .duel'))return;
    this.unpin();this.onLayer(true,matched);
    if(!matched)this.visibility();
    this.root.showModal();
  }
  cancelBackground(){
    if(!this.pill)return;
    if(this.connected)this.send({type:'cancel'});
    this.closeOrAsk();
  }
  private pending=0;
  private get connected(){return this.socket?.readyState===WebSocket.OPEN}
  constructor(private store:PlayerStore,private sound:SymphonicAudioEngine,private exit:(background:boolean)=>void,initial:string,private onLayer:(active:boolean,matched?:boolean)=>void,private challenge:(selection:ChallengeSelection)=>void){
    this.wsUrl.protocol=location.protocol==='https:'?'wss:':'ws:';
    const q=new URL(location.href).searchParams;
    this.room=q.get('room')||'';
    this.replay=q.get('replay')||'';
    if(this.replay){this.room='';metrics.pvp('replay')}
    if(this.room)metrics.pvp('room');
    this.temp.data.faction=store.faction;
    try{
      this.name=codename(localStorage.getItem('af.pvp.name')||'')||'远征者';
      if(!this.replay&&this.room)this.token=sessionStorage.getItem('af.net.'+this.room)||'';
    }catch{}
    if(!store.data.factionChosen)this.preset=0;
    this.intent=initial;
    if(!this.replay&&!this.room&&initial!=='queue-next')metrics.pvp('open');
    this.root.className='pvp';this.root.setAttribute('aria-label','真人联机');
    this.alert.className='net-alert';this.alert.role='status';this.alert.hidden=true;
    this.body.className='net-body';
    this.root.append(this.body,this.alert);
    document.body.append(this.root);
    if(initial!=='queue-next')this.root.showModal();
    this.root.oncancel=e=>{e.preventDefault();this.closeOrAsk()};
    this.root.onkeydown=e=>e.stopPropagation();
    this.root.onclick=e=>{
      e.stopPropagation();
      const b=(e.target as Element).closest<HTMLButtonElement>('button[data-pvp]');
      if(b)this.action(b.dataset.pvp!,b.dataset.value||'',e.detail);
    };
    this.root.onchange=e=>{
      const el=e.target as HTMLSelectElement;
      if(el.dataset.pvp==='map')this.opts.arenaId=el.value;
      else if(el.dataset.pvp==='rule')this.opts.rule=el.value==='free'?'free':'fair';
      else return;
      this.send({type:'options',...this.opts});
    };
    this.root.oninput=e=>{
      const target=e.target as HTMLInputElement;
      if(target.name==='nickname'){
        this.name=codename(target.value)||'远征者';
        try{localStorage.setItem('af.pvp.name',this.name)}catch{}
      }
    };
    this.lobby();
    if(initial==='queue-next'){
      this.queuedArmy=this.selection();
      this.queueAt=performance.now();
      this.search();this.minimize();
    }
    document.addEventListener('visibilitychange',this.visibility);
    this.connect();this.frame=requestAnimationFrame(this.loop);
  }
  private selection():PvpArmy{
    const faction=this.temp.faction,save=this.store.data[faction];
    const deck=this.preset===-1?save.deck.slice():starterDeck(this.temp,this.preset);
    return {name:this.name,faction,deck,levels:deck.map(id=>save.cards[id].level),
      masks:deck.map(id=>save.cards[id].mask),command:save.command};
  }
  private send(m:object){
    if(this.connected)this.socket!.send(JSON.stringify('army' in m||'token' in m?{...m,preload:true}:m));
    else this.warn('正在连接战场…');
  }
  private connect(){
    let ws:WebSocket;
    try{ws=this.socket=new WebSocket(this.wsUrl)}
    catch{
      // Let the owner finish installing this lobby before disposing its flag.
      queueMicrotask(()=>this.fail('浏览器无法连接联机服务'));
      return;
    }
    ws.onopen=()=>{
      if(this.socket!==ws)return;
      this.nextPing=0;this.offline=0;
      this.root.querySelector('.net-connection')?.remove();
      if(this.replay&&!this.room)this.send({type:'replay',id:this.replay});
      else if(this.token)this.send({type:'resume',room:this.room,token:this.token});
      else if(this.room)this.send({type:'join',room:this.room,army:this.selection()});
      else if(this.phase==='queue'&&this.queuedArmy)this.send({type:'match',army:this.queuedArmy,bg:this.noAuto});
      else if(this.intent==='match')this.action('match','',0);
      else if(this.intent==='create')this.action('create','',0);
      this.intent='';
    };
    ws.onmessage=e=>{
      if(this.socket!==ws)return;
      const packet=JSON.parse(e.data);
      try{this.receive(packet)}
      catch(error){
        console.error(error);
        if(this.resync||packet.type==='state')this.fail('对局校验失败，请刷新页面恢复');
        else this.sync();
      }
    };
    ws.onclose=e=>{
      if(this.socket!==ws||this.phase==='closed'||this.record)return;
      if(this.friendWarm){
        this.clearArena();this.bot=this.friendWarm=false;this.tracking='';
        this.room=this.hostRoom;this.phase='handoff';this.game=undefined;
        this.panel('正在返回好友房','正在恢复原席位…',false);
      }
      if(this.bot)return this.fail('陪练连接已断开，已退出真人排位');
      if(e.code===4001)return this.fail('本席位已在其他窗口接管');
      this.offline||=performance.now();
      if(performance.now()-this.offline>15000)return this.fail('连接超时，请重新进入');
      if(this.phase!=='lobby'&&!this.root.querySelector('.net-connection'))
        this.root.insertAdjacentHTML('beforeend','<aside class="net-connection">连接中断 · 正在重连…</aside>');
      this.retry=window.setTimeout(()=>this.connect(),650);
    };
  }
  private sync(){
    if(this.resync)return;
    this.resync=true;
    this.send({type:'resync'});
  }
  private fail(message:string){
    if(this.background){this.closeOrAsk();return}
    if(this.phase==='lobby' && !this.room && !this.replay) {
      this.socket?.close();this.socket=undefined;
      this.root.querySelector('.net-connection')?.remove();
      this.offline ||= performance.now();
      return;
    }
    this.clearArena();this.socket?.close();this.socket=undefined;
    this.phase='closed';this.root.querySelector('.net-connection')?.remove();
    this.panel('未能继续',`<p>${message}</p>${key('close','返回大厅')}`);
  }
  private warn(t:string){
    // Keep panel feedback in flow with the room number, even on short landscape screens.
    const heading=this.body.querySelector('.net-panel > header > div');
    (heading ?? this.root).append(this.alert);
    this.alert.textContent=t;this.alert.hidden=false;this.alertUntil=performance.now()+2300;
  }
  private receive(m:Packet){
    // A minimize and the six-second server deadline can cross in flight.
    // Do not mount the staged WebGL canvas behind a campaign or gallery.
    if(m.type==='seat'){
      this.ignoreSpar=!!m.bot&&this.phase==='queue'&&(this.background||document.hidden||(this.humanOnly&&!this.requestedSpar)||this.intent==='cancel');
      if(this.ignoreSpar)this.send({type:'bg',bg:true});
    }
    if(this.ignoreSpar && !['seat','queue','preempt','cancelled','gone','pong'].includes(m.type))return;
    if(this.ignoreSpar&&m.type==='seat')return;
    switch(m.type){
      case 'hello':this.online=m.online;this.roomSpar=!!m.roomSpar;break;
      case 'friend-arrived':this.roomNotice='好友已归队 · 双方准备即可开战';break;
      case 'pong':
        this.rtt=Math.max(1,Math.round(performance.now()-m.at));this.online=m.online;
        this.arena?.status(this.rtt,this.spectators);
        break;
      case 'queue':this.ignoreSpar=false;this.waiting=false;this.queueAt=performance.now();this.search();break;
      case 'cancelled':{
        this.ignoreSpar=false;
        this.intent='';this.lobby();break;
      }
      case 'preempt':
        this.clearArena();
        if(this.bot&&!this.friendWarm&&this.phase!=='end')metrics.pvp('bot-preempt');
        this.bot=false;this.ignoreSpar=false;this.pending=0;this.tracking='';
        this.game=undefined;this.replay='';this.alert.hidden=true;
        // The human seat and state can arrive in separate WebSocket tasks.
        // Retire the instructor's hand and its controls in this same task.
        this.room='';this.phase='handoff';
        if(m.friend){
          this.resync=false;this.arrival='';this.friendWarm=false;
          this.roomNotice=m.by?'好友已入席 · 热身结束，请准备':'热身结束 · 房号已保留';
          this.panel('好友房',this.roomNotice,false);
          this.sound.play('rally',.5);
          break;
        }
        this.arrival=codename(m.by||'真人统帅');
        this.panel('真人匹配 · Lv.9',this.arrivalBanner(),false);
        this.sound.play('rally',.5);
        break;
      case 'seat':
        if(this.bot&&!m.bot){this.clearArena();this.tracking=''}
        this.bot=!!m.bot;this.requestedSpar=false;
        this.expand(true);
        this.friendWarm=!!m.friendWarm;
        if(this.friendWarm)this.hostRoom=this.room;
        else this.token=m.token||'';
        this.side=Number(m.side);this.room=m.room;
        if(!this.friendWarm&&this.token)try{sessionStorage.setItem('af.net.'+this.room,this.token)}catch{}
        if(!this.bot)this.link('room',this.room,true);
        break;
      case 'room':
        this.seats=m.seats;this.opts=m.options;this.quick=m.quick;this.spectators=m.spectators;
        this.preload(this.seats.flatMap(p=>p?[p.army]:[]));
        // Quick seats transition straight to countdown. Rendering the transient
        // friend editor here would re-request all eight icons after the search.
        if(m.phase==='room'&&!this.quick)this.prepare();
        else if(m.phase==='end'&&this.phase==='end')this.result();
        else if(this.arena)this.arena.status(this.rtt,m.spectators);
        break;
      case 'state':{
        this.resync=false;this.replay=m.replay||'';
        if(this.side<2&&m.data.match.players[this.side]){
          const a=m.data.match.players[this.side];
          this.name=a.name;this.temp.data.faction=a.faction;
        }
        this.preload(m.data.match.players);
        this.clearArena();this.game=Lockstep.restore(m.data);
        if(m.phase==='countdown'){
          this.phase='countdown';this.loaded=false;
          this.countdown=m.preparing?0:performance.now()+m.ms;this.reveal();
          if(!this.arrival)this.sound.play('rally',.38);
          // Drain the atlas upload queue behind the countdown without advancing the sim.
          const stage=this.staged=document.createElement('div');
          stage.className='net-body';stage.inert=true;stage.style.visibility='hidden';
          this.body.append(stage);this.createArena(stage);
        }else if(m.phase==='end')this.result();
        else this.fight();
        break;
      }
      case 'counting':
        if(this.phase==='countdown')this.countdown=performance.now()+m.ms;
        break;
      case 'go':this.fight();break;
      case 'cmd':case 'sync':case 'frame':case 'end':{
        if(this.resync||!this.game)return;
        if(!this.game.advance(m.tick!))return this.sync();
        if(m.type==='cmd'){
          if(!this.game.apply(m as Command))return this.sync();
          this.arena?.effect(m as Command);
          if(m.kind==='deploy'&&m.side===this.side)this.pending=0;
        }
        if(m.hash&&m.hash!==this.game.hash())return this.sync();
        this.arena?.view.update();
        if(m.type==='end'){
          this.replay=m.replay;this.result();
        }
        break;
      }
      case 'replay':
        this.preload(m.data.match.players);this.record=m.data;
        this.game=new Lockstep(m.data.match);this.fight();break;
      case 'gone':this.fail(m.reason||'房间已关闭');break;
      case 'reject':
        this.requestedSpar=false;
        if(this.background)return this.closeOrAsk();
        this.pending=0;
        if(m.reason==='expired'||m.reason==='missing'||m.reason==='replay'){
          this.fail(m.reason==='replay'?'战报不存在或已过期':'房间已关闭或席位已过期');
        }else this.warn(m.reason==='zone'?'落点超出可部署区域':'操作未生效，请确认手牌、圣水和时机');
        break;
    }
  }
  private fight(){
    const g=this.game!;
    this.arrival='';
    this.phase=this.record?'replay':'battle';this.started=performance.now()-g.tick*1000/60;
    this.last=performance.now();this.pending=0;
    if(!this.record&&!this.friendWarm&&this.side<2&&this.tracking!==String(g.match.seed)){
      this.tracking=String(g.match.seed);
      if(this.bot)metrics.pvp('bot-start');
      else {
        metrics.begin('pvp',g.match.arenaId,1);
        metrics.pvp('rtt',this.rtt);
        g.sim.onMetric=(kind,id,side)=>metrics.pvpEvent(kind,id,side===this.side,g.sim.elapsed);
      }
    }
    if(this.staged){
      this.body.querySelector('.net-panel')?.remove();
      this.staged.inert=false;this.staged.style.visibility='';this.staged=undefined;
    }else this.createArena(this.body);
  }
  private createArena(host:HTMLElement){
    const g=this.game!;
    this.arena=new PvpArena(host,g,this.side,this.sound,c=>{
      if(c.kind==='deploy'){
        if(this.pending>performance.now())return;
        this.pending=performance.now()+1400;
      }
      this.send({type:'cmd',seed:g.match.seed,...c});
    },!!this.record,this.friendWarm);
    this.arena.status(this.rtt,this.spectators);
  }
  private local(now:number){
    const g=this.game!,s=g.sim,r=this.record!;
    const due=Math.min(Math.floor((now-this.started)*.06*this.speed),r.tick,g.tick+120);
    while(!s.result){
      for(let c=r.log[g.log.length];c&&c.tick===g.tick;c=r.log[g.log.length]){
        if(!g.apply(c))return this.fail('回放指令校验失败');
        this.arena?.effect(c);
      }
      if(g.tick>=due||s.result)break;
      g.advance(g.tick+1);
    }
    if(g.tick===r.tick&&(g.hash()!==r.hash||!s.result))return this.fail('回放结果校验失败');
    if(s.result)this.result();
  }
  private loop=(now:number)=>{
    this.frame=requestAnimationFrame(this.loop);
    if(now>=this.nextPing&&this.connected){
      this.nextPing=now+3000;this.send({type:'ping',at:performance.now(),rtt:this.rtt});
    }
    if(this.alertUntil&&now>=this.alertUntil){this.alert.hidden=true;this.alertUntil=0}
    if(this.phase==='battle'||this.phase==='replay'){
      if(this.record)this.local(now);
      this.arena?.render(Math.min(.05,(now-this.last)/1000));
    }else{
      const elapsed=Math.floor((now-this.queueAt)/1000);
      if(this.pill){
        this.updatePill(now);
        this.last=now;
        return;
      }
      if(this.staged)this.arena?.render(0);
      const line=this.body.querySelector('.net-ping');
      if(line)line.textContent=this.connected?
        '● '+this.online+' 位统帅在线　'+this.rtt+' ms'+(this.phase==='queue'?'　已等待 '+elapsed+' 秒':''):this.offline && this.phase==='lobby'?'联机中断 · 可离线挑战守擂台':'正在连接…';
      if(this.phase==='queue'&&elapsed>=4&&!this.waiting&&!this.humanOnly){
        this.waiting=true;
        const title=this.body.querySelector('.net-search-title');
        if(title)title.textContent='暂时无人应战';
      }
      const seconds=this.body.querySelector('.net-seconds');
      if(seconds){
        const left=String(Math.max(0,6-elapsed));
        if(seconds.textContent!==left)seconds.textContent=left;
      }
      const timer=this.body.querySelector('.net-count');
      if(this.phase==='countdown'&&timer){
        if(!this.countdown&&!this.loaded&&this.side<2&&this.assets.state.ready&&this.connected){
          this.loaded=true;
          this.send({type:'loaded',seed:this.game!.match.seed});
        }
        const status=this.countdown?String(Math.max(1,Math.ceil((this.countdown-now)/1000))):
          this.loaded||this.side===2?'等待双方就绪':'正在载入 '+this.assets.state.motion+' / '+this.assets.state.cards;
        if(timer.textContent!==status)timer.textContent=status;
        timer.classList.toggle('loading',!this.countdown);
      }
    }
    this.last=now;
  };
  private panel(title:string,content:string,closable=true){
    this.body.innerHTML=`<article class="net-panel"><header>
      <div><small>REALM　/　${this.room?'№ '+this.room:'ONLINE'}</small><h2>${title}</h2></div>
      ${closable?key('close','退出'):''}</header>${content}</article>`;
    for(const slot of this.body.querySelectorAll<HTMLElement>('[data-vs-hero]')){
      slot.replaceWith(this.assets.medal(Number(slot.dataset.vsHero)));
    }
  }
  private nickname(){
    return `<label>统帅代号<input name="nickname" maxlength="10" value="${this.name}" autocomplete="off"></label>`;
  }
  private lobby(){
    this.humanOnly=false;this.requestedSpar=false;this.phase='lobby';this.queuedArmy=undefined;this.preload([this.selection()]);
    const today=Math.floor(Date.parse(this.store.bountyDate())/86400000)%CHAMPION_GHOSTS.length;
    this.panel('真人实时联机',`<div class="net-ping"></div>${this.nickname()}
      <div class="net-deck">${this.selection().deck.map(medal).join('')}</div>
      <p>锦标赛 · Lv.9 满天赋　/　穿云箭每人 1 支</p>
      ${key('match','⚔　开始匹配真人','','gold')}
      ${key('create','好友开房　›')}
      <div class="net-row"><input aria-label="房号" inputmode="numeric" maxlength="4" placeholder="输入 4 位房号">
      ${key('join','加入 / 旁观')}</div>
      <section class="champion-ring">
        <strong>🏆 巅峰守擂台 · 挑战六大冠军残影</strong>
        <small>已破擂 ${this.store.clearedCount}/6 · 在线自动挂旗，真人优先</small>
        ${key('champion','今日守擂冠军 · '+CHAMPION_GHOSTS[today].name.split(' · ')[0],today,'gold')}
        <div>${CHAMPION_GHOSTS.map(({name,faction},i)=>key('champion',
          ((this.store.data.championsCleared>>i)&1?'✓ ':'')+name.replace(' · ','<br>')+'<small> · '+(faction==='horde'?'部落':'联盟')+'</small>',i)).join('')}</div>
      </section>`);
  }
  private search(){
    this.phase='queue';
    this.panel('公平匹配',`<div class="net-search">
      <div class="net-clock"><div class="radar" aria-hidden="true"></div>${this.humanOnly?'✦':'<strong class="net-seconds">6</strong>'}</div>
      <div><strong class="net-search-title">${this.humanOnly?'仅等真人统帅':this.waiting?'暂时无人应战':'正在优先寻觅真人统帅…'}</strong>
      <div class="net-ping"></div></div></div>
      <p class="net-explain">${this.humanOnly?'已关闭本次自动陪练。收起窗口后仍可等待真人应战。':
        '6 秒内未匹配到真人，AI 教官将自动陪练。陪练时继续排真人，有人应战即刻切换。'}</p>
      ${key('minimize','收起窗口 · 边打战役 / 逛原画边排','','gold')}
      ${key('spar','立即召请 AI 教官陪练')}
      ${this.humanOnly?'':key('continue','只等真人')}
      ${key('cancel','取消匹配')}`);
  }
  private vs(){
    return `<div class="net-vs">${this.seats.map((p,i)=>p?
      `<div><span hidden data-vs-hero="${hero(p.army)}"></span><b>${p.army.name}${i===this.side?' · 我':''}</b>
        <small>${bond(p.army)}</small>
        <small>${!p.connected?'重连中':this.phase==='countdown'?(p.rtt||this.rtt)+' ms':p.ready?'✓ 已准备':'备战中'}</small></div>`
      :'<div>等待好友入席</div>').join('<strong>VS</strong>')}</div>`;
  }
  private presets(){
    const f=this.temp.faction;
    return `<div class="net-row">${key('faction','部落','horde',f==='horde'?'lit':'')}
      ${key('faction','联盟','alliance',f==='alliance'?'lit':'')}</div>
      <div class="net-presets">${choices(this.temp).map((b,i)=>key('preset',b.name,i,this.preset===i?'lit':'')).join('')}
      ${key('current','我的卡组','',this.preset===-1?'lit':'')}</div>
      <div class="net-deck">${this.selection().deck.map(medal).join('')}</div>`;
  }
  private prepare(){
    this.phase='room';
    const o=this.opts,p=this.seats[this.side],locked=this.side===0?'':'disabled';
    const top=this.body.querySelector('.net-panel')?.scrollTop||0;
    if(!this.seats[1] && this.roomNotice.includes('准备'))this.roomNotice='';
    const warm=this.side===0&&!this.seats[1]&&this.roomSpar;
    this.panel('好友房 · '+this.room,`${this.vs()}
      ${warm?'<button class="net-practice" data-pvp="room-spar"><b>⚔ 先跟教官练手</b><small>好友入房自动切回</small></button>':
        this.roomNotice?'<div role="status" class="net-reunion">'+this.roomNotice+'</div>':''}
      ${key('room-copy','复制好友约战链接　↗')}
      <div class="net-row">
        <select aria-label="对战规则" data-pvp="rule" ${locked}>
          <option value="fair">锦标赛 · Lv.9</option>
          <option value="free" ${o.rule==='free'?'selected':''}>自由养成</option></select>
        <select aria-label="地图" data-pvp="map" ${locked}>${ARENAS.map(a=>
          `<option value="${a.id}" ${a.id===o.arenaId?'selected':''}>${a.name}</option>`).join('')}</select></div>
      <div class="net-row">${(['sigils','banners'] as const).map((a,i)=>
        `<button data-pvp="${a}" ${locked} aria-pressed="${o[a]}">${o[a]?'✓ ':''}${i?'冲锋旗':'双桥夺印'}</button>`).join('')}</div>
      ${p?this.nickname()+this.presets()+key('ready',p.ready?'已准备 · 取消':'准备就绪','','gold'):'<b>旁观席 · 等待开战</b>'}`);
    this.body.querySelector('.net-panel')!.scrollTop=this.roomNotice?0:top;
  }
  private arrivalBanner(){
    return `<div class="net-arrival" role="status">⚔ 真人统帅【${this.arrival}】已应战！<br>教官退场，即将切入真人对决</div>`;
  }
  private reveal(){
    this.panel(this.bot?'锦标赛陪练 · Lv.9':this.quick?'真人匹配 · Lv.9':this.opts.rule==='fair'?'锦标赛 · Lv.9':'自由养成',
      (this.arrival?this.arrivalBanner():
        this.friendWarm?'<div class="net-seeking">好友房 '+this.hostRoom+' · 好友入房自动切回</div>':
        this.bot?'<div class="net-seeking">● AI 教官陪练 · 仍在排真人</div>':'')+
      this.vs()+'<span class="net-count loading">整备中</span><p>'+this.game!.sim.arena.name+' · 交锋在即</p>',false);
  }
  private result(){
    const s=this.game!.sim,r=s.result;
    if(!r)return this.sync();
    const flip=this.side===1,score:[number,number]=flip?[s.crowns[1],s.crowns[0]]:[...s.crowns];
    const win=flip?!r.victory:r.victory,draw=r.reason==='平局';
    const game=this.game!.match,observer=this.side>1;
    if(this.phase!=='end'){
      this.clearArena();
      if(this.tracking&&this.bot){
        metrics.pvp(draw?'bot-draw':win?'bot-win':'bot-loss');
        this.tracking='';
      }else if(this.tracking){
        metrics.finish({...r,victory:!draw&&win,crowns:score,
          reason:r.reason==='认输'&&win?'对方认输':r.reason});
        metrics.leave();this.tracking='';
      }
      this.sound.settle(win&&!draw);
    }
    this.phase='end';
    const title=draw?'平局':observer?game.players[Number(!r.victory)].name+' 获胜':win?'胜利':'惜败';
    const replay=this.replay?key('replay-copy','复制战报回放链接　↗'):'';
    const lead=flip?1:0, other=1-lead;
    const summary=(i:number)=>{
      const a=game.players[i];
      return `<div><b>${a.name}</b><small>${a.faction==='alliance'?'联盟':'部落'} · ${bond(a)}</small></div>`;
    };
    const ledger=(i:number)=>{
      const rows=Array.from((i?s.awayLedger:s.ledger)?.values()??[])
        .filter(x=>x.unitId||x.damageDealt||x.damageTaken||x.kills)
        .sort((a,b)=>b.damageDealt-a.damageDealt);
      const mvp=rows.find(x=>x.unitId&&x.damageDealt)||rows.find(x=>x.damageDealt);
      return `<table><caption>${game.players[i].name}</caption><thead><tr>
        <th>单位</th><th>伤害</th><th>攻城</th><th>承伤</th><th>击杀</th></tr></thead><tbody>${
          rows.map(x=>`<tr><th>${x===mvp?'<span aria-label="MVP" title="本方最高输出">♛</span> ':''}${x.name}</th>
            <td>${Math.round(x.damageDealt)}</td><td>${Math.round(x.siegeDamage)}</td>
            <td>${Math.round(x.damageTaken)}</td><td>${x.kills}</td></tr>`).join('')||
            '<tr><td colspan="5">本方尚未交锋</td></tr>'
        }</tbody></table>`;
    };
    const watching=observer||this.record;
    this.panel(title,`<div class="net-result"><div class="net-final-score">
        <span>${watching?'主方':'我方'}</span><strong>${score.join(' – ')}</strong><span>${watching?'客方':'对手'}</span></div>
      <div class="net-versus">${summary(lead)}<i>VS</i>${summary(other)}</div>
      <p>${this.record?'战报回放 · ':this.bot?'AI 教官陪练 · ':''}${r.reason}　·　${r.durationSec} 秒</p>
      ${this.bot&&!watching?'<span class="net-seeking">● 后台仍在为您寻觅真人对手</span>':''}</div>
      <details class="net-ledger"><summary>本局伤害统计</summary>${ledger(lead)}${ledger(other)}</details>
      ${this.bot&&!watching?key('spar','⚔ 换位教官再战 · 继续排真人','','gold'):''}
      ${replay}
      ${this.record?key('again','再看一次'):observer||this.bot?'':`
        ${key('rematch',this.seats[this.side]?.ready?'已申请 · 等待对方':this.seats[1-this.side]?.ready?'接受再战':'申请再战','','gold')}
        <details><summary>切换羁绊再战</summary>${this.presets()}</details>`}`);
  }
  private link(k:string,v:string,update=false){
    const url=new URL(location.href);
    url.hash='';url.search='';url.searchParams.set(k,v);
    if(update){history.replaceState(null,'',url);return}
    void navigator.clipboard?.writeText(url.href).then(()=>this.warn('已复制链接')).catch(()=>this.warn(url.href));
    if(!navigator.clipboard)this.warn(url.href);
  }
  private action(a:string,v:string,detail:number){
    if(a==='close'||a==='surrender')return this.closeOrAsk();
    if(a==='back')return this.body.querySelector('.net-confirm')?.remove();
    if(a==='confirm'){
      this.body.querySelector('.net-confirm')?.remove();
      this.send({type:'cmd',seed:this.game!.match.seed,kind:'surrender'});
      return;
    }
    if(a==='speed'){
      this.speed=this.speed===1?2:1;
      this.started=performance.now()-this.game!.tick*1000/60/this.speed;
      this.body.querySelector('[data-pvp="speed"]')!.textContent=this.speed+'×';return;
    }
    if(this.arena){
      if(a!=='card'||!detail)this.arena.action(a,+v);
      return;
    }
    switch(a){
      case 'champion': {
        if(this.phase!=='lobby'||!CHAMPION_GHOSTS[+v])return;
        if(this.connected) {
          this.queuedArmy=this.selection();
          this.queueAt=performance.now();
          this.send({type:'match',army:this.queuedArmy,bg:true});
          this.search();this.minimize();
        } else this.closeOrAsk();
        this.challenge({index:+v,create:championDuel});
        break;
      }
      case 'create':case 'match':case 'join':{
        const room=this.body.querySelector<HTMLInputElement>('[inputmode]')?.value;
        if(a==='join'&&!/^\d{4}$/.test(room||''))return this.warn('请输入 4 位数字房号');
        metrics.pvp(a==='match'?'match':'room');
        const army=this.selection();
        if(a==='match')this.queuedArmy=army;
        this.send({type:a,room,army,bg:this.noAuto});break;
      }
      case 'minimize':this.minimize();break;
      case 'continue':
        this.humanOnly=true;this.visibility();this.search();break;
      case 'spar':
        if(this.requestedSpar)return;
        this.requestedSpar=true;
        if(this.phase==='end')metrics.pvp('bot-rematch');
        this.send({type:'spar'});break;
      case 'cancel':
        this.intent=a;this.send({type:'cancel'});break;
      case 'room-spar':
        if(!this.roomSpar||this.requestedSpar||this.side!==0||this.phase!=='room'||this.seats[1]||!this.connected)return;
        this.requestedSpar=true;this.roomNotice='';
        this.send({type:'room-spar',room:this.room,army:this.selection()});break;
      case 'room-copy':this.link('room',this.room);break;
      case 'replay-copy':this.link('replay',this.replay);break;
      case 'again':this.game=new Lockstep(this.record!.match);this.speed=1;this.fight();break;
      case 'faction':case 'current':case 'preset':
        if(a==='faction')this.temp.data.faction=v==='horde'?'horde':'alliance';
        this.preset=a==='preset'?+v:a==='current'?-1:0;
        this.send({type:'army',army:this.selection()});break;
      case 'banners':case 'sigils':
        this.opts[a]=!this.opts[a];
        if(a==='banners'&&!this.opts.banners)this.opts.sigils=false;
        this.send({type:'options',...this.opts});break;
      case 'ready':case 'rematch':
        this.send({type:'ready',ready:!this.seats[this.side]?.ready,army:this.selection()});break;
    }
  }
  private clearArena(){this.staged?.remove();this.staged=undefined;this.arena?.destroy();this.arena=undefined}
  private closeOrAsk(){
    if(this.friendWarm&&this.connected){
      this.send({type:'room-return',room:this.room});return;
    }
    if(this.phase==='countdown'&&this.connected)return;
    if(this.phase==='battle'&&this.side<2){
      const ask=this.body.querySelector('.net-confirm');
      if(ask)ask.remove();
      else this.body.insertAdjacentHTML('beforeend',`<section class="net-confirm"><div class="net-panel">确定认输？
        ${key('back','继续战斗')}${key('confirm','确认认输')}</div></section>`);
      return;
    }
    document.removeEventListener('visibilitychange',this.visibility);
    this.phase='closed';clearTimeout(this.retry);cancelAnimationFrame(this.frame);
    this.socket?.close();this.socket=undefined;this.clearArena();
    if(this.tracking&&!this.bot)metrics.leave();
    const background=this.background;this.unpin();this.root.close();this.root.remove();
    const url=new URL(location.href);
    url.searchParams.delete('room');url.searchParams.delete('replay');
    history.replaceState(null,'',url);this.exit(background);
  }
  snapshot(){
    const g=this.game,s=this.arena?.view.sim;
    return {phase:this.phase,bot:this.bot,friendWarm:this.friendWarm,instructor:this.game?.match.instructor,background:this.background,assets:this.assets.state,connected:this.connected,side:this.side,room:this.room,tick:g?.tick||0,
      spectators:this.spectators,spectator:this.side>1,hash:g?.hash(),rtt:this.rtt,replay:this.replay,
      reserved:!!this.arena?.orders.order.active,elixir:s?.elixir,crowns:s?.crowns,
      sim:s&&{units:s.units.map(a=>({id:a.unit?.id,x:a.x,z:a.z,hp:a.hp,side:a.side}))}};
  }
}

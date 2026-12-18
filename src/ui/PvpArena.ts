import { unitCard } from './Lineup';
import { portrait, portraitUrl } from './common';
import { handBond } from './BattleHud';
import { formation } from '../data/bonds';
import { Battlefield3D } from '../engine/Battlefield3D';
import { Battlefield } from '../engine/Battlefield';
import { BattleCues } from './BattleCues';
import { BattleOrders } from './BattleOrders';
import { PvpView } from './PvpView';
import { UNITS } from '../data/units';
import { emotes, type Lockstep, type Command } from '../engine/PvpMatch';
import type { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';

export function key(name:string,label:string,value:number|string='',style=''){
  return `<button type="button" data-pvp="${name}" data-value="${value}" class="${style}">${label}</button>`;
}
export function medal(id:number){
  return `<img alt="" src="${portraitUrl(id)}">`;
}
export class PvpArena {
  readonly view:PvpView;
  readonly orders:BattleOrders;
  private readonly field:Battlefield3D|Battlefield;
  private readonly teams:ReturnType<typeof formation>;
  private readonly cards:HTMLButtonElement[];
  private readonly cues:BattleCues;
  private slot=-1;
  private last='';
  private emoteAt=-240;
  private bubbles=[0,0];
  private noticeUntil=0;
  private controller=new AbortController();
  muted=false;

  constructor(private root:HTMLElement,readonly game:Lockstep,readonly seat:number,
    private audio:SymphonicAudioEngine,private send:(x:Partial<Command>)=>void,private replay=false, private friendWarm=false){
    const side=seat===1?1:0, sign=side?-1:1;
    this.view=new PvpView(game.sim,side);
    const s=this.view.sim, players=game.match.players, observer=seat>1||replay;
    this.teams=formation(s.deck);
    root.innerHTML=`<section class="net-duel" data-bottom="${s.bannerFaction(0)}" data-top="${s.bannerFaction(1)}">
      <header><span class="rtt"></span><div class="net-bubble top" hidden></div><b>${game.match.instructor?'[AI 教官] '+players[1-side].name.replace(' [AI]',''):players[1-side].name}</b><strong class="score"></strong>
        ${key(observer?'close':'surrender',observer?'退出':friendWarm?'返回':'认输')}</header>
      <div class="net-table"><div id="field" class="pvp-field"></div>
      <div class="cast-title"></div>

      <div class="net-info" hidden></div></div>
      <footer><div class="net-strip"><div class="net-bubble bottom" hidden></div><span class="own">${players[side].name}</span>
        <b class="clock"></b><span class="audience"></span>
        ${replay?key('speed','1×'):observer?'':key('emotes','战吼')+key('mute','静音')}</div>
        ${observer?'<div class="net-witness"></div>':`<div class="net-hand hand">
          ${[0,1,2,3].map(i=>key('card','',i)).join('')}<div class="upcoming"></div>${key('arrow','穿云箭')}</div>
          <div class="net-pool">${s.hasBanners?key('banner','左旗',-1):''}<meter min="0" max="10"></meter><b></b>${s.hasBanners?key('banner','右旗',1):''}</div>
          <div class="net-shouts" hidden>${emotes.map((v,i)=>key('emote',v,i)).join('')}</div>`}
      </footer></section>`;
    this.cards=Array.from(root.querySelectorAll<HTMLButtonElement>('[data-pvp="card"]'));
    const host=this.q('.pvp-field'), toast=(t:string)=>this.notice(t);
    try{ this.field=new Battlefield3D(host,s,audio,toast) }
    catch{
      const canvas=document.createElement('canvas');
      host.replaceChildren(canvas);
      this.field=new Battlefield(canvas,s,audio,toast);
    }
    this.cues=new BattleCues(s,host,root);
    this.orders=new BattleOrders(s,host);
    game.sim.onWeapon=(u,x,k)=>audio.weapon(u,x*sign,k);
    game.sim.onFoot=(u,x,b)=>audio.foot(u,x*sign,b);
    audio.playTrack(4);
    if(!observer)this.input(host);
    this.render(0);
  }
  private q<T extends HTMLElement=HTMLElement>(selector:string){return this.root.querySelector<T>(selector)!}
  notice(t:string){
    const el=this.q('.net-info');
    el.textContent=t;el.hidden=false;this.noticeUntil=performance.now()+1550;
  }
  private input(host:HTMLElement){
    const opts={signal:this.controller.signal};
    let drag=-1;
    this.root.addEventListener('pointerdown',e=>{
      const target=(e.target as HTMLElement).closest<HTMLElement>('[data-pvp="card"]');
      if(!target||!e.isPrimary)return;
      this.action('card',Number(target.dataset.value));
      drag=e.pointerId;
      target.setPointerCapture(drag);
    },opts);
    this.root.addEventListener('pointermove',e=>{
      if(e.pointerId===drag)this.field.hover(e.clientX,e.clientY);
    },opts);
    this.root.addEventListener('pointercancel',()=>{drag=-1;this.field.hover()},opts);
    this.root.addEventListener('pointerup',e=>{
      if(!e.isPrimary)return;
      const target=e.target as Element;
      if(target.closest('.order-cancel')){this.orders.clear('cancel');return}
      if(e.pointerId!==drag&&!host.contains(target))return;
      drag=-1;
      this.field.hover();
      const raw=this.field.ground(e.clientX,e.clientY);
      if(!raw||this.slot<0)return;
      const sim=this.view.sim,p=sim.deploymentPoint(raw),slot=this.slot;
      if(!sim.canDeploy(0,p.x,p.z))return this.notice('请点己方草地，破塔后可向前部署');
      if(sim.energy<UNITS[sim.queue[slot]].elixirCost){
        if(!this.orders.reserve(slot,p.x,p.z))return this.notice('还差超过 3.5 费，请稍候');
      }else{
        this.orders.clear('replace');
        this.deploy(slot,p.x,p.z);
      }
      this.slot=-1;this.last='';
    },opts);
  }
  private deploy(slot:number,x:number,z:number){
    const k=this.seat===1?-1:1;
    this.send({kind:'deploy',slot,x:k*x,z:k*z,id:this.view.sim.queue[slot]});
  }
  action(a:string,i:number){
    if(this.seat>1||this.replay)return;
    if(a==='card'){
      this.slot=i;this.last='';
      this.notice('点己方草地出兵 · 缺费可预约');
    }
    if(a==='banner')this.send({kind:'banner',lane:this.seat===1?-i:i});
    if(a==='arrow')this.send({kind:'arrow'});
    if(a==='emotes'){
      const el=this.q('.net-shouts');el.hidden=!el.hidden;
    }
    if(a==='emote'){
      this.q('.net-shouts').hidden=true;
      if(this.game.tick-this.emoteAt<240)return this.notice('战吼冷却中');
      this.send({kind:'emote',id:i});
    }
    if(a==='mute'){
      this.muted=!this.muted;
      this.q('[data-pvp="mute"]').textContent=this.muted?'取消静音':'静音';
      if(this.muted)this.bubbles=[0,0];
    }
  }
  effect(c:Command){
    if(c.kind==='arrow'||c.kind==='banner')this.audio.playTrack(6);
    if(c.kind!=='emote')return;
    if(c.side===this.seat)this.emoteAt=c.tick;
    if(this.muted)return;
    const i=c.side===this.view.side?1:0;
    const bubble=this.q(i?'.bottom':'.top');
    bubble.textContent=emotes[c.id!];bubble.hidden=false;
    this.bubbles[i]=performance.now()+2500;
  }
  status(rtt:number,n:number){
    this.q('.audience').textContent=this.replay?'战报回放':this.friendWarm?'教官热身 · 好友入房即切回':'👁 '+n+' 人观战中';
    const el=this.q('.rtt');
    el.textContent=this.replay?'回放':this.seat>1?'实时观战':this.friendWarm?'● 等好友':this.game.match.instructor?'● 排真人中 '+rtt+' ms':'● '+rtt+' ms';
    el.classList.toggle('slow',rtt>150);
  }
  render(dt:number){
    this.view.update();
    const s=this.view.sim,now=performance.now();
    this.field.render(now/1000,dt);
    this.audio.battleMusic(s.crowns.some(Boolean),s.overtime||s.elapsed>=s.doubleAt);
    this.cues.update('');
    if(this.noticeUntil&&this.noticeUntil<=now){this.q('.net-info').hidden=true;this.noticeUntil=0}
    if(now>=this.bubbles[0])this.q('.top').hidden=true;
    if(now>=this.bubbles[1])this.q('.bottom').hidden=true;
    const o=this.orders.order;
    if(o.active){
      const state=o.check(s);
      if(state==='ready'){this.deploy(o.slot,o.x,o.z);this.orders.clear('deployed')}
      else if(state==='expired')this.orders.clear('expired');
      else this.orders.refresh();
    }
    const stamp=[...s.queue,...s.crowns,...s.elixir.map(n=>Math.floor(n*10)),s.skyArrowWait,
      s.usedSkyArrowThisMatch,Math.ceil(s.remaining),this.slot].join('/');
    if(stamp===this.last)return;
    this.last=stamp;
    this.q('.score').textContent=s.crowns.join(' ∶ ');
    const time=Math.max(0,Math.ceil(s.remaining));
    this.q('.clock').textContent=(s.overtime?'加时 ':'')+Math.floor(time/60)+':'+String(time%60).padStart(2,'0');
    if(this.seat>1||this.replay){
      this.q('.net-witness').textContent='蓝方 '+s.energy.toFixed(1)+'　圣水　'+s.elixir[1].toFixed(1)+' 红方';
      return;
    }
    this.q<HTMLMeterElement>('meter').value=s.energy;
    this.q('.net-pool b').textContent=s.energy.toFixed(1);
    for(let i=0;i<4;i++){
      const id=s.queue[i],u=UNITS[id];
      let b=this.cards[i];
      if(b.dataset.id!==String(id)){
        const t=document.createElement('template');
        t.innerHTML=unitCard(s.store,id,{action:'card',slot:i});
        const card=t.content.firstElementChild as HTMLButtonElement;
        delete card.dataset.action;
        card.dataset.pvp='card';
        card.dataset.value=String(i);card.dataset.id=String(id);card.dataset.cost=String(u.elixirCost);
        b.replaceWith(card);
        b=this.cards[i]=card;
      }
      const active=i===this.slot, bond=this.teams.get(id)?.bond;
      const cue=bond?handBond(s.units,id,bond):0;
      const label=cue===16?'即觉醒':cue===32?'并肩':active&&cue>=64?(cue===64?'缺1人':'缺2人'):'';
      if(label!==(b.dataset.resonance??'')){
        if(label){b.dataset.resonance=label;b.setAttribute('aria-description',bond!.name+' · '+label)}
        else {delete b.dataset.resonance;b.removeAttribute('aria-description')}
      }
      if(active!==b.classList.contains('selected')){
        b.classList.toggle('selected',active);
        b.setAttribute('aria-pressed',String(active));
      }
      b.classList.toggle('short',s.energy<u.elixirCost);
    }
    const next=s.queue[4],upcoming=this.q('.upcoming');
    if(upcoming.dataset.id!==String(next)){
      upcoming.dataset.id=String(next);
      upcoming.innerHTML=`<small>下张</small>${portrait(next)}<small>${UNITS[next].elixirCost} 费</small>`;
      upcoming.setAttribute('aria-label','下张 '+UNITS[next].name+' '+UNITS[next].elixirCost+'费');
    }
    const arrow=this.q<HTMLButtonElement>('[data-pvp="arrow"]');
    arrow.disabled=s.usedSkyArrowThisMatch||s.skyArrowWait>0;
    arrow.innerHTML='穿云箭<br>'+(s.usedSkyArrowThisMatch?'已用':s.skyArrowWait?s.skyArrowWait+'s':s.skyArrowEmergency?'救场':'就绪');
  }
  destroy(){
    this.controller.abort();this.orders.destroy();this.cues.destroy();this.field.dispose();
    const s=this.game.sim;
    s.onRiverImpact=s.onFx=s.onFoot=s.onSound=s.onWeapon=undefined;
    this.audio.resetBattleMusic();
  }
}

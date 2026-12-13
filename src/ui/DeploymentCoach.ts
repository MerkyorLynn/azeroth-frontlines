import type { CombatSim } from '../engine/CombatSim';
import { UNITS } from '../data/units';
import { BANK, BRIDGE_X, POCKET_DEPTH, screenZ, type Point } from '../engine/geometry';
import { metrics } from '../platform/analytics';
import { triggerTactilePulse } from '../platform/minigameAdapter';

// Only a real hand deployment ends the first lesson. An item can also spawn units.
export class DeploymentCoach {
  private prompt: HTMLElement;
  private grid: HTMLElement;
  private path?: HTMLElement;
  private observer?: ResizeObserver;
  private zoneUntil = 0;
  private zoneHint = '';
  private pockets = -1;
  private waiting = -1;
  private nextHint = Infinity;
  private handSince = Infinity;
  private taps = 0;
  private nudged = false;
  private first: boolean;
  private queued = false;
  private readyUntil = 0;
  private pointed = false;
  private handReported = false;
  private lastCard = 0;
  private arrow = false;
  constructor(private sim: CombatSim, private host: HTMLElement, private root: HTMLElement, slot: number) {
    this.first = sim.mode === 'campaign' && sim.stage === 1;
    this.grid = document.createElement('div');
    this.grid.className = 'drop-grid';
    this.grid.hidden = true;
    this.grid.setAttribute('aria-hidden', 'true');
    this.grid.style.setProperty('--bank', screenZ(-BANK)*100+'%');
    this.grid.style.setProperty('--pocket-height',(screenZ(-BANK)/screenZ(-POCKET_DEPTH)-1)*100+'%');
    this.grid.style.setProperty('--push', screenZ(-POCKET_DEPTH)*100+'%');
    this.grid.innerHTML='<div class="enemy-line left"></div><div class="enemy-line right"></div><div class="allied-grass"></div>';
    host.append(this.grid);
    this.prompt = document.createElement('div');
    this.prompt.className = 'drop-note';
    this.prompt.hidden = true;
    host.append(this.prompt);
    if (this.first) {
      const path = this.path = document.createElement('div');
      path.className = 'drop-path';
      path.setAttribute('aria-hidden','true');
      path.innerHTML = `<svg width="100%" height="100%"><path class="track"/><path class="stroke"/><path class="head"/></svg>
        <svg class="finger" viewBox="0 0 40 44"><path d="M11 25V7a3.5 3.5 0 0 1 7 0v12-3a3 3 0 0 1 6 0v3-1a3 3 0 0 1 6 0v3a3 3 0 0 1 6 0v8c0 6-5 8-6 12H14C13 35 5 30 3 25q-1-6 5-4Z"/></svg>`;
      root.append(path);
      const btn = root.querySelector<HTMLElement>(`.hand [data-value="${slot}"]`)!;
      const align = () => {
        if(!path.isConnected) return;
        const b=btn.getBoundingClientRect(), f=host.getBoundingClientRect();
        const x=b.left+b.width/2, y=b.top+b.height*.4, tx=f.left+f.width*(slot < 2 ? .28 : .72), ty=f.top+f.height*screenZ(3.12);
        const mid=f.bottom - f.height*.08, bend=tx+(slot<2?-1:1)*f.width*.18;
        const curve=`M ${x} ${y} Q ${x} ${y-45} ${bend} ${mid} Q ${bend} ${ty+30} ${tx} ${ty+12}`;
        path.querySelectorAll('.track,.stroke').forEach(p=>p.setAttribute('d',curve));
        path.querySelector('.head')!.setAttribute('d',`M ${tx-7} ${ty+20} l7 -9 7 9`);
        path.style.setProperty('--route',`path("${curve}")`);
      };
      this.observer = new ResizeObserver(align);
      for (const e of [root,host,btn]) this.observer.observe(e);
      align();
    }
  }
  select(slot: number) {
    const s=this.sim, id=s.queue[slot];
    this.zoneUntil=0;
    this.lastCard=id;
    this.queued=s.energy<UNITS[id].elixirCost;
    this.waiting=this.queued?slot:-1;
    this.readyUntil=0;
    if(this.queued) metrics.attempt('no_elixir',id,s.elapsed);
    if(!this.first)return;
    if (this.path) this.path.hidden=true;
    if(!this.pointed) this.handSince=Math.min(this.handSince,s.elapsed);
    if(++this.taps>=2)this.nextHint=Math.min(this.nextHint,s.elapsed+3);
  }
  usedArrow() {
    if(!this.first)return;
    this.arrow=true;
    this.nextHint=Math.min(this.nextHint,this.sim.elapsed+3);
  }
  ground(valid:boolean,slot:number,p:Point) {
    this.zoneUntil=0;
    if (slot >= 0) this.pointed=true;
    this.nextHint=Infinity;
    this.nudged=!valid;
    if(valid || slot<0) return;
    metrics.attempt('bad_zone',this.sim.queue[slot],this.sim.elapsed);
    const bridge=p.x<0?-BRIDGE_X:BRIDGE_X;
    const open=this.sim.canDeploy(0,bridge,-POCKET_DEPTH);
    this.zoneHint=p.z>=-BANK ? (p.z<=BANK?'河道不能出兵 · 点己方绿格':'请在绿色网格内出兵')
      : open?'已破塔 · 点同路桥头绿格':p.x===0?'请在左右两路绿格出兵':'攻破'+(p.x<0?'左':'右')+'塔，解锁对岸桥头';
    this.zoneUntil=this.sim.elapsed+1.8;
    this.grid.dataset.denied=p.x<0?'left':'right';
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.grid.querySelector('.enemy-line.'+this.grid.dataset.denied)?.animate(
        [{filter:'brightness(1.8)'},{filter:'brightness(1)'}],{duration:380});
    }
  }
  deployed() {
    this.zoneUntil=0;
    this.first=false;
    this.queued=false;
    this.readyUntil=0;
    this.destroy();
  }
  destroy() {
    this.observer?.disconnect();
    this.path?.remove();
    this.host.classList.remove('drop-help');
    this.prompt.hidden=true;
    this.grid.hidden=true;
  }
  update(chosen:number, dragging:boolean) {
    const s=this.sim, t=s.elapsed;
    if(this.first && !dragging) {
      if(t>=this.nextHint)this.nudged=true;
      if(!this.handReported && !this.pointed && t-this.handSince>=3){
        metrics.attempt('hand_only',this.lastCard,t);
        this.handReported=true;
      }
    }
    if(this.grid.hidden !== (chosen<0))this.grid.hidden=chosen<0;
    if(chosen>=0) {
      const pockets=Number(s.canDeploy(0,-BRIDGE_X,-POCKET_DEPTH))+2*Number(s.canDeploy(0,BRIDGE_X,-POCKET_DEPTH));
      if(this.pockets!==pockets) {
        this.grid.classList.toggle('left-open',!!(pockets&1));
        this.grid.classList.toggle('right-open',!!(pockets&2));
        this.pockets=pockets;
        this.zoneUntil=0;
      }
    }
    let text='';
    if(chosen>=0) {
      const cost=UNITS[s.queue[chosen]].elixirCost;
      const due=cost-s.energy, eta=s.secondsToAfford(cost);
      const btn=this.root.querySelector<HTMLElement>(`.hand [data-value="${chosen}"]`)!;
      if(due>0) {
        let ring=btn.querySelector<HTMLElement>('.fee-clock');
        if(!ring){
          ring=document.createElement('span');ring.className='fee-clock';
          ring.setAttribute('aria-hidden','true');btn.append(ring);
        }
        const seconds=(Math.ceil(eta*10)/10).toFixed(1);
        ring.textContent=seconds+'s';
        ring.style.setProperty('--charged',s.energy/cost*100+'%');
        text='还差 '+(Math.ceil(due*10)/10).toFixed(1)+' 圣水 · 约 '+seconds+' 秒';
      } else if(this.queued && chosen===this.waiting) {
        this.queued=false;
        this.readyUntil=t+1.2;
        btn.querySelector('.fee-clock')?.remove();
        btn.classList.add('charged');
        if(!matchMedia('(prefers-reduced-motion: reduce)').matches)triggerTactilePulse();
      }
      if(!text && t<this.readyUntil)text='费用已够 · 点亮起的草地出兵';
    }
    if(!text && this.first && !dragging)
      text=chosen>=0 ? (this.nudged?'点任一光圈出兵':'已选中 · 再点己方草地出兵') :
        this.arrow?'援军已到 · 选手牌再点草地':'拖入我方草地，或点牌后再点草地出兵';
    if(!text && s.mode==='campaign' && s.stage===2 && t<5 && chosen<0)
      text=s.factions[0]==='horde'?'城防怕攻城 · 让爆破工兵跟上前排':'城防怕攻城 · 让铁炉破城兵跟上前排';
    const denied=chosen>=0 && t<this.zoneUntil;
    if(denied)text=this.zoneHint;
    this.prompt.classList.toggle('blocked-note',denied);
    this.prompt.classList.toggle('fee-note', !denied && !this.first && chosen>=0);
    if(this.prompt.hidden !== !text)this.prompt.hidden=!text;
    if(this.prompt.textContent!==text)this.prompt.textContent=text;
    this.host.classList.toggle('drop-help',this.first && this.nudged);
    return this.first && (this.nudged || chosen>=0);
  }
}

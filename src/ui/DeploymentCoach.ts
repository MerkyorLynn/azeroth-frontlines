import type { CombatSim } from '../engine/CombatSim';
import { UNITS } from '../data/units';
import { BANK, BRIDGE_X, POCKET_DEPTH, screenX, clamp, EDGE_X, EDGE_Z, screenZ, type Point } from '../engine/geometry';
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
  private selected = -1;
  private anchor?: Point;
  private target?: HTMLElement;
  private tip?: HTMLElement;
  private reflow?: () => void;
  private alignId = 0;
  private step = 0;
  suggested = -1;
  get second() { return this.step === 1; }
  get active() { return this.first; }
  private nudged = false;
  private first: boolean;
  private queued = false;
  private readyUntil = 0;
  private pointed = false;
  private handReported = false;
  private lastCard = 0;
  private arrow = false;
  constructor(private sim: CombatSim, private host: HTMLElement, private root: HTMLElement) {
    this.first = false;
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
    this.prompt.setAttribute('role','status');
    if (!sim.store.data.deployTaught) this.begin(sim.store.data.deployCount);
  }
  begin(step: number) {
    this.first=true;
    this.step=step;
    this.anchor=undefined;
    const {root,host}=this;
    this.target=document.createElement('div');
    this.target.className='deploy-target';
    this.target.innerHTML='<span>点此出兵 ↓</span>';
    this.target.setAttribute('aria-hidden','true');
    this.tip=document.createElement('div');
    this.tip.className='territories';
    this.tip.innerHTML='<span class="territory-home">我方出兵区（点按或拖入草地）</span><span class="territory-away">敌方领地（破塔前不可落子）</span>';
    host.append(this.target, this.tip);
      const path = this.path = document.createElement('div');
      path.className = 'drop-path';
      path.setAttribute('aria-hidden','true');
      path.innerHTML = `<svg width="100%" height="100%"><path class="track"/><path class="stroke"/><path class="head"/></svg>
        <svg class="finger" viewBox="0 0 40 44"><path d="M11 25V7a3.5 3.5 0 0 1 7 0v12-3a3 3 0 0 1 6 0v3-1a3 3 0 0 1 6 0v3a3 3 0 0 1 6 0v8c0 6-5 8-6 12H14C13 35 5 30 3 25q-1-6 5-4Z"/></svg>`;
      root.append(path);
    this.observer=new ResizeObserver(()=>this.reflow?.());
    this.plan();
  }
  private plan() {
    const s=this.sim;
    this.host.dataset.deployStep=String(this.step+1);
    this.selected=-1;
    this.nudged=false;
    this.pointed=false;
    this.nextHint=this.handSince=Infinity;
    const scores=s.queue.slice(0,4).map(id=>{
      const u=UNITS[id];
      return (u.elixirCost>s.energy?20:0)+((u.attackRange>=3)===this.second?0:8)+u.elixirCost;
    });
    this.suggested=scores.indexOf(Math.min(...scores));
    this.connect(this.suggested);
  }
  private connect(slot:number) {
    const {path, target, root, host}=this;
    if(!path || !target)return;
    this.reflow=()=>{
      const btn=root.querySelector<HTMLElement>('.hand [data-value="'+slot+'"]');
      if(!btn || !path.isConnected)return;
      const b=btn.getBoundingClientRect(), f=host.getBoundingClientRect();
      const x=b.left+b.width/2, y=b.top+b.height*.36;
      // On very short landscape boards there is room beside the board but not inside it.
      const outside=f.width<270 && f.left>122;
      const container=outside?root:host;
      for(const node of [this.tip!,this.prompt]) {
        if(node.parentNode!==container)container.append(node);
        node.classList.toggle('board-rail',outside);
        node.style.setProperty('--gutter', f.left+'px');
        node.style.setProperty('--mid', (f.top+f.height/2)+'px');
        node.style.setProperty('--base', (f.bottom-30)+'px');
      }
      const lane=this.anchor?.x ?? (slot<2?-BRIDGE_X:BRIDGE_X);
      const z=clamp((this.anchor?.z??3.12)+(this.second?1.5:0),BANK+.85,EDGE_Z-1.6);
      const tx=clamp(screenX(clamp(lane,-EDGE_X,EDGE_X))*f.width,Math.min(43,.24*f.width),Math.max(f.width-43,.76*f.width))+f.left;
      const ty=f.top+f.height*screenZ(z);
      target.classList.toggle('left-target',tx<f.left+f.width/2);
      target.style.left=(tx-f.left)+'px';
      target.style.top=(ty-f.top)+'px';
      const bend=tx+(tx<f.left+f.width/2?-1:1)*f.width*.13;
      const curve=`M ${x} ${y} C ${x} ${y-38} ${bend} ${Math.max(ty+26,f.bottom)} ${tx} ${ty+12}`;
      path.querySelectorAll('.track,.stroke').forEach(p=>p.setAttribute('d',curve));
      path.querySelector('.head')!.setAttribute('d',`M ${tx-7} ${ty+20} l7 -9 7 9`);
      path.style.setProperty('--route',`path("${curve}")`);
    };
    this.observer?.disconnect();
    for(const el of [root,host,root.querySelector('.hand')])if(el)this.observer?.observe(el);
    this.reflow();
    cancelAnimationFrame(this.alignId);
    this.alignId=requestAnimationFrame(()=>this.reflow?.());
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
    const repeat=this.selected===slot;
    this.selected=slot;
    if(!this.pointed)this.handSince=Math.min(this.handSince,s.elapsed);
    this.nudged=repeat&&!this.queued;
    this.nextHint=this.queued?Infinity:s.elapsed+2.2;
    this.connect(slot);
  }
  // Tapping the label should lead to precisely the same lane as tapping the ring.
  tapLabel(x:number,y:number) {
    if(!this.active || !this.target?.classList.contains('ready'))return;
    const label=this.target.firstElementChild!.getBoundingClientRect();
    if(x<label.left || x>label.right || y<label.top || y>label.bottom)return;
    const ring=this.target.getBoundingClientRect();
    return [ring.left+ring.width/2,ring.top+ring.height/2] as const;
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
    const left=p.x<0 || (p.x===0 && this.sim.canDeploy(0,-BRIDGE_X,-POCKET_DEPTH));
    const open=this.sim.canDeploy(0,left?-BRIDGE_X:BRIDGE_X,-POCKET_DEPTH);
    this.zoneHint=open?'已破塔 · 点同路桥头绿格':p.x===0?'攻破守卫塔，解锁对岸桥头':'攻破'+(left?'左':'右')+'塔，解锁对岸桥头';
    this.zoneUntil=this.sim.elapsed+1.8;
    this.grid.dataset.denied=left?'left':'right';
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.grid.querySelector('.enemy-line.'+this.grid.dataset.denied)?.animate(
        [{filter:'brightness(1.8)'},{filter:'brightness(1)'}],{duration:380});
    }
  }
  deployed(x:number,z:number) {
    this.zoneUntil=this.readyUntil=0;
    this.queued=false;
    this.grid.hidden=this.prompt.hidden=true;
    if(!this.first)return;
    const commander = this.sim.finishPlacementLesson();
    this.arrow=false;
    if(++this.step===2) { this.destroy(); return commander; }
    this.anchor={x,z};
    this.plan();
  }
  destroy() {
    this.first=false;
    this.suggested=this.selected=-1;
    this.reflow=undefined;
    cancelAnimationFrame(this.alignId);
    this.observer?.disconnect();
    this.path?.remove();
    this.target?.remove();
    this.tip?.remove();
    if(this.prompt.parentNode!==this.host)this.host.append(this.prompt);
    this.prompt.classList.remove('board-rail');
    delete this.host.dataset.deployStep;
    this.host.classList.remove('drop-help');
    this.prompt.hidden=this.grid.hidden=true;
  }
  update(chosen:number, dragging:boolean, rescueActive=false) {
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
        this.nextHint=t+2.2;
        this.readyUntil=t+1.2;
        btn.querySelector('.fee-clock')?.remove();
        btn.classList.add('charged');
        if(!matchMedia('(prefers-reduced-motion: reduce)').matches)triggerTactilePulse();
      }
      if(!text && t<this.readyUntil)text='费用已够 · 点亮起的草地出兵';
    }
    if(this.first) {
      const rescue=this.nudged && chosen>=0 && !this.queued;
      this.target!.classList.toggle('nudged',rescue);
      this.target!.classList.toggle('ready',chosen>=0&&!this.queued);
      this.path!.classList.toggle('rescue',rescue);
      if(!text || rescue)text=chosen>=0 ? (rescue?'已选好卡牌 · 请点上方绿色草地出兵 ↑':'② 点金圈，或点绿色草地出兵')
        : this.second ? '漂亮！再选一张后排卡，落在前排身后掩护 ↑'
        : this.arrow?'援军已到 · 选手牌再点草地':'① 点选发光卡牌，或直接拖向草地';
    }
    if(!text && s.mode==='campaign' && s.stage===2 && t<5 && chosen<0)
      text=s.factions[0]==='horde'?'城防怕攻城 · 让爆破工兵跟上前排':'城防怕攻城 · 让铁炉破城兵跟上前排';
    if (rescueActive && (this.queued || this.first)) text='';
    const denied=chosen>=0 && t<this.zoneUntil;
    if(denied)text=this.zoneHint;
    this.prompt.classList.toggle('blocked-note',denied);
    this.prompt.classList.toggle('fee-note', !denied && !this.first && chosen>=0);
    if(this.prompt.hidden !== !text)this.prompt.hidden=!text;
    if(this.prompt.textContent!==text)this.prompt.textContent=text;
    this.host.classList.toggle('drop-help',this.first && (this.nudged || (chosen>=0&&!this.queued)));

  }
}

import { canReserve } from '../engine/DeploymentOrder';
import type { BattleHud } from './BattleHud';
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
  private track?: SVGPathElement;
  private stroke?: SVGPathElement;
  private head?: SVGPathElement;
  private fee?: HTMLElement;
  private progress = -1;
  private charged?: HTMLElement;
  private readonly lines: HTMLElement[];
  private connected = -1;
  private curve = '';
  private rescue = false;
  private ready = false;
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
  constructor(
    private sim: CombatSim,
    private host: HTMLElement,
    private root: HTMLElement,
    private view: BattleHud,
  ) {
    this.first = false;
    this.grid = document.createElement('div');
    this.grid.className = 'drop-grid';
    this.grid.hidden = true;
    this.grid.setAttribute('aria-hidden', 'true');
    this.grid.style.setProperty('--bank', screenZ(-BANK)*100+'%');
    this.grid.style.setProperty('--pocket-height',(screenZ(-BANK)/screenZ(-POCKET_DEPTH)-1)*100+'%');
    this.grid.style.setProperty('--push', screenZ(-POCKET_DEPTH)*100+'%');
    this.grid.innerHTML='<div class="enemy-line left"></div><div class="enemy-line right"></div><div class="allied-grass"></div>';
    this.lines = Array.from(this.grid.querySelectorAll<HTMLElement>('.enemy-line'));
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
    this.track = path.querySelector<SVGPathElement>('.track')!;
    this.stroke = path.querySelector<SVGPathElement>('.stroke')!;
    this.head = path.querySelector<SVGPathElement>('.head')!;
    this.observer = new ResizeObserver(this.reflow);
    this.plan();
    this.handChanged();
  }
  private plan() {
    const s=this.sim;
    this.host.dataset.deployStep=String(this.step+1);
    this.selected=-1;
    this.nudged=false;
    this.pointed=false;
    this.nextHint=this.handSince=Infinity;
    let lowest = Infinity;
    for (let i = 0; i < 4; i++) {
      const u = UNITS[s.queue[i]];
      const score = (u.elixirCost > s.energy ? 20 : 0) + ((u.attackRange >= 3) === this.second ? 0 : 8) + u.elixirCost;
      if (score < lowest) {
        this.suggested = i;
        lowest = score;
      }
    }
    this.connect(this.suggested);
  }
  // A deployment replaces the entire hand. Drop all references to detached
  // buttons, then follow the current hand through rotation and viewport changes.
  handChanged() {
    this.clearCharge();
    if (!this.first || !this.observer) return;
    this.observer.disconnect();
    this.observer.observe(this.root);
    this.observer.observe(this.host);
    this.observer.observe(this.view.hand);
    this.curve = '';
    this.connect(this.connected);
  }
  private connect(slot: number) {
    this.connected = slot;
    if (!this.alignId) this.alignId = requestAnimationFrame(this.reflow);
  }
  private reflow = () => {
    cancelAnimationFrame(this.alignId);
    this.alignId = 0;
    const { path, target, root, host, connected: slot } = this;
    const btn = this.view.cards[slot];
    if (!btn || !target || !path?.isConnected) return;
    const b = btn.getBoundingClientRect(), f = host.getBoundingClientRect();
    const sideways = this.view.console.getBoundingClientRect().left >= f.right;
    const x = b.left + b.width / 2, y = sideways ? b.top - 10 : b.top + b.height * .36;
    const lane = this.anchor?.x ?? (slot < 2 ? -BRIDGE_X : BRIDGE_X);
    const outside = f.width < 270 && f.left > 122;
    const frontZ = f.height < 200 ? 1.9 : 2.05;
    const z = clamp((this.anchor?.z ?? frontZ) + (this.second ? 1.45 : 0), BANK + .3, EDGE_Z - 1.6);
    const tx = clamp(screenX(clamp(lane, -EDGE_X, EDGE_X)) * f.width,
      Math.min(43, .24 * f.width), Math.max(f.width - 43, .76 * f.width)) + f.left;
    let ty = f.top + f.height * screenZ(z);
    // Labels use CSS pixels, so a fixed world distance fails on short boards.
    // A deep first deployment can also require following behind the guard.
    const radius = target.offsetWidth / 2 + (outside ? 1 : 3);
    for (const label of host.querySelectorAll('.tower-life:not(.foe)')) {
      const r = label.getBoundingClientRect();
      if (tx + radius <= r.left || tx - radius >= r.right || ty + radius <= r.top || ty - radius >= r.bottom) continue;
      const front = r.top - radius;
      ty = this.anchor && front <= f.top + f.height * screenZ(this.anchor.z) ? r.bottom + radius : front;
    }
    const left = tx < f.left + f.width / 2;
    const sign = left ? -1 : 1;
    const bend = tx + sign * f.width * .13;
    const rail = left ? f.left + 4 : f.right - 4;
    const curve = outside
      ? `M ${x} ${y} Q ${x} ${f.bottom} ${rail} ${f.bottom-12} L ${rail} ${ty+16} Q ${rail} ${ty} ${tx+sign*10} ${ty}`
      : sideways
      ? `M ${x} ${y} C ${x-24} ${y-8} ${f.right+20} ${y-8} ${f.right} ${y-8} S ${tx+68} ${ty} ${tx+14} ${ty}`
      : `M ${x} ${y} C ${x} ${y-38} ${bend} ${Math.max(ty+26,f.bottom)} ${tx} ${ty+12}`;
    if (curve === this.curve) return;
    this.curve = curve;
    // On very short landscape boards there is room beside the board but not inside it.
    for (const node of [this.tip!, this.prompt]) {
      const container = outside ? root : sideways && node === this.prompt ? this.view.console : host;
      if (node.parentNode !== container) container.append(node);
      node.classList.toggle('board-rail', outside);
      node.style.setProperty('--gutter', f.left + 'px');
      node.style.setProperty('--mid', (f.top + f.height / 2) + 'px');
      node.style.setProperty('--base', (f.bottom - 30) + 'px');
    }
    target.classList.toggle('left-target', left);
    target.style.left = (tx - f.left) + 'px';
    target.style.top = (ty - f.top) + 'px';
    this.track!.setAttribute('d', curve);
    this.stroke!.setAttribute('d', curve);
    this.head!.setAttribute('d', outside ? `M ${tx+sign*17} ${ty-5} l${-sign*6} 5 ${sign*6} 5` : sideways ? `M ${tx+22} ${ty-7} l-9 7 9 7` : `M ${tx-7} ${ty+20} l7 -9 7 9`);
    path.style.setProperty('--route', `path("${curve}")`);
  };
  private clearCharge() {
    this.fee?.remove();
    this.charged?.classList.remove('charged');
    this.fee = this.charged = undefined;
    this.progress = -1;
  }
  deselect() {
    this.clearCharge();
    this.queued = false;
    this.selected = this.waiting = -1;
    this.zoneUntil = this.readyUntil = 0;
    this.nudged = false;
    this.nextHint = Infinity;
    if (this.first) this.connect(this.suggested);
  }
  select(slot: number) {
    const s=this.sim, id=s.queue[slot];
    this.clearCharge();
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
    // Move the guide before revealing the target. A second tap may arrive
    // before the next animation frame, especially during initial asset decode.
    this.connected = slot;
    this.reflow();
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
      this.lines[left ? 0 : 1].animate(
        [{filter:'brightness(1.8)'},{filter:'brightness(1)'}],{duration:380});
    }
  }
  pulseBridge(p: Point) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // The selection grid disappears on deployment. Keep the pulse on the board.
    const line = document.createElement('i');
    line.className = 'bridge-pulse';
    line.style.left = screenX(p.x) * 100 + '%';
    line.style.top = screenZ(p.z) * 100 + '%';
    this.grid.after(line);
    const pulse = line.animate([{opacity:1,scale:'0.6 1'}, {opacity:0,scale:'1.4 1'}], {duration:520});
    pulse.onfinish = pulse.oncancel = () => line.remove();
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
    this.ready = this.rescue = false;
    this.connected = -1;
    cancelAnimationFrame(this.alignId);
    this.alignId = 0;
    this.observer?.disconnect();
    this.path?.remove();
    this.target?.remove();
    this.tip?.remove();
    this.observer = undefined;
    this.path = this.tip = this.target = undefined;
    this.track = this.stroke = this.head = undefined;
    if(this.prompt.parentNode!==this.host)this.host.append(this.prompt);
    this.prompt.classList.remove('board-rail');
    delete this.host.dataset.deployStep;
    this.host.classList.remove('drop-help');
    this.prompt.hidden=this.grid.hidden=true;
  }
  update(chosen:number, dragging:boolean, rescueActive=false, reserved=false) {
    if (this.path && this.path.hidden !== reserved) this.path.hidden = reserved;
    if (this.tip && this.tip.hidden !== reserved) this.tip.hidden = reserved;
    if (this.target && this.target.hidden !== reserved) this.target.hidden = reserved;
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
      const due=cost-s.energy;
      const btn = this.view.cards[chosen];
      if(due>0) {
        let ring = this.fee;
        if(!ring){
          ring = this.fee = document.createElement('span'); ring.className='fee-clock';
          ring.setAttribute('aria-hidden','true');btn.append(ring);
        }
        const seconds=(Math.ceil(s.secondsToAfford(cost)*10)/10).toFixed(1);
        if (ring.textContent !== seconds+'s') ring.textContent=seconds+'s';
        const tenths = Math.floor(s.energy * 10);
        if (this.progress !== tenths) {
          this.progress = tenths;
          ring.style.setProperty('--charged', tenths * 10 / cost + '%');
        }
        const gap = (Math.ceil(due * 10) / 10).toFixed(1);
        const reservable = canReserve(due);
        ring.classList.toggle('reservable', reservable);
        text = reservable
          ? `差 ${gap} 费 · 点草地预约出兵（约 ${seconds} 秒）`
          : `还差 ${gap} 圣水 · 约 ${seconds} 秒`;
      } else if(this.queued && chosen===this.waiting) {
        this.queued=false;
        this.nextHint=t+2.2;
        this.readyUntil=t+1.2;
        this.fee?.remove();
        this.fee = undefined;
        this.charged = btn;
        btn.classList.add('charged');
        if(!matchMedia('(prefers-reduced-motion: reduce)').matches)triggerTactilePulse();
      }
      if(!text && t<this.readyUntil)text='费用已够 · 点亮起的草地出兵';
    }
    if(this.first) {
      const rescue=this.nudged && chosen>=0 && !this.queued;
      if (this.rescue !== rescue) {
        this.rescue = rescue;
        this.target!.classList.toggle('nudged', rescue);
        this.path!.classList.toggle('rescue', rescue);
      }
      const ready = chosen >= 0 && !this.queued;
      if (this.ready !== ready) this.target!.classList.toggle('ready', this.ready = ready);
      if(!text || rescue)text=chosen>=0 ? (rescue?'已选好卡牌 · 请点上方绿色草地出兵 ↑':'② 点金圈，或点绿色草地出兵')
        : this.second ? '漂亮！再选一张后排卡，落在前排身后掩护 ↑'
        : this.arrow?'援军已到 · 选手牌再点草地':'① 点选发光卡牌，或直接拖向草地';
    }
    if(!text && s.mode==='campaign' && s.stage===2 && t<5 && chosen<0)
      text=s.factions[0]==='horde'?'城防怕攻城 · 让爆破工兵跟上前排':'城防怕攻城 · 让铁炉破城兵跟上前排';
    if (rescueActive && (this.queued || this.first)) text='';
    const denied=chosen>=0 && t<this.zoneUntil;
    if(reserved)text='';
    if(denied)text=this.zoneHint;
    this.prompt.classList.toggle('blocked-note',denied);
    this.prompt.classList.toggle('fee-note', !denied && !this.first && chosen>=0);
    if(this.prompt.hidden !== !text)this.prompt.hidden=!text;
    if(this.prompt.textContent!==text)this.prompt.textContent=text;
    this.host.classList.toggle('drop-help',this.first && (this.nudged || (chosen>=0&&!this.queued)));

  }
}

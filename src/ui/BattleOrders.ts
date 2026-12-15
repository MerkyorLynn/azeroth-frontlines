import { DeploymentOrder, type OrderEnd } from '../engine/DeploymentOrder';
import { screenX, screenZ } from '../engine/geometry';
import { UNITS } from '../data/units';
import { metrics } from '../platform/analytics';
import type { CombatSim } from '../engine/CombatSim';
import '../styles/battle-orders.css';

export class BattleOrders {
  readonly order = new DeploymentOrder();
  private readonly seal = document.createElement('div');
  private readonly cancel = document.createElement('button');
  private readonly count = document.createElement('b');
  private lastGap = -1;
  private lastTime = -1;
  private lastProgress = -1;

  constructor(private sim: CombatSim, private host: HTMLElement) {
    this.seal.className = 'order-seal';
    this.seal.hidden = true;
    this.seal.innerHTML = '<i aria-hidden="true"></i>';
    this.cancel.type = 'button';
    this.cancel.className = 'order-cancel';
    this.cancel.dataset.action = 'queue-cancel';
    this.cancel.append(this.count, document.createTextNode('满费出兵 · 点击取消'));
    this.seal.append(this.cancel);
    host.append(this.seal);
  }

  reserve(slot: number, x: number, z: number) {
    const o = this.order, s = this.sim;
    const moving = o.active;
    if (!o.reserve(s, slot, x, z)) {
      metrics.order('far', s.queue[slot], s.elapsed);
      return false;
    }
    metrics.order(moving ? 'move' : 'reserve', o.id, s.elapsed);
    const style = this.seal.style;
    style.setProperty('--landing-x', screenX(x) * 100 + '%');
    style.setProperty('--landing-z', screenZ(z) * 100 + '%');
    this.seal.classList.toggle('under', screenZ(z) < .5);
    this.cancel.setAttribute('aria-label', '取消预约出兵 · ' + UNITS[o.id].name);
    this.host.classList.add('has-order');
    this.seal.hidden = false;
    this.refresh();
    return true;
  }

  refresh() {
    const o = this.order;
    if (!o.active) return;
    const due = Math.max(0, o.cost - this.sim.energy);
    const gap = Math.ceil(due * 10);
    const time = Math.ceil(this.sim.secondsToAfford(o.cost) * 10);
    if (gap !== this.lastGap || time !== this.lastTime) {
      this.count.textContent = '差 ' + (gap / 10).toFixed(1) + ' 费 · ' + (time / 10).toFixed(1) + ' 秒';
      this.lastGap = gap;
      this.lastTime = time;
    }
    const progress = Math.round((1 - due / o.initialGap) * 100);
    if (progress !== this.lastProgress) {
      this.seal.style.setProperty('--filled', Math.max(0, progress) + '%');
      this.lastProgress = progress;
    }
  }

  clear(reason: OrderEnd) {
    if (!this.order.active) return;
    metrics.order(reason, this.order.id, this.sim.elapsed);
    this.order.clear();
    this.seal.hidden = true;
    this.host.classList.remove('has-order');
  }

  destroy() {
    this.clear('expired');
    this.seal.remove();
  }
}

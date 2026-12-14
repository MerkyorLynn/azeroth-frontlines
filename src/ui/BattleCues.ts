import { Actor, type CombatSim, type Effect } from '../engine/CombatSim';
import { SIGILS } from '../engine/Sigils';
import { UNITS } from '../data/units';
import { SKILLS } from '../data/skills';
import { art } from './Epoch';

const glyphs = {
  spring: 'M12 2C10 6 5 10 5 15a7 7 0 0 0 14 0C19 10 14 6 12 2Z M8 15Q8 18 11 19',
  rider: 'M3 5L12 2L21 5V13Q19 19 12 22Q5 19 3 13Z M7 13L12 8L17 13 M7 17L12 12L17 17',
  frost:
    'M12 1V23M2 6L22 18M2 18L22 6M8 3L12 7L16 3M8 21L12 17L16 21M3 11L7 9L6 5M18 19L17 15L21 13M3 13L7 15L6 19M18 5L17 9L21 11',
};
export class BattleCues {
  private seals: HTMLElement[] = [];
  private stage: HTMLElement;
  private lastCast = -10;
  private previous = '';
  constructor(
    private sim: CombatSim,
    host: HTMLElement,
    root: HTMLElement,
  ) {
    this.stage = root.querySelector('.cast-title')!;
    if (sim.sigils)
      for (const side of ['west', 'east']) {
        const dot = document.createElement('div');
        dot.hidden = true;
        dot.className = 'river-sigil ' + side;
        host.append(dot);
        this.seals.push(dot);
      }
    const render = sim.onFx;
    sim.onFx = (e) => {
      render?.(e);
      if (e.signature) this.cast(e);
    };
  }
  private cast(e: Effect) {
    const id = e.signature!;
    if (UNITS[id].rarity !== 5 || this.sim.elapsed - this.lastCast < 2.4) return;
    this.lastCast = this.sim.elapsed;
    const enemy = e.from instanceof Actor && e.from.side === 1;
    const painting = new URL(art(id, this.sim.store.data.origins.includes(id)), document.baseURI);
    this.stage.innerHTML = `<aside class="myth-cue ${enemy ? 'enemy' : 'ally'}" data-cast="${id}">
      <i aria-hidden="true" class="portrait painted q5" data-portrait="${id}" style="--painting:url('${painting.href}')"></i>
      <div><small>${enemy ? '敌方' : '我方'} · ${UNITS[id].name}</small>
      <strong>${SKILLS[id].name}</strong></div></aside>`;
  }
  update(hint: string) {
    const s = this.sim,
      event = s.sigils;
    if (this.stage.childElementCount && s.elapsed - this.lastCast > 1.95) this.stage.replaceChildren();
    if (!event) return hint;
    const active = event.active(s.elapsed),
      next = event.next;
    const remaining = Math.ceil(event.until - s.elapsed);
    const state = active ? event.round + '-' + event.claimed.join('/') : '';
    if (this.previous !== state) {
      this.previous = state;
      this.seals.forEach((el, i) => {
        el.hidden = !active || event.claimed[i] !== null;
        if (el.hidden) return;
        const type = event.pair[i],
          sigil = SIGILS[type];
        el.style.setProperty('--glow', sigil.color);
        el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyphs[type]}"/></svg><b>${sigil.label}<small>${sigil.effect}</small></b>`;
      });
    }
    if (active) return event.claimed.includes(0) ? '本轮已夺印' : '地面抢印 · ' + remaining + 's';
    if (next !== undefined && next - s.elapsed < 6) return '夺印倒计时 ' + Math.ceil(next - s.elapsed);
    return hint;
  }
}

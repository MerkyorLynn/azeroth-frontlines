import { Actor, type CombatSim, type Effect } from '../engine/CombatSim';
import { bondMedals } from './BondMedals';
import { SIGILS } from '../engine/Sigils';
import { UNITS } from '../data/units';
import { SKILLS } from '../data/skills';
import { art, hasOrigin, isWinterEquipped, myths, painting } from './Epoch';

const glyphs = {
  spring: 'M12 2C10 6 5 10 5 15a7 7 0 0 0 14 0C19 10 14 6 12 2Z M8 15Q8 18 11 19',
  rider: 'M3 5L12 2L21 5V13Q19 19 12 22Q5 19 3 13Z M7 13L12 8L17 13 M7 17L12 12L17 17',
  frost:
    'M12 1V23M2 6L22 18M2 18L22 6M8 3L12 7L16 3M8 21L12 17L16 21M3 11L7 9L6 5M18 19L17 15L21 13M3 13L7 15L6 19M18 5L17 9L21 11',
};
const advantages = {
  magic:'🔮魔法破重甲 135%', pierce:'🏹穿刺破轻甲 150%',
  normal:'⚔普通破中甲 140%', siege:'💣攻城破城防 185%',
};
export class BattleCues {
  private taughtCounter = false;
  private taughtResist = false;
  private resisted = 0;
  private cueAt = -Infinity;
  private cue = '';
  private teach(e: Effect) {
    const {sim} = this;
    if (sim.opts.pvp || (sim.mode !== 'campaign' && sim.mode !== 'bounty') || !e.playerAttack) return;
    const weak = e.tier === 'resist' && (e.playerAttack === 'normal' || e.playerAttack === 'pierce')
      && e.from instanceof Actor && e.from.armor === 'heavy';
    this.resisted = weak ? this.resisted + 1 : 0;
    if (sim.elapsed - this.cueAt < 8) return;
    if (!this.taughtCounter && e.tier === 'counter') {
      this.cue = advantages[e.playerAttack];
      this.taughtCounter = true;
    } else if (!this.taughtResist && this.resisted >= 4 &&
        !sim.units.some(a=>!a.side && a.hp>0 && a.unit?.attackType==='magic')) {
      this.cue = '🛡重甲抗箭 · 换法师破甲';
      this.taughtResist = true;
    } else return;
    this.cueAt = sim.elapsed;
  }
  private seals: HTMLElement[] = [];
  private stage: HTMLElement;
  private readonly shown = [-10, -10];
  private readonly panels: (HTMLElement | null)[] = [null, null];
  private readonly images = new Map<number, HTMLImageElement>();
  private preheat = 0;
  private disposed = false;
  private lastRound = -1;
  private lastWest: number | null = null;
  private lastEast: number | null = null;
  get allyCasting() { return !!this.panels[0]?.isConnected; }
  private awakened = false;
  private salute?: HTMLElement;
  private saluteEnds = 0;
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
      if (e.playerAttack && !(this.taughtCounter && this.taughtResist)) this.teach(e);
      if (e.signature) this.cast(e);
      if (!this.awakened && e.kind === 'hit' && e.text?.startsWith('✦ 羁绊 · ') &&
          e.from instanceof Actor && e.from.side === 0 && e.from.bond) {
        const bond = e.from.bond;
        // Match the pairing that actually went live, including a bonus hero if
        // present. Reserve units, copies and enemy formations don't get credit.
        const ids = [...bond.ids, ...bond.bonus].filter(id => sim.units.some(a =>
          a.side === 0 && a.bond === bond && a.bondActive && a.hp > 0 && a.unit?.id === id));
        if (ids.length < 2 || this.disposed) return;
        this.awakened = true;
        this.saluteEnds = sim.elapsed + 2.2;
        this.salute = document.createElement('span');
        this.salute.className = 'bond-salute';
        this.salute.innerHTML = '<strong>✦ 羁绊觉醒 · ' + bond.name + '</strong>' + bondMedals(ids.slice(0, 3));
        this.stage.append(this.salute);
      }
    };
  }
  private painting(id: number) {
    if (isWinterEquipped(id)) return painting(id, 'winter');
    return painting(id, hasOrigin(id) && this.sim.store.data.origins.includes(id) ? 'origin' : 'ultimate');
  }
  // Called after the first render submission. Let the compositor present it
  // before requesting any art. Keep only the active roster decoded.
  afterFirstFrame() {
    this.preheat = requestAnimationFrame(() => {
      if (this.disposed) return;
      for (const id of myths) {
        if (!this.sim.queues[0].includes(id) && !this.sim.queues[1].includes(id)) continue;
        const image = new Image();
        image.decoding = 'async';
        image.fetchPriority = 'low';
        image.src = this.painting(id);
        this.images.set(id, image);
        void image.decode().catch(() => {
          if (!this.disposed && !image.naturalWidth) {
            image.src = art(id, false, false, true);
            void image.decode().catch(() => {});
          }
        });
      }
    });
  }
  destroy() {
    if (this.disposed) return;
    this.panels.fill(null);
    this.disposed = true;
    cancelAnimationFrame(this.preheat);
    this.images.clear();
    this.salute = undefined;
    this.stage.replaceChildren();
  }
  private cast(e: Effect) {
    const id = e.signature!;
    if (this.disposed || UNITS[id]?.rarity !== 5) return;
    const side = e.from instanceof Actor && e.from.side === 1 ? 1 : 0;
    if (this.sim.elapsed - this.shown[side] < 1.42) return;
    this.shown[side] = this.sim.elapsed;
    const image = this.images.get(id);
    const painting = image?.src ?? new URL(this.painting(id), document.baseURI).href;
    const name = UNITS[id].name.split('·').pop();
    const skill = SKILLS[id].name;
    this.panels[side]?.remove();
    this.stage.insertAdjacentHTML('beforeend', `<aside class="myth-cue ${side ? 'enemy' : 'ally'}" data-cast="${id}">
      <i aria-hidden="true" class="portrait painted q5" data-portrait="${id}" style="--painting:url('${painting}')"></i>
      <i aria-hidden="true" class="cast-glint"></i>
      <div><small><b>${side ? '敌' : '我'}</b> ${name}</small><strong>${skill.replace(/.*·/, part => '<span>'+part+'</span>')}</strong></div></aside>`);
    this.panels[side] = this.stage.lastElementChild as HTMLElement;
    // A long battle can outlive the compositor's decoded image cache. Keep
    // the title and animation live while the full-size portrait decodes again.
    if (image?.complete && image.naturalWidth && typeof image.decode === 'function') {
      const plate = this.panels[side]!.firstElementChild as HTMLElement;
      plate.style.visibility = 'hidden';
      const show = () => { if (plate.isConnected) plate.style.visibility = ''; };
      void image.decode().then(show, show);
    }
  }
  update(hint: string) {
    const s = this.sim,
      event = s.sigils;
    for (let i=0; i<2; i++) {
      if (this.panels[i] && s.elapsed - this.shown[i] >= 1.42) {
        this.panels[i]?.remove();
        this.panels[i] = null;
      }
    }
    if (this.salute && s.elapsed >= this.saluteEnds) {
      this.salute.remove();
      this.salute = undefined;
    }
    if (s.elapsed - this.cueAt < 2.4) hint = this.cue;
    if (!event) return hint;
    const active = event.active(s.elapsed),
      next = event.next;
    const remaining = Math.ceil(event.until - s.elapsed);
    const round = active ? event.round : -1;
    if (this.lastRound !== round || (active && (this.lastWest !== event.claimed[0] || this.lastEast !== event.claimed[1]))) {
      this.lastRound = round;
      this.lastWest = event.claimed[0];
      this.lastEast = event.claimed[1];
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

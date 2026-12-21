import '../styles/bond-resonance.css';
import { formation, type HeroBond } from '../data/bonds';
import { UNITS } from '../data/units';
import { BANNER, type CombatSim } from '../engine/CombatSim';
import { controls } from './BattleView';
import { formatTime } from './common';

const SIDES = [0, 1] as const;
const PAIR = 16, JOIN = 32, MISSING = 64, MISSING_BOTH = MISSING | PAIR;

// Match refreshBond's identity test. Only actors accepted by CombatSim.spawn
// carry a bond, so pets, arrow reinforcements and duplicate copies cannot light it.
export function handBond(units: CombatSim['units'], id: number, bond: HeroBond) {
  // The two finale bonds specifically need both named commanders alive.
  // Simulate this drop, ignoring a bonus member when counting the core pair.
  const strict = bond.stage === 11;
  const bonus = strict && id !== bond.ids[0] && id !== bond.ids[1];
  let cue = MISSING;
  let cores = id === bond.ids[0] ? 1 : id === bond.ids[1] ? 2 : 0;
  for (const a of units) {
    if (a.side !== 0 || a.hp <= 0 || a.bond !== bond) continue;
    const live = a.unit!.id;
    if (live === id) return 0;
    if (!strict) cue = a.bondActive ? JOIN : PAIR;
    else if (live === bond.ids[0]) cores |= 1;
    else if (live === bond.ids[1]) cores |= 2;
  }
  if (!strict) return cue;
  if (cores === 3) return bonus ? JOIN : PAIR;
  return cores ? MISSING : MISSING_BOTH;
}

// One HUD per battle. Only the hand is replaced on deployment. All other
// nodes, including optional rally controls, live for the duration of the match.
export class BattleHud {
  readonly duel: HTMLElement;
  readonly console: HTMLElement;
  readonly title: HTMLElement;
  readonly backdrop: HTMLImageElement;
  readonly aim: SVGSVGElement;
  readonly arrow: HTMLButtonElement;
  readonly guide: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly crowns: HTMLElement;
  private readonly energy: HTMLElement;
  private readonly meter: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly markers: HTMLElement[];
  private readonly signals: { button: HTMLButtonElement; count: HTMLElement; lane: number; shown: number }[];
  hand!: HTMLElement;
  cards!: HTMLButtonElement[];
  private titles: string[] = [];
  private readonly states = new Int8Array(4);
  private readonly teams: ReturnType<typeof formation>;
  private second = -1;
  private overtime = false;
  private home = -1;
  private away = -1;
  private charge = -1;
  private energyUnits = -1;
  private arrows = -2;
  private arrowWait = -1;
  private emergency = false;
  private full = false;
  private double = false;
  private coaching = false;
  private message = '';

  constructor(root: HTMLElement, private sim: CombatSim) {
    const el = <E extends Element = HTMLElement>(selector: string) => root.querySelector<E>(selector)!;
    this.duel = el('.duel');
    this.console = el('.console');
    this.title = el('#arena-title');
    this.backdrop = el<HTMLImageElement>('.backdrop');
    this.aim = el<SVGSVGElement>('.aim');
    this.arrow = el<HTMLButtonElement>('#arrow');
    this.guide = el('#guide');
    this.clock = el('#timer');
    this.crowns = el('#crowns');
    this.energy = el('#energy');
    this.meter = el('.energy-meter i');
    this.panel = el('#controls');
    this.signals = Array.from(root.querySelectorAll<HTMLButtonElement>('.signal'), button => ({
      button, lane: Number(button.dataset.value), count: button.querySelector('b')!, shown: -1,
    }));
    this.markers = sim.hasBanners ? [el('.lane-call.ally'), el('.lane-call.enemy')] : [];
    this.teams = formation(sim.deck);
    this.bindHand();
  }
  private bindHand() {
    this.hand = this.panel.querySelector<HTMLElement>('.hand')!;
    this.cards = Array.from(this.hand.querySelectorAll<HTMLButtonElement>('[data-action="card"]'));
    this.titles = this.cards.map(card=>card.title);
    this.states.fill(-1);
  }
  deal() {
    this.panel.innerHTML = controls(this.sim);
    this.bindHand();
  }
  counters() {
    const s = this.sim, second = Math.ceil(s.remaining);
    if (this.second !== second || this.overtime !== s.overtime) {
      this.clock.textContent = (s.overtime ? '加时 ' : '') + formatTime(second);
      this.second = second;
      if (this.overtime !== s.overtime) this.duel.classList.toggle('overtime', this.overtime = s.overtime);
    }
    if (this.home !== s.crowns[0] || this.away !== s.crowns[1]) {
      this.home = s.crowns[0];
      this.away = s.crowns[1];
      this.crowns.textContent = this.home + ' – ' + this.away;
    }
    const tenths = Math.floor(s.energy * 10);
    if (this.charge !== tenths) {
      this.charge = tenths;
      const units = s.rapid ? tenths : Math.floor(s.energy);
      if (this.energyUnits !== units) {
        this.energy.textContent = s.rapid ? (units / 10).toFixed(1) + '/10' : units + ' / 10';
        this.energyUnits = units;
      }
      this.meter.style.width = tenths + '%';
      const full = s.energy >= 10;
      if (this.full !== full) this.duel.classList.toggle('full', this.full = full);
    }
    const double = s.elapsed >= s.doubleAt;
    if (this.double !== double) this.duel.classList.toggle('double', this.double = double);
    const arrows = s.usedSkyArrowThisMatch ? -1 : s.store.data.skyArrowCount;
    const wait = arrows > 0 ? s.skyArrowWait : 0;
    const emergency = arrows > 0 && !wait && s.skyArrowEmergency;
    if (this.arrows !== arrows || this.arrowWait !== wait || this.emergency !== emergency) {
      this.arrows = arrows;
      this.arrowWait = wait;
      this.emergency = emergency;
      this.arrow.disabled = arrows <= 0 || wait > 0;
      this.arrow.classList.toggle('charging', wait > 0);
      this.arrow.classList.toggle('emergency', emergency);
      this.arrow.title = wait ? '我方任一塔生命低于 72% 或 3 名敌军深入时立即就绪' : '';
      this.arrow.textContent = arrows < 0 ? '本局已用' : wait ? '穿云箭 · ' + wait + 's'
        : (emergency ? '绝境穿云箭 · ×' : '穿云箭 · 四金 ×') + arrows;
    }
  }
  rally() {
    const s = this.sim, own = s.banners[0], wait = Math.ceil(own.ready - s.elapsed);
    let available = 0;
    for (const flag of this.signals) {
      let n = 0;
      if (wait <= 0) {
        for (const unit of s.units) if (s.rallyable(unit, 0, flag.lane)) n++;
      }
      available += n;
      if (flag.button.disabled !== (wait > 0)) flag.button.disabled = wait > 0;
      if (flag.shown !== n) {
        flag.shown = n;
        flag.button.classList.toggle('ready', n > 0);
        flag.count.textContent = n ? String(n) : '';
      }
    }
    for (const side of SIDES) {
      const signal = s.banners[side], marker = this.markers[side], hidden = signal.until <= s.elapsed;
      if (marker.hidden !== hidden) marker.hidden = hidden;
      if (!hidden) {
        const left = signal.lane < 0 ? '10%' : '90%';
        if (marker.style.left !== left) marker.style.left = left;
        const text = (side ? '敌' : '我') + '方 ' + Math.ceil(signal.until - s.elapsed) + 's';
        if (marker.textContent !== text) marker.textContent = text;
      }
    }
    if (own.until > s.elapsed) return own.scored ? '已渡河' : '过桥支援 ' + BANNER.support;
    return wait > 0 ? '冲锋旗 · ' + wait + 's' : available ? '点击亮旗冲锋' : '桥头部署地面兵';
  }
  hint(message: string, coaching: boolean) {
    if (this.coaching !== coaching) this.guide.classList.toggle('coaching', this.coaching = coaching);
    if (this.message !== message) this.guide.textContent = this.message = message;
  }
  highlight(chosen: number, suggestion: number, commander?: number) {
    for (let i = 0; i < this.cards.length; i++) {
      const card = this.cards[i], id = this.sim.queue[i];
      const short = this.sim.energy < UNITS[id].elixirCost, selected = i === chosen;
      const horn = id === commander, suggested = chosen < 0 && i === suggestion && !short;
      const bond = this.teams.get(id)?.bond;
      const candidate = bond ? handBond(this.sim.units, id, bond) : 0;
      const cue = (candidate & MISSING) && !selected ? 0 : candidate;
      const state = cue | Number(short) | (Number(selected) << 1) | (Number(horn) << 2) | (Number(suggested) << 3);
      const previous = this.states[i];
      if (previous === state) continue;
      const changed = previous < 0 ? 15 | cue : previous ^ state;
      if (changed & 1) card.classList.toggle('short', short);
      if (changed & 2) {
        card.setAttribute('aria-pressed', String(selected));
        card.classList.toggle('selected', selected);
      }
      if (changed & 4) card.classList.toggle('horn-ready', horn);
      if (changed & 8) card.classList.toggle('suggested', suggested);
      if (changed & (PAIR | JOIN | MISSING)) {
        if (cue) {
          const missing = cue === MISSING_BOTH ? 2 : cue === MISSING ? 1 : 0;
          const description = '「' + bond!.name + '」羁绊 · ' +
            (missing ? '出兵后还缺 ' + missing + ' 人' : cue === PAIR ? '打出即觉醒' : '出兵可并肩');
          card.dataset.resonance = missing ? '缺' + missing + '人' : cue === PAIR ? '即觉醒' : '并肩';
          card.setAttribute('aria-description', description);
          card.title = this.titles[i] ? this.titles[i]+' · '+description : description;
        } else {
          delete card.dataset.resonance;
          card.removeAttribute('aria-description');
          if (this.titles[i]) card.title = this.titles[i];
          else card.removeAttribute('title');
        }
      }
      this.states[i] = state;
    }
  }
}

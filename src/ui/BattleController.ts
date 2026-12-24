import type { Challenge } from '../engine/ChampionDuel';
import { BONDS } from '../data/bonds';
import { canReserve, MAX_RESERVE } from '../engine/DeploymentOrder';
import { BattleOrders } from './BattleOrders';
import { DeploymentCoach } from './DeploymentCoach';
import { earlyDropFallback } from './EarlyDrop';
import { metrics } from '../platform/analytics';
import { BattleCues } from './BattleCues';
import { WIDTH, DEPTH, BANK, screenX, screenZ, type Point } from '../engine/geometry';
import { Battlefield } from '../engine/Battlefield';
import { skyline } from './Expedition';
import { ARENAS, findArena, type ArenaId } from '../data/arenas';
import { Battlefield3D } from '../engine/Battlefield3D';
import { SoloCombatSim, type CombatSim, type BattleOptions } from '../engine/CombatSim';
import { UNITS } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';
import type { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';
import type { BattleSettlementReport } from '../types';
import { battleView } from './BattleView';
import { BattleHud } from './BattleHud';

export class BattleController {
  sim: CombatSim;
  private field: Battlefield3D | Battlefield;
  private host: HTMLElement;
  private input = new AbortController();
  private frame = 0;
  private last = 0;
  private sample = 0;
  private frames = 0;
  private accumulator = 0;
  private chosen = -1;
  private snappedOrder = false;
  private view: BattleHud;
  private aimMarkup = '';
  private readonly distances: number[] = [];
  private readonly labelX: number[] = [];
  private readonly labelZ: number[] = [];
  private aimValid?: boolean;
  private coach: DeploymentCoach;
  private readonly orders: BattleOrders;
  private cues: BattleCues;
  private artScheduled = false;
  private drag?: { x: number; y: number; id: number; ghost?: HTMLElement };
  private aim?: Point;
  private settled = false;
  private explained = new Set<string>();
  private counterShown = false;
  private counterTimer?: number;
  private horn?: { id: number; until: number; banner: HTMLElement };
  private lastShort = -Infinity;
  private rescued = false;
  private crisisRescued = false;
  private lastAllyMythicAt = -Infinity;
  private arrowTipAt = Infinity;
  private arrowTip?: HTMLElement;
  private deployedHand = false;
  // Only hint for the two lesson partners occupying the first two slots.
  private lessonSlot = -1;
  private lastInput = 0;
  private reminderShown = false;
  private reminderTimer?: number;
  private hudAt = 0;
  fps = 0;
  constructor(
    root: HTMLElement,
    store: PlayerStore,
    opts: BattleOptions,
    private audio: SymphonicAudioEngine,
    private finish: (r: BattleSettlementReport) => void,
    private toast: (msg: string) => void,
    private challenge?:Challenge,
  ) {
    this.sim = challenge?.sim ?? new SoloCombatSim(store, opts);
    const { mode, stage, deck } = this.sim;
    if (mode === 'campaign' && stage >= 5 &&
        BONDS.some(b => b.stage === stage && b.ids.includes(deck[0]) && b.ids.includes(deck[1])))
      this.lessonSlot = 0;
    root.innerHTML = battleView(this.sim,challenge?.name);
    this.host = root.querySelector<HTMLElement>('#field')!;
    try {
      this.field = new Battlefield3D(this.host, this.sim, audio, toast);
    } catch (error) {
      console.warn('WebGL unavailable, using Canvas', error);
      const canvas = document.createElement('canvas');
      this.host.replaceChildren(canvas);
      this.field = new Battlefield(canvas, this.sim, audio, toast);
    }
    this.cues = new BattleCues(this.sim, this.host, root);
    this.host.insertAdjacentHTML(
      'beforeend',
      `<svg class="aim" viewBox="0 0 ${WIDTH} ${DEPTH}" preserveAspectRatio="none" aria-hidden="true"></svg>`,
    );
    if (this.sim.hasBanners)
      this.host.insertAdjacentHTML(
        'beforeend',
        '<div class="lane-call ally" hidden></div><div class="lane-call enemy" hidden></div>',
      );
    this.view = new BattleHud(root, this.sim);
    this.orders = new BattleOrders(this.sim, this.host);
    this.coach = new DeploymentCoach(this.sim, this.host, root, this.view);
    this.sim.onWeapon = (u, x, signature) => audio.weapon(u, x, signature);
    this.sim.onFoot = (unit, x, bridge) => audio.foot(unit, x, bridge);
    const levels = {
      land: 0.26,
      surge: 0.33,
      legion: 0.36,
      ward: 0.22,
      wing: 0.088,
      strike: 0.14,
      rally: 0.38,
      breach: 0.47,
      siege: 0.32,
      flare: 0.41,
    };
    this.sim.onSound = (cue, x) => {
      if (cue === 'bridge') {
        audio.play((['splash', 'cinder', 'icechip'] as const)[this.sim.arena.mode], 0.096, x, 0.12);
        return;
      }
      if (cue === 'flare' || cue === 'rally') this.music();
      if (cue === 'breach' || cue === 'rally') audio.duckBgm(0.26, 740);
      audio.play(cue, levels[cue], x, cue === 'rally' ? 0 : 0.08, cue === 'strike' ? 0.18 : 0);
    };
    this.audio.resetBattleMusic();
    this.music();
    const options = { signal: this.input.signal };
    const touch = () => { this.lastInput = this.sim.elapsed; };
    // Make the painted board an explicit touch target. Otherwise Chromium
    // can redirect a near-edge tap to the adjacent rescue button. Only
    // pointerup below performs placement, never the subsequent click.
    this.host.querySelector('canvas')?.addEventListener('click', touch, options);
    root.addEventListener('pointerdown', touch, options);
    root.addEventListener('pointerup', touch, options);
    root.addEventListener('keydown', touch, options);
    this.host.addEventListener(
      'pointerup',
      (e) => {
        if (this.settled || (e.target as Element).closest('.order-cancel')) return;
        if (!this.drag && e.isPrimary) this.place(e.clientX, e.clientY);
      },
      options,
    );
    root.addEventListener(
      'pointerdown',
      (e) => {
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action=card]');
        if (!btn || btn.disabled || !e.isPrimary) return;
        this.select(+btn.dataset.value!);
        if (this.chosen < 0) return;
        this.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      },
      options,
    );
    window.addEventListener(
      'pointermove',
      (e) => {
        const d = this.drag;
        if (!d && e.pointerType === 'mouse' && this.chosen >= 0) {
          this.preview(this.field.ground(e.clientX, e.clientY));
          return;
        }
        if (!d || d.id !== e.pointerId) return;
        if (this.chosen < 0 || (!d.ghost && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 8)) return;
        const point = this.field.ground(e.clientX, e.clientY);
        if (!d.ghost) {
          d.ghost = this.view.cards[this.chosen].cloneNode(true) as HTMLElement;
          d.ghost.classList.add('ghost');
          d.ghost.setAttribute('aria-hidden', 'true');
          d.ghost.removeAttribute('data-action');
          d.ghost.tabIndex = -1;
          this.view.hand.append(d.ghost);
          this.view.console.closest('.duel')?.classList.add('dragging-card');
        }
        if (d.ghost.hidden !== !!point) d.ghost.hidden = !!point;
        if (!point) d.ghost.style.transform = `translate(${e.clientX - 26}px,${e.clientY - 96}px)`;
        this.preview(point);
      },
      options,
    );
    window.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== this.drag?.id) return;
        if (this.drag.ghost) this.place(e.clientX, e.clientY);
        this.cancelDrag();
      },
      options,
    );
    window.addEventListener('pointercancel', () => this.cancelDrag(), options);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !e.repeat && this.orders.order.active) {
        e.preventDefault();
        this.cancelOrder();
      }
    }, options);
    document.addEventListener(
      'visibilitychange',
      () => {
        this.last = this.sample = this.frames = 0;
      },
      options,
    );
    this.hud();
    this.frame = requestAnimationFrame(this.run);
  }
  private music() {
    const s = this.sim;
    this.audio.playTrack(s.itemUsed ? 6 : s.boss ? 5 : 4);
  }
  private preview(raw?: Point) {
    // Re-project the original touch if a tower falls while the card is held.
    this.aim = raw;
    const svg = this.view.aim;
    if (!raw || this.chosen < 0) {
      if (this.aimMarkup) svg.replaceChildren();
      this.aimMarkup = '';
      return;
    }
    const p = this.sim.deploymentPoint(raw);
    const { valid, range, pulled, bypass } = this.sim.preview(this.chosen, p);
    // Closest warning wins if actor labels overlap. Reuse scratch space
    // while a pointer is moving, without sorting the live simulation roster.
    for (let i = 0; i < bypass.length; i++) {
      const entry = bypass[i], a = entry.actor;
      const distance = Math.hypot(a.x - p.x, a.z - p.z);
      let j = i;
      while (j && distance < this.distances[j - 1]) {
        this.distances[j] = this.distances[j - 1];
        bypass[j] = bypass[j - 1];
        j--;
      }
      this.distances[j] = distance;
      bypass[j] = entry;
    }
    let count = 0, exceptions = '';
    for (const {actor, reason} of bypass) {
      const dx = Math.max(1.9, Math.min(WIDTH - 1.9, screenX(actor.x) * WIDTH));
      const dz = Math.max(1.05, screenZ(actor.z) * DEPTH - (actor.isFlying ? 4.1 : 2.85));
      let i = 0;
      while (i < count && (Math.abs(this.labelX[i] - dx) >= 3.3 || Math.abs(this.labelZ[i] - dz) >= 1.45)) i++;
      if (i < count) continue;
      this.labelX[count] = dx;
      this.labelZ[count++] = dz;
      exceptions += `<text class="bypass" x="${dx}" y="${dz}">${reason}</text>`;
    }
    const x = screenX(p.x) * WIDTH,
      z = screenZ(p.z) * DEPTH;
    if (this.aimValid !== valid) {
      svg.style.color = valid ? '#73ffdf' : '#ff7755';
      this.aimValid = valid;
    }
    let markup = `<circle cx="${x}" cy="${z}" r="${range}" stroke-dasharray=".28 .2" />
      <rect x="${x - 0.5}" y="${z - 0.5}" width="1" height="1" rx=".12"/>${exceptions}`;
    for (const actor of pulled) {
      const dx = screenX(actor.x) * WIDTH;
      const dz = screenZ(actor.z) * DEPTH - (actor.isFlying ? 3.9 : 2.55);
      markup += `<path d="M${x} ${z}L${dx} ${dz}"/><text x="${dx}" y="${dz}">!</text>`;
    }
    if (markup !== this.aimMarkup) svg.innerHTML = this.aimMarkup = markup;
  }
  private cancelDrag() {
    if (this.drag?.ghost) this.view.console.closest('.duel')?.classList.remove('dragging-card');
    this.drag?.ghost?.remove();
    this.drag = undefined;
    this.preview();
  }
  private select(slot: number) {
    if (this.orders.order.active && slot !== this.orders.order.slot) this.orders.clear('replace');
    metrics.select(this.sim.queue[slot]);
    this.audio.play('card');
    this.chosen = slot;
    this.coach.select(slot);
    this.lastInput = this.sim.elapsed;
    this.hud(this.sim.energy < UNITS[this.sim.queue[slot]].elixirCost);
  }
  private place(x: number, y: number) {
    const raw = this.field.ground(...(this.coach.tapLabel(x,y)??[x,y] as const));
    if (!raw) return;
    const projected = this.sim.deploymentPoint(raw);
    const legal = this.sim.canDeploy(0, projected.x, projected.z);
    const snap = !legal && this.chosen >= 0 ? earlyDropFallback(this.sim, raw, this.chosen) : undefined;
    const p = snap ?? projected;
    const valid = legal || !!snap;
    this.coach.ground(valid, this.chosen, raw);
    if (this.chosen >= 0) {
      if (snap) {
        metrics.attempt('bad_zone', this.sim.queue[this.chosen], this.sim.elapsed, 'snap');
        this.coach.pulseBridge(snap);
      }
      if (valid && this.sim.secondsToAfford(UNITS[this.sim.queue[this.chosen]].elixirCost)>0) {
        if (!this.orders.reserve(this.chosen, p.x, p.z)) this.toast(`差 ${MAX_RESERVE} 费以内可预约出兵`);
        else this.snappedOrder = !!snap;
        this.preview();
        this.hud();
        return;
      }
      if (!this.deploy(this.chosen, p.x, p.z)) {
        this.audio.play('deny');
        this.hud();
      } else if (snap) this.toast('已就近部署到我方桥头');
    } else this.toast('请先选择出战卡牌');
  }
  private cancelOrder() {
    if (!this.orders.order.active) return;
    const slot = this.chosen;
    this.orders.clear('cancel');
    this.cancelDrag();
    this.chosen = -1;
    this.coach.deselect();
    this.hud();
    this.view.cards[slot]?.focus({ preventScroll: true });
  }
  private checkOrder() {
    const o = this.orders.order;
    const state = o.check(this.sim);
    if (state === 'ready' && !this.drag) {
      if (this.deploy(o.slot, o.x, o.z, true)) {
        if (this.snappedOrder) this.toast('已就近部署到我方桥头');
        return;
      }
    } else if (state !== 'expired') return;
    this.orders.clear('expired');
    this.chosen = -1;
    this.coach.deselect();
    this.preview();
    this.hud();
  }
  deploy(slot: number, x: number, z: number, automatic = false) {
    if (this.settled || this.sim.result) return false;
    const incoming = this.sim.units.find(a => a.side===1 && a.hp>0 && a.stealth<=0 &&
      Math.hypot(a.x-x,a.z-z)<2.8 && this.sim.towerOrder(a));
    const played = UNITS[this.sim.queue[slot]];
    if (!this.sim.deploy(slot, x, z)) return false;
    this.orders.clear(automatic ? 'deployed' : 'replace');
    if (played?.rarity >= 5) this.lastAllyMythicAt = this.sim.elapsed;
    const reason = incoming && this.sim.towerOrder(incoming);
    if (reason && !this.explained.has(reason)) {
      this.explained.add(reason);
      this.toast(reason==='只攻塔' ? incoming!.unit!.name+'只攻建筑，集火拦截' : '冲锋旗生效中，敌军暂时直奔防御塔');
    }
    const commander = this.coach.deployed(x,z);
    if (commander) {
      const banner = document.createElement('div');
      banner.setAttribute('role','status');
      banner.className = 'horn-call';
      banner.innerHTML = '<b>✦ 统帅号角</b> · 圣水已充盈，立即召唤统帅出战！';
      this.view.console.append(banner);
      this.horn = { id: commander, until: this.sim.elapsed + 4.5, banner };
    }
    this.lessonSlot = this.lessonSlot === 0 && slot === 0 ? 1 : -1;
    this.deployedHand = true;
    this.lastInput = this.sim.elapsed;
    if (!this.rescued && !this.coach.active && !this.sim.store.data.arrowTaught && !this.sim.usedSkyArrowThisMatch)
      this.arrowTipAt = Math.min(this.arrowTipAt, this.sim.elapsed + 2.5);
    this.chosen = -1;
    this.preview();
    this.refresh();
    return true;
  }
  switchMap(id: ArenaId) {
    this.sim.arena = findArena(id);
    this.view.title.textContent = this.sim.arena.name;
    this.view.backdrop.src = skyline(ARENAS.indexOf(this.sim.arena));
    if (this.field instanceof Battlefield3D) this.field.sync();
    return this.graphics();
  }
  graphics() {
    return this.field instanceof Battlefield3D ? this.field.snapshot() : null;
  }
  action(a: string, i: number) {
    if (this.settled) return;
    if (a === 'queue-cancel') return this.cancelOrder();
    if (a === 'teach-deploy' && !this.coach.active && !this.settled) {
      this.clearArrowTip();
      this.clearReminder();
      this.coach.begin(0);
      if(this.chosen>=0)this.coach.select(this.chosen);
      this.hud();
    }
    if (a === 'exit') this.settle(false, '认输');
    if (a === 'banner') {
      if (!this.sim.useBanner(0, i)) this.toast('先把地面部队部署到' + (i < 0 ? '左' : '右') + '桥前');
      this.hud();
    }
    if (a === 'arrow') {
      if (!this.sim.fireSkyArrow()) this.toast('本场已使用或箭袋已空');
      else this.coach.usedArrow();
      this.hud();
    }
    if (a === 'card' && i >= 0 && i < 4) this.select(i);
  }
  private refresh() {
    this.view.deal();
    this.coach.handChanged();
    this.hud();
  }
  private clearArrowTip() {
    if (this.counterTimer !== undefined) window.clearTimeout(this.counterTimer);
    this.counterTimer = undefined;
    this.arrowTip?.remove();
    this.arrowTip = undefined;
    this.arrowTipAt = Infinity;
    this.view.arrow.classList.remove('learn-arrow', 'crisis-pulse');
  }
  private mythicInFocus() {
    return this.sim.elapsed < this.lastAllyMythicAt + 3.6 || this.cues.allyCasting;
  }
  private towerInDanger() {
    for (const tower of this.sim.towers)
      if (tower.side === 0 && tower.hp > 0 && tower.hp < tower.maxHp * 0.68) return true;
    return false;
  }
  private deepPush() {
    let count = 0;
    for (const u of this.sim.units)
      if (u.side === 1 && u.hp > 0 && u.z > BANK + .8 && ++count >= 2) return true;
    return false;
  }
  private enemyAcrossBridge() {
    for (const unit of this.sim.units)
      if (unit.side === 1 && unit.hp > 0 && unit.z > BANK && unit.stealth <= 0) return true;
    return false;
  }
  // Check at HUD cadence, including while the player is holding a card.
  // The normal lesson dismisses on selection; a rescue must survive it.
  private rescue(arrow: HTMLButtonElement, short: boolean) {
    const s = this.sim;
    if (arrow.disabled) {
      if (this.arrowTip) this.clearArrowTip();
      this.clearReminder();
      return false;
    }
    if (this.settled || s.opts.pvp || (s.mode !== 'campaign' && s.mode !== 'boss_raid' && s.mode !== 'bounty')) return false;
    const teaching = s.mode === 'campaign' && s.stage <= 2;
    const active = !!this.arrowTip?.classList.contains('arrow-rescue');
    if (this.crisisRescued) return active;
    const crisis = s.elapsed >= 14 && (s.overtime || s.crowns[1] > 0 ||
      this.towerInDanger() || (teaching && s.energy < 3.5 && this.deepPush()));
    if (!teaching && !crisis) return active;
    const repeated = short && s.elapsed - this.lastShort <= 15;
    if (short) this.lastShort = s.elapsed;
    // A true crisis takes priority over the ordinary hint and the mythic cut-in.
    if (!crisis) {
      if (active) return true;
      if (this.rescued || (!repeated && !(s.energy < 4 && this.enemyAcrossBridge()))) return false;
      if (!repeated && this.mythicInFocus()) return false;
    }
    this.clearArrowTip();
    this.clearReminder();
    if (crisis) this.crisisRescued = true;
    else this.rescued = true;
    this.reminderShown = true;
    const tip = document.createElement('button');
    tip.type = 'button';
    tip.dataset.action = 'arrow';
    tip.className = 'arrow-lesson arrow-rescue';
    if (crisis) { tip.classList.add('arrow-crisis'); arrow.classList.add('crisis-pulse'); }
    tip.textContent = crisis ? '🏹 塔防告急！点此释放【穿云箭】0 费四金救场 ›' : '🏹 圣水不足？点此 0 费召唤四金援军 ›';
    if (teaching) this.view.console.append(tip);
    else this.view.guide.after(tip);
    this.arrowTip = tip;
    arrow.classList.add('learn-arrow');
    this.counterTimer = window.setTimeout(() => this.clearArrowTip(), crisis ? 10000 : 8000);
    metrics.arrowReminder(crisis ? 'crisis' : repeated ? 'short' : 'bridge', s.elapsed);
    return true;
  }
  private arrowLesson(arrow: HTMLButtonElement) {
    const s = this.sim;
    // Enemy casts persist in the simulation. Consume the edge once per controller,
    // independently of the first-battle lesson and without stopping the clock.
    if (s.usedArrow[1]) {
      if (arrow.disabled && this.arrowTip) this.clearArrowTip();
      if (this.counterShown) return;
      this.counterShown = true;
      if (arrow.disabled) return;
      this.clearArrowTip();
      const tip = document.createElement('div');
      tip.className = 'arrow-lesson counter-call';
      tip.setAttribute('role', 'status');
      tip.textContent = '四金援军待命 · 点击反击';
      this.view.console.append(tip);
      this.arrowTip = tip;
      arrow.classList.add('learn-arrow');
      // The simulation caps its frame delta under load. Keep the UI deadline independent.
      this.counterTimer = window.setTimeout(() => this.clearArrowTip(), 3500);
      return;
    }
    if (this.arrowTip && (s.usedSkyArrowThisMatch || this.chosen >= 0 || s.elapsed >= this.arrowTipAt + 7))
      this.clearArrowTip();
    if (s.elapsed < this.arrowTipAt || this.arrowTip || this.chosen >= 0 || this.drag ||
        s.store.data.arrowTaught || s.usedSkyArrowThisMatch || !s.store.data.skyArrowCount) return;
    if (s.mode === 'campaign' && s.stage <= 2 && this.mythicInFocus()) return;
    this.arrowTipAt = s.elapsed;
    s.store.rememberArrowLesson();
    arrow.classList.add('learn-arrow');
    const tip = document.createElement('div');
    tip.className = 'arrow-lesson';
    tip.setAttribute('role','status');
    tip.innerHTML = '<b>点穿云箭 · 四金分两路支援</b><span>不耗圣水，每局一次' +
      (s.store.unlockAll ? '，完赛送 1 支' : '') + '</span>';
    this.view.console.append(tip);
    this.arrowTip = tip;
  }
  private clearReminder() {
    if (this.reminderTimer === undefined) return;
    window.clearTimeout(this.reminderTimer);
    this.reminderTimer = undefined;
    this.view.arrow.classList.remove('arrow-ready');
    this.view.guide.classList.remove('arrow-nudge');
  }
  private remindArrow(arrow: HTMLButtonElement, short: boolean) {
    const s = this.sim;
    if (arrow.disabled) {
      this.clearReminder();
      return;
    }
    if (this.reminderShown || !this.deployedHand || s.mode !== 'campaign' || s.stage > 3 ||
        s.elapsed < 12 || this.arrowTip || this.settled) return;
    const idle = !this.drag && s.energy < 3.5 && s.elapsed - this.lastInput >= 4.5;
    if (!short && (!idle || this.mythicInFocus())) return;
    this.reminderShown = true;
    arrow.classList.add('arrow-ready');
    this.view.guide.classList.add('arrow-nudge');
    this.reminderTimer = window.setTimeout(() => {
      this.clearReminder();
      if (!this.settled) this.hud();
    }, 4200);
    metrics.arrowReminder(short ? 'short' : 'idle', s.elapsed);
  }
  private hud(short = false) {
    const s = this.sim;
    this.field.selected = this.chosen >= 0;
    this.view.counters();
    const arrow = this.view.arrow;
    const rescue = this.rescue(arrow, short);
    if (this.horn) {
      const slot = s.queue.indexOf(this.horn.id);
      if (s.elapsed >= this.horn.until || slot < 0 || slot >= 4) {
        this.horn.banner.remove();
        this.horn = undefined;
      } else {
        const hide = rescue || this.chosen >= 0 || this.coach.active || s.elapsed >= this.horn.until - 2;
        if (this.horn.banner.hidden !== hide) this.horn.banner.hidden = hide;
      }
    }
    if (s.skyArrowWait <= 0 && !this.coach.active && !rescue && (!this.horn || this.horn.banner.hidden)) {
      if (this.reminderTimer === undefined) this.arrowLesson(arrow);
      this.remindArrow(arrow, short);
    }
    let guide = s.hasBanners ? this.view.rally() : '点选或拖动卡牌';
    const pair = this.lessonSlot >= 0 && s.elapsed < 24 && !this.coach.active;
    if (pair) guide = this.lessonSlot === 0 ? '首张放塔后' : '第二张跟同路';
    guide = this.cues.update(guide);
    const pending = this.orders.order.active;
    this.orders.refresh();
    this.coach.update(this.chosen, !!this.drag?.ghost, rescue, pending);
    const coaching = this.coach.active;
    const suggested = this.coach.suggested;
    if (coaching) guide = this.chosen < 0 ? (this.coach.second?'② 后排掩护':'① 前排开路') : '点金圈出兵';
    if (this.chosen >= 0) {
      const card = UNITS[s.queue[this.chosen]];
      if (canReserve(card.elixirCost - s.energy)) guide = card.name + ' · 点草地预约';
      else if (!coaching) guide = card.name + ' · 落点';
    }
    if (this.reminderTimer !== undefined) guide = '无需圣水 · 四位金将即刻驰援';
    if (pending) guide = '已预约 · 可改落点';
    this.view.hint(guide, coaching && !pending && this.reminderTimer === undefined);
    this.view.highlight(this.chosen, coaching ? suggested : pair ? this.lessonSlot : -1, this.horn?.id);
  }
  private run = (now: number) => {
    if (document.hidden) {
      this.frame = requestAnimationFrame(this.run);
      return;
    }
    if (!this.sample) this.sample = now;
    const dt = this.last ? Math.min(0.15, (now - this.last) * 0.001) : 0;
    this.last = now;
    this.frames++;
    if (now - this.sample >= 750) {
      this.fps = Math.round((this.frames * 1000) / (now - this.sample));
      this.sample = now;
      this.frames = 0;
    }
    this.accumulator += dt;
    while (this.accumulator >= 1 / 60) {
      if(this.challenge)this.challenge.step();
      else this.sim.tick(1 / 60);
      this.accumulator -= 1 / 60;
      if (this.sim.result) break;
      if (this.orders.order.active) this.checkOrder();
    }
    if (this.sim.result) {
      this.settle(this.sim.result.victory);
      return;
    }
    const s = this.sim;
    this.audio.battleMusic(s.crowns[0] > 0 || s.crowns[1] > 0, s.overtime || s.elapsed >= s.doubleAt);
    this.field.render(now * 0.001, dt);
    if (!this.artScheduled) {
      this.artScheduled = true;
      this.cues.afterFirstFrame();
    }
    if (now > this.hudAt && this.sim.phase === 'combat') {
      this.hudAt = now + 140;
      if (this.aim) this.preview(this.aim);
      this.hud();
    }
    this.frame = requestAnimationFrame(this.run);
  };
  settle(win: boolean, reason = '对战结束') {
    if (this.settled) return;
    this.settled = true;
    cancelAnimationFrame(this.frame);
    this.cancelDrag();
    this.input.abort();
    this.cues.destroy();
    this.orders.destroy();
    this.coach.destroy();
    this.horn?.banner.remove();
    this.clearReminder();
    if (this.arrowTip) this.clearArrowTip();
    const report = this.sim.settle(win, reason);
    this.field.render(performance.now() * 0.001, 0);
    this.audio.settle(win);
    this.finish(report);
  }
  destroy() {
    this.audio.resetBattleMusic();
    this.settled = true;
    this.clearReminder();
    if (this.arrowTip) this.clearArrowTip();
    cancelAnimationFrame(this.frame);
    this.input.abort();
    this.cues.destroy();
    this.orders.destroy();
    this.coach.destroy();
    this.cancelDrag();
    this.field?.dispose();
  }
}

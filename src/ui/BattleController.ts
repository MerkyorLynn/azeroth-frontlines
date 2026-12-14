import { DeploymentCoach } from './DeploymentCoach';
import { metrics } from '../platform/analytics';
import { BattleCues } from './BattleCues';
import { WIDTH, DEPTH, BRIDGE_X, screenX, screenZ, type Point } from '../engine/geometry';
import { Battlefield } from '../engine/Battlefield';
import { skyline } from './Expedition';
import { ARENAS, findArena, type ArenaId } from '../data/arenas';
import { Battlefield3D } from '../engine/Battlefield3D';
import { BANNER, CombatSim, type BattleOptions } from '../engine/CombatSim';
import { UNITS } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';
import type { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';
import type { BattleSettlementReport } from '../types';
import { battleView, controls } from './BattleView';
import { formatTime } from './common';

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
  private coach: DeploymentCoach;
  private chain = false;
  private cues: BattleCues;
  private artScheduled = false;
  private suggested = -1;
  private openingLane = 0;
  private markers: HTMLElement[] = [];
  private drag?: { x: number; y: number; id: number; ghost?: HTMLElement };
  private aim?: Point;
  private settled = false;
  private explained = new Set<string>();
  private counterShown = false;
  private counterTimer?: number;
  private arrowTipAt = Infinity;
  private arrowTip?: HTMLElement;
  private deployedHand = false;
  private lastInput = 0;
  private reminderShown = false;
  private reminderTimer?: number;
  private hudAt = 0;
  fps = 0;
  constructor(
    private root: HTMLElement,
    store: PlayerStore,
    opts: BattleOptions,
    private audio: SymphonicAudioEngine,
    private finish: (r: BattleSettlementReport) => void,
    private toast: (msg: string) => void,
    guided = false,
  ) {
    this.sim = new CombatSim(store, opts);
    root.innerHTML = battleView(this.sim);
    this.host = this.el('#field');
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
    if (this.sim.mode === 'campaign' && this.sim.stage === 1) {
      const hand = this.sim.queue.slice(0,4).map(id => UNITS[id]);
      const cheap = hand.findIndex(u => u.rarity === 1 && u.elixirCost >= 2 && u.elixirCost <= 3);
      this.suggested = cheap >= 0 ? cheap : Math.max(0,hand.findIndex(u => u.elixirCost <= this.sim.energy));
      this.chain = guided && this.suggested === 0;
      this.markers = [-BRIDGE_X, BRIDGE_X].map((x) => {
        const mark = document.createElement('i');
        mark.className = 'opening-mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.hidden = true;
        mark.style.left = screenX(x) * 100 + '%';
        this.host.append(mark);
        return mark;
      });
    }
    this.coach = new DeploymentCoach(this.sim, this.host, root, this.suggested);
    if (this.sim.hasBanners)
      this.host.insertAdjacentHTML(
        'beforeend',
        '<div class="lane-call ally" hidden></div><div class="lane-call enemy" hidden></div>',
      );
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
    this.music();
    const options = { signal: this.input.signal };
    const touch = () => { this.lastInput = this.sim.elapsed; };
    root.addEventListener('pointerdown', touch, options);
    root.addEventListener('pointerup', touch, options);
    root.addEventListener('keydown', touch, options);
    this.host.addEventListener(
      'pointerup',
      (e) => {
        if (!this.drag) this.place(e.clientX, e.clientY);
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
        if (!d.ghost && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) {
          d.ghost = this.el('.hand .selected').cloneNode(true) as HTMLElement;
          d.ghost.classList.add('ghost');
          d.ghost.setAttribute('aria-hidden', 'true');
          d.ghost.removeAttribute('data-action');
          d.ghost.tabIndex = -1;
          this.el('.hand').append(d.ghost);
        }
        if (d.ghost) {
          const point = this.field.ground(e.clientX, e.clientY);
          d.ghost.hidden = !!point;
          d.ghost.style.transform = `translate(${e.clientX - 26}px,${e.clientY - 96}px)`;
          this.preview(point);
        }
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
  private el(selector: string) {
    return this.root.querySelector<HTMLElement>(selector)!;
  }
  private preview(raw?: Point) {
    // Re-project the original touch if a tower falls while the card is held.
    this.aim = raw;
    const svg = this.el('.aim');
    if (!raw || this.chosen < 0) {
      if (svg.childElementCount) svg.replaceChildren();
      return;
    }
    const p = this.sim.deploymentPoint(raw);
    const { valid, range, pulled, bypass } = this.sim.preview(this.chosen, p);
    const labels: Point[] = [];
    const exceptions = bypass.sort((a,b) => Math.hypot(a.actor.x-p.x,a.actor.z-p.z) -
      Math.hypot(b.actor.x-p.x,b.actor.z-p.z)).map(({actor,reason}) => {
      const dx = Math.max(1.9, Math.min(WIDTH-1.9,screenX(actor.x)*WIDTH));
      const dz = Math.max(1.05,screenZ(actor.z)*DEPTH-(actor.isFlying?4.1:2.85));
      if (labels.some(l=>Math.abs(l.x-dx)<3.3 && Math.abs(l.z-dz)<1.45)) return '';
      labels.push({x:dx,z:dz});
      return `<text class="bypass" x="${dx}" y="${dz}">${reason}</text>`;
    }).join('');
    const x = screenX(p.x) * WIDTH,
      z = screenZ(p.z) * DEPTH;
    svg.style.color = valid ? '#73ffdf' : '#ff7755';
    svg.innerHTML = `<circle cx="${x}" cy="${z}" r="${range}" stroke-dasharray=".28 .2" />
      <rect x="${x - 0.5}" y="${z - 0.5}" width="1" height="1" rx=".12"/>
      ${exceptions}${pulled
        .map((a) => {
          const dx = screenX(a.x) * WIDTH,
            dz = screenZ(a.z) * DEPTH - (a.isFlying ? 3.9 : 2.55);
          return `<path d="M${x} ${z}L${dx} ${dz}"/><text x="${dx}" y="${dz}">!</text>`;
        })
        .join('')}`;
  }
  private cancelDrag() {
    this.drag?.ghost?.remove();
    this.drag = undefined;
    this.preview();
  }
  private select(slot: number) {
    metrics.select(this.sim.queue[slot]);
    this.root.querySelectorAll('.hand .fee-clock').forEach(e => e.remove());
    this.root.querySelectorAll('.hand .charged').forEach(e => e.classList.remove('charged'));
    this.audio.play('card');
    this.chosen = slot;
    this.coach.select(slot);
    this.lastInput = this.sim.elapsed;
    this.hud(this.sim.energy < UNITS[this.sim.queue[slot]].elixirCost);
  }
  private place(x: number, y: number) {
    const raw = this.field.ground(x, y);
    if (!raw) return;
    const p = this.sim.deploymentPoint(raw);
    const valid = this.sim.canDeploy(0, p.x, p.z);
    this.coach.ground(valid, this.chosen, raw);
    if (this.chosen >= 0) {
      if (valid && this.sim.secondsToAfford(UNITS[this.sim.queue[this.chosen]].elixirCost)>0) {
        this.hud();
        return;
      }
      if (!this.deploy(this.chosen, p.x, p.z)) {
        this.audio.play('deny');
        this.hud();
      }
    } else this.toast('请先选择出战卡牌');
  }
  deploy(slot: number, x: number, z: number) {
    if (this.settled) return false;
    const incoming = this.sim.units.find(a => a.side===1 && a.hp>0 && a.stealth<=0 &&
      Math.hypot(a.x-x,a.z-z)<2.8 && this.sim.towerOrder(a));
    if (!this.sim.deploy(slot, x, z)) return false;
    const reason = incoming && this.sim.towerOrder(incoming);
    if (reason && !this.explained.has(reason)) {
      this.explained.add(reason);
      this.toast(reason==='只攻塔' ? incoming!.unit!.name+'只攻建筑，集火拦截' : '冲锋旗生效中，敌军暂时直奔防御塔');
    }
    this.coach.deployed();
    this.deployedHand = true;
    this.lastInput = this.sim.elapsed;
    if (this.sim.mode === 'campaign' && !this.sim.store.data.arrowTaught && !this.sim.usedSkyArrowThisMatch)
      this.arrowTipAt = Math.min(this.arrowTipAt, this.sim.elapsed + 2.8);
    if (this.suggested >= 0) {
      this.suggested = this.chain && slot === this.suggested
        ? slot===0 ? 1 : slot===1 ? this.sim.queue.slice(0,4).indexOf(this.sim.store.commander.id) : -1
        : -1;
      this.openingLane = x < 0 ? -1 : 1;
      if (this.suggested < 0) {
        this.markers.forEach((mark) => mark.remove());
        this.markers = [];
      }
    }
    this.chosen = -1;
    this.preview();
    this.refresh();
    return true;
  }
  switchMap(id: ArenaId) {
    this.sim.arena = findArena(id);
    this.el('#arena-title').textContent = this.sim.arena.name;
    (this.el('.backdrop') as HTMLImageElement).src = skyline(ARENAS.indexOf(this.sim.arena));
    if (this.field instanceof Battlefield3D) this.field.sync();
    return this.graphics();
  }
  graphics() {
    return this.field instanceof Battlefield3D ? this.field.snapshot() : null;
  }
  action(a: string, i: number) {
    if (this.settled) return;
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
    this.el('#controls').innerHTML = controls(this.sim);
    this.hud();
  }
  private clearArrowTip() {
    if (this.counterTimer !== undefined) window.clearTimeout(this.counterTimer);
    this.counterTimer = undefined;
    this.arrowTip?.remove();
    this.arrowTip = undefined;
    this.arrowTipAt = Infinity;
    this.el('#arrow').classList.remove('learn-arrow');
  }
  private arrowLesson(arrow: HTMLButtonElement) {
    const s = this.sim;
    // Enemy casts persist in the simulation. Consume the edge once per controller,
    // independently of the first-battle lesson and without stopping the clock.
    if (s.boss && s.usedArrow[1]) {
      if (arrow.disabled && this.arrowTip) this.clearArrowTip();
      if (this.counterShown) return;
      this.counterShown = true;
      if (arrow.disabled) return;
      this.clearArrowTip();
      const tip = document.createElement('div');
      tip.className = 'arrow-lesson counter-call';
      tip.setAttribute('role', 'status');
      tip.textContent = '四金援军待命 · 点击反击';
      this.el('.console').append(tip);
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
    this.arrowTipAt = s.elapsed;
    s.store.rememberArrowLesson();
    arrow.classList.add('learn-arrow');
    const tip = document.createElement('div');
    tip.className = 'arrow-lesson';
    tip.setAttribute('role','status');
    tip.innerHTML = '<b>点穿云箭 · 四金分两路支援</b><span>不耗圣水，每局一次' +
      (s.store.unlockAll ? '，完赛送 1 支' : '') + '</span>';
    this.el('.console').append(tip);
    this.arrowTip = tip;
  }
  private clearReminder() {
    if (this.reminderTimer === undefined) return;
    window.clearTimeout(this.reminderTimer);
    this.reminderTimer = undefined;
    this.el('#arrow').classList.remove('arrow-ready');
    this.el('#guide').classList.remove('arrow-nudge');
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
    if (!short && !idle) return;
    this.reminderShown = true;
    arrow.classList.add('arrow-ready');
    this.el('#guide').classList.add('arrow-nudge');
    this.reminderTimer = window.setTimeout(() => {
      this.clearReminder();
      if (!this.settled) this.hud();
    }, 4200);
    metrics.arrowReminder(short ? 'short' : 'idle', s.elapsed);
  }
  private hud(short = false) {
    const s = this.sim;
    this.field.selected = this.chosen >= 0;
    this.el('#timer').textContent = (s.overtime ? '加时 ' : '') + formatTime(Math.ceil(s.remaining));
    this.el('#crowns').textContent = s.crowns.join(' – ');
    this.el('#energy').textContent = s.rapid
      ? (Math.floor(s.energy * 10) / 10).toFixed(1) + '/10' : Math.floor(s.energy) + ' / 10';
    this.el('.energy-meter i').style.width = s.energy * 10 + '%';
    const arrow = this.el('#arrow') as HTMLButtonElement;
    arrow.disabled = s.usedSkyArrowThisMatch || !s.store.data.skyArrowCount;
    arrow.textContent = s.usedSkyArrowThisMatch ? '本局已用' : '穿云箭 · 四金 ×' + s.store.data.skyArrowCount;
    if (this.reminderTimer === undefined) this.arrowLesson(arrow);
    this.remindArrow(arrow, short);
    let guide = '点选或拖动卡牌';
    if (s.hasBanners) {
      const own = s.banners[0];
      const wait = Math.ceil(own.ready - s.elapsed);
      let available = 0;
      this.root.querySelectorAll<HTMLButtonElement>('.signal').forEach((btn) => {
        const n = s.units.filter((a) => s.rallyable(a, 0, Number(btn.dataset.value))).length;
        available += n;
        btn.disabled = wait > 0;
        btn.classList.toggle('ready', n > 0 && wait <= 0);
        btn.querySelector('b')!.textContent = wait > 0 ? '' : n ? String(n) : '';
      });
      guide = wait > 0 ? '冲锋旗 · ' + wait + 's' : available ? '点击亮旗冲锋' : '桥头部署地面兵';
      for (const side of [0, 1] as const) {
        const signal = s.banners[side],
          marker = this.el(side ? '.lane-call.enemy' : '.lane-call.ally');
        marker.hidden = signal.until <= s.elapsed;
        if (!marker.hidden) {
          marker.style.left = (signal.lane < 0 ? 10 : 90) + '%';
          marker.textContent = (side ? '敌' : '我') + '方 ' + Math.ceil(signal.until - s.elapsed) + 's';
        }
      }
      if (own.until > s.elapsed) guide = own.scored ? '已渡河' : '过桥支援 ' + BANNER.support;
    }
    guide = this.cues.update(guide);
    const highlight = this.coach.update(this.chosen, !!this.drag?.ghost);
    const coaching = this.suggested >= 0 && (this.chosen < 0 || this.chosen === this.suggested);
    if (coaching) {
      const next = UNITS[s.queue[this.suggested]];
      if (!this.chain) guide = this.chosen >= 0 ? '点光圈部署' : '建议先出 · ' + next.name;
      else if (this.chosen >= 0) guide = this.openingLane ? '点光圈，跟上前排' : '点任一光圈，部署前排';
      else if (s.energy < next.elixirCost) guide = '攒到 ' + next.elixirCost + ' 费出统帅，也可先防守';
      else guide = (this.suggested===0?'先选前排':this.suggested===1?'再选援护':'派出统帅') + ' · ' + next.name;
    } else if (this.chosen >= 0) guide = UNITS[s.queue[this.chosen]].name + ' · 落点';
    const label = this.el('#guide');
    if (this.reminderTimer !== undefined) guide = '无需圣水 · 四位金将即刻驰援';
    label.classList.toggle('coaching', coaching && this.reminderTimer === undefined);
    if (label.textContent !== guide) label.textContent = guide;
    this.markers.forEach((mark, i) => {
      const show = highlight || coaching && this.chosen >= 0 && (!this.openingLane || this.openingLane === (i ? 1 : -1));
      if (mark.hidden === show) {
        mark.hidden = !show;
        if (show) mark.style.top = screenZ([3.12, 4.6, 4, 4][this.suggested]) * 100 + '%';
      }
    });
    this.el('.duel').classList.toggle('double', s.elapsed >= 60);
    this.el('.duel').classList.toggle('overtime', s.overtime);
    this.el('.duel').classList.toggle('full', s.energy >= 10);
    this.root.querySelectorAll<HTMLButtonElement>('.hand button:not(.ghost)').forEach((btn, i) => {
      btn.setAttribute('aria-pressed',String(i === this.chosen));
      btn.classList.toggle('short', s.energy < UNITS[s.queue[i]].elixirCost);
      btn.classList.toggle('selected', i === this.chosen);
      btn.classList.toggle(
        'suggested',
        coaching && this.chosen < 0 && i === this.suggested && s.energy >= UNITS[s.queue[i]].elixirCost,
      );
    });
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
      this.sim.tick(1 / 60);
      this.accumulator -= 1 / 60;
    }
    if (this.sim.result) {
      this.settle(this.sim.result.victory);
      return;
    }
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
    this.coach.destroy();
    this.clearReminder();
    if (this.arrowTip) this.clearArrowTip();
    const report = this.sim.settle(win, reason);
    this.field.render(performance.now() * 0.001, 0);
    this.audio.settle(win);
    this.finish(report);
  }
  destroy() {
    this.clearReminder();
    if (this.arrowTip) this.clearArrowTip();
    cancelAnimationFrame(this.frame);
    this.input.abort();
    this.cues.destroy();
    this.coach.destroy();
    this.cancelDrag();
    this.field?.dispose();
  }
}

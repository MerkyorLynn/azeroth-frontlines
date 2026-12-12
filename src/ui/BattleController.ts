import { Battlefield } from '../engine/Battlefield';
import { findArena, type ArenaId } from '../data/arenas';
import { Battlefield3D } from '../engine/Battlefield3D';
import { CombatSim, type BattleOptions } from '../engine/CombatSim';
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
  private drag?: { x: number; y: number; id: number; ghost?: HTMLElement };
  private settled = false;
  private hudAt = 0;
  fps = 0;
  constructor(
    private root: HTMLElement,
    store: PlayerStore,
    opts: BattleOptions,
    private audio: SymphonicAudioEngine,
    private finish: (r: BattleSettlementReport) => void,
    private toast: (msg: string) => void,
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
    audio.playTrack(this.sim.mode === 'boss_raid' || this.sim.stage % 5 === 0 ? 5 : 4);
    const options = { signal: this.input.signal };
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
        if (!d || d.id !== e.pointerId) return;
        if (!d.ghost && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) {
          d.ghost = this.el('.hand .selected').cloneNode(true) as HTMLElement;
          d.ghost.classList.add('ghost');
          this.el('.hand').append(d.ghost);
        }
        if (d.ghost) {
          d.ghost.style.transform = `translate(${e.clientX - 34}px,${e.clientY - 43}px)`;
          this.field?.hover(e.clientX, e.clientY);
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
  private el(selector: string) {
    return this.root.querySelector<HTMLElement>(selector)!;
  }
  private cancelDrag() {
    this.drag?.ghost?.remove();
    this.drag = undefined;
    this.field?.hover();
  }
  private select(slot: number) {
    if (this.sim.energy < UNITS[this.sim.queue[slot]].elixirCost) {
      this.toast('圣水不足');
      this.chosen = -1;
    } else this.chosen = slot;
    this.hud();
  }
  private place(x: number, y: number) {
    const p = this.field.ground(x, y);
    if (!p) return;
    if (this.chosen >= 0) {
      if (this.deploy(this.chosen, p.x, p.z)) {
        this.audio.play('chuan.mp3');
      } else this.toast('请部署在我方草地或已破塔的河对岸');
    } else this.toast('请先选择出战卡牌');
  }
  deploy(slot: number, x: number, z: number) {
    if (this.settled || !this.sim.deploy(slot, x, z)) return false;
    this.chosen = -1;
    this.refresh();
    return true;
  }
  switchMap(id: ArenaId) {
    this.sim.arena = findArena(id);
    this.el('#arena-title').textContent = this.sim.arena.name;
    if (this.field instanceof Battlefield3D) this.field.sync();
    return this.graphics();
  }
  graphics() {
    return this.field instanceof Battlefield3D ? this.field.snapshot() : null;
  }
  action(a: string, i: number) {
    if (this.settled) return;
    if (a === 'exit') this.settle(false, '认输');
    if (a === 'arrow') {
      if (!this.sim.fireSkyArrow()) this.toast('本场已使用或箭袋已空');
      else this.audio.playTrack(6);
      this.hud();
    }
    if (a === 'card' && i >= 0 && i < 4) this.select(i);
  }
  private refresh() {
    this.el('#controls').innerHTML = controls(this.sim);
    this.hud();
  }
  private hud() {
    const s = this.sim;
    this.field.selected = this.chosen >= 0;
    this.el('#timer').textContent = (s.overtime ? '加时 ' : '') + formatTime(Math.ceil(s.remaining));
    this.el('#crowns').textContent = s.crowns.join(' – ');
    this.el('#energy').textContent = Math.floor(s.energy) + ' / 10';
    this.el('.energy-meter i').style.width = s.energy * 10 + '%';
    const arrow = this.el('#arrow') as HTMLButtonElement;
    arrow.disabled = s.usedSkyArrowThisMatch || !s.store.data.skyArrowCount;
    arrow.textContent = s.usedSkyArrowThisMatch ? '本局已用' : '一支穿云箭 ×' + s.store.data.skyArrowCount;
    this.el('#guide').textContent =
      this.chosen >= 0 ? UNITS[s.queue[this.chosen]].name + ' · 选择落点' : '点选或拖动卡牌';
    this.root.querySelectorAll<HTMLButtonElement>('.hand button:not(.ghost)').forEach((btn, i) => {
      btn.classList.toggle('short', s.energy < UNITS[s.queue[i]].elixirCost);
      btn.classList.toggle('selected', i === this.chosen);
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
    if (now > this.hudAt && this.sim.phase === 'combat') {
      this.hudAt = now + 140;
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
    const report = this.sim.settle(win, reason);
    this.field.render(performance.now() * 0.001, 0);
    this.audio.settle(win);
    this.finish(report);
  }
  destroy() {
    cancelAnimationFrame(this.frame);
    this.input.abort();
    this.cancelDrag();
    this.field?.dispose();
  }
}

import { PlayerStore, memoryStore } from '../state/PlayerStore';
import { CombatSim } from '../engine/CombatSim';
import { Battlefield3D } from '../engine/Battlefield3D';
import { Battlefield } from '../engine/Battlefield';
import { artId, battleImage } from '../engine/motion';

import type { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';
import { SKILLS } from '../data/skills';
import { UNITS } from '../data/units';
import type { ArenaId } from '../data/arenas';
import { button, portrait } from './common';

const cast: Record<number, [ArenaId, string, string]> = {
  244: ['ashenvale', '水元素', '水元素协同作战。三波暴风雪落在同一片区域，先冰封，再减速。'],
  136: ['quelthalas', '亡灵军团', '两名近卫与一名射手随行。箭矢穿过敌阵，令箭路与落点周围的敌人沉默 2.7 秒。'],
  144: ['icecrown', '冰霜死灵', '携冰霜死灵登场。顺劈恢复生命，冰霜领域随身移动，每半秒侵袭周围敌人。'],
  145: ['blackrock', '暗影突进', '突进后以眼棱贯穿地面与空中目标。变身持续 3.2 秒，吸取对部队所造成伤害的 22%。'],
};
export const heroes = [244, 136, 144, 145];
export function mythicStage(id: number) {
  if (!heroes.includes(id)) return '';
  return `<div class="showcase-body" data-hero="${id}">
  <header><small>神话演武 · ${cast[id][1]}</small><h2>${UNITS[id].name}</h2>
  <div class="show-nav">${heroes.map((other) => button('showcase', portrait(other), '', other, 'aria-label="' + UNITS[other].name + '" aria-pressed="' + (other === id) + '"')).join('')}</div></header>
  <div class="show-plate"><img src="./assets/ui/portraits/${id}.webp" alt=""><div><h3>${SKILLS[id].name}</h3><p>${cast[id][2]}</p></div></div>
  <div class="show-crop"><div class="show-field"></div><span class="show-beat" role="status">集结中</span></div>
  <footer><button type="button" data-local="pause">暂停</button><button type="button" data-local="speed">1× 速度</button><button type="button" data-local="replay">重播</button>${button('art-page', '立绘', '', id)}</footer>
  </div>`;
}
export function playStage(root: HTMLElement, id: number, audio: SymphonicAudioEngine) {
  const host = root.querySelector<HTMLElement>('.show-field')!;
  const stage = root.querySelector<HTMLElement>('.showcase-body')!;
  const note = root.querySelector<HTMLElement>('.show-beat')!;
  const store = new PlayerStore(undefined, memoryStore(), true);
  store.switchFaction(id === 244 ? 'alliance' : 'horde');
  const sim = new CombatSim(store, { mode: 'practice', ai: false, arenaId: cast[id][0], banners: false });
  const guard = id === 244 ? 103 : 204,
    support = id === 244 ? 104 : id === 145 ? 247 : 206;
  // Only these actors appear on stage. No external profile reads, settlement or rewards.
  sim.queues[0].splice(0, 8, id);
  sim.queues[1].splice(0, 8, guard, support);
  let field: Battlefield3D | Battlefield;
  try {
    field = new Battlefield3D(host, sim, audio, () => {});
  } catch {
    const canvas = document.createElement('canvas');
    host.replaceChildren(canvas);
    field = new Battlefield(canvas, sim, audio, () => {});
  }
  let raf = 0,
    last = 0,
    time = 0,
    speed = 1,
    paused = false,
    done = false,
    ready = false;
  for (const tower of sim.towers) tower.cd = 1000;
  const paint = sim.onFx;
  sim.onFx = (e) => {
    paint?.(e);
    if (e.signature === id) {
      stage.dataset.phase = 'cast';
      note.textContent = SKILLS[id].name;
    }
  };
  sim.onSound = (cue, x) => {
    if (cue === 'legion' || cue === 'surge') audio.play(cue, 0.32, x);
  };
  sim.onWeapon = (u, x, signature) => audio.weapon(u, x, signature);
  function begin() {
    time = 0;
    last = 0;
    sim.units.length = 0;
    // Let ongoing ground effects finish before a manual replay.
    if (sim.elapsed) {
      sim.tick(1.6);
      field.render(sim.elapsed, 1.6);
      sim.elapsed = 0;
    }
    stage.dataset.phase = 'entry';
    note.textContent = cast[id][1];
    const actor = sim.spawn(0, id, -2.62, 3.38)!;
    for (const pet of sim.units)
      if (pet.summonName) {
        if (pet.summonName === '水元素') {
          pet.x = -2;
          pet.z = 5.14;
        }
        if (pet.summonName === '亡灵军团') {
          if (pet.unit?.id === 104) {
            pet.x = -3.86;
            pet.z = 4.96;
          } else {
            pet.z = pet.x < -2.6 ? 1.82 : 5.03;
            pet.x = -1.5;
          }
        }
      }
    actor.cd = 1.13;
    if (id === 144 || id === 145) actor.hp *= 0.68;
    for (const [dx, z, troop] of [
      [0.85, 3.44, guard],
      [2.12, 1.94, guard],
      [3.45, 3.5, support],
      [2.15, 4.96, guard],
    ]) {
      const enemy = sim.spawn(1, troop, dx, z)!;
      enemy.speed = 0;
      enemy.cd = 30;
      enemy.hp = enemy.maxHp = 2400;
    }
    return sim.units.map(artId);
  }
  let repaint = true;
  const resize = new ResizeObserver(() => {
    repaint = true;
  });
  resize.observe(host);
  function frame(now: number) {
    if (done) return;
    const delta = !last || document.hidden || paused ? 0 : Math.min((now - last) / 1000, 0.06) * speed;
    last = now;
    if (delta > 0) {
      time += delta;
      sim.tick(delta);
      if (time > 5.9) begin();
    }
    if (!paused || repaint) {
      field.render(sim.elapsed, delta);
      repaint = false;
    }
    raf = requestAnimationFrame(frame);
  }
  const pause = stage.querySelector<HTMLButtonElement>('[data-local=pause]')!;
  const pace = stage.querySelector<HTMLButtonElement>('[data-local=speed]')!;
  pause.onclick = () => {
    paused = !paused;
    pause.textContent = paused ? '继续' : '暂停';
  };
  pace.onclick = () => {
    speed = speed === 1 ? 0.5 : 1;
    pace.textContent = speed + '× 速度';
  };
  stage.querySelector<HTMLButtonElement>('[data-local=replay]')!.onclick = () => {
    if (!ready) return;
    if (paused) pause.click();
    begin();
  };
  Promise.allSettled([...new Set(begin())].map(battleImage)).then(() => {
    if (done) return;
    field.render(sim.elapsed, 0);
    ready = true;
    raf = requestAnimationFrame(frame);
  });
  return () => {
    done = true;
    resize.disconnect();
    cancelAnimationFrame(raf);
    field.dispose();
  };
}

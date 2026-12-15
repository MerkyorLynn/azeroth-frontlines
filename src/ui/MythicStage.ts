import { PlayerStore, memoryStore } from '../state/PlayerStore';
import { CombatSim, type Actor } from '../engine/CombatSim';
import { Battlefield3D } from '../engine/Battlefield3D';
import { Battlefield } from '../engine/Battlefield';
import {art} from './Epoch';
import { artId, battleImage, paintingKey, velocityFor } from '../engine/motion';

import type { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';
import { SKILLS } from '../data/skills';
import type { FactionId } from '../types';
import type { fieldGuide as guideFor } from '../data/fieldGuide';
import { unitCard } from './Lineup';
import { UNITS, isPost } from '../data/units';
import type { ArenaId } from '../data/arenas';
import { button, portrait } from './common';

const cast: Record<number, [ArenaId, string, string]> = {
  244: ['ashenvale', '水元素', '水元素协同作战。三波暴风雪落在同一片区域，先冰封，再减速。'],
  136: ['quelthalas', '亡灵军团', '两名近卫与一名射手随行。箭矢穿过敌阵，令箭路与落点周围的敌人沉默 2.7 秒。'],
  144: ['icecrown', '冰霜死灵', '携冰霜死灵登场。顺劈恢复生命，冰霜领域随身移动，每半秒侵袭周围敌人。'],
  145: ['blackrock', '暗影突进', '突进后以眼棱贯穿地面与空中目标。变身持续 3.2 秒，吸取对部队所造成伤害的 22%。'],
  151: ['quelthalas', '凤凰涅槃', '火柱落在敌军密集处，召出烈焰凤凰。守住金卵 3 秒，凤凰可浴火重生一次。'],
  251: ['ashenvale', '生命缚誓', '女皇掠过战线，龙焰灼烧沿途敌人，为友军疗伤并覆上龙鳞盾。盾值上限为各自生命的 15%。'],
};
export const heroes = [244, 136, 144, 145, 151, 251];
export function mythicStage(id: number, enlist = false, origin=false) {
  if (!heroes.includes(id)) return '';
  return `<div class="showcase-body" data-hero="${id}">
  <header><small>神话演武 · ${cast[id][1]}</small><h2>${UNITS[id].name}</h2>
  <div class="show-nav">${heroes.map((other) => button('showcase', portrait(other), '', other, 'aria-label="' + UNITS[other].name + '" aria-pressed="' + (other === id) + '"')).join('')}</div></header>
  <div class="show-plate"><img src="${art(id,origin)}" alt=""><div><h3>${SKILLS[id].name}</h3><p>${cast[id][2]}</p></div></div>
  <div class="show-crop"><div class="show-field"></div><span class="show-beat" role="status">集结中</span></div>
  <footer><button type="button" data-local="pause">暂停</button><button type="button" data-local="speed">1× 速度</button><button type="button" data-local="replay">重播</button>${button('art-page', '立绘', '', id)}
  ${enlist ? button('preview-sortie','领卡出征 ›','enlist',id,'aria-label="以'+UNITS[id].name+'为统帅，领取补给，配置推荐卡组并立即开战"') : ''}</footer>
  </div>`;
}
export function cardStage(s: PlayerStore, id: number, fieldGuide: typeof guideFor, standalone = false) {
  const u = UNITS[id],
    guide = fieldGuide(id, s.army.cards[id].mask, s.faction, s.army.command);
  return `<div class="showcase-body practice-card ${u.buildingOnly ? 'tower-target' : ''} q${u.rarity}" data-hero="${id}" ${standalone ? 'data-example' : ''}>
 <header><span class="demo-bust" aria-hidden="true">${portrait(id)}</span><small>${u.rarity === 1 ? '战技四阶演示' : '战技演示'} · ${guide.role}</small><h2>${u.name}</h2></header>
 <div class="show-plate">${unitCard(s, id, 'display')}<div><h3>${guide.name}</h3><p>${guide.effect}</p></div></div>
 <div class="show-crop"><div class="show-field"></div><span class="show-beat" role="status">准备</span></div>
 <footer><button type="button" data-local="pause">暂停</button><button type="button" data-local="speed">1× 速度</button><button type="button" data-local="replay">重播</button>${button('close', standalone ? '退出演示' : '返回卡牌')}</footer></div>`;
}

export function playStage(
  root: HTMLElement,
  id: number,
  audio: SymphonicAudioEngine,
  training?: FactionId,
  mask = 0,
  command = 0,
  level = 1,
  origins: readonly number[] = [],
) {
  const host = root.querySelector<HTMLElement>('.show-field')!;
  const stage = root.querySelector<HTMLElement>('.showcase-body')!;
  const note = root.querySelector<HTMLElement>('.show-beat')!;
  const store = new PlayerStore(undefined, memoryStore(), true);
  const u = UNITS[id],
    side = training ?? (u.isNeutral ? 'horde' : u.faction);
  store.switchFaction(side);
  store.data.origins = [...origins];
  if (training) {
    const card = store.army.cards[id];
    card.mask = mask | (u.rarity === 1 ? 8 : 0);
    card.level = level;
    store.army.command = command;
  }
  const sim = new CombatSim(store, {
    mode: 'practice',
    ai: false,
    arenaId: cast[id]?.[0] ?? 'durotar_elwynn',
    banners: false,
  });
  const guard = side === 'alliance' ? 103 : 204,
    support = id === 252 ? 135 : side === 'alliance' ? 104 : id === 145 ? 247 : 206;
  const ally = side === 'alliance' ? 201 : 101;
  // In the stage only, the rear marksman demonstrates death-triggered powers.
  // Resolve the strike through the same defense and resurrection rules as live combat.
  const loop = id === 151 ? 10.8 : 6.6;
  let subject: Actor | undefined, marksman: Actor | undefined;
  let impactAt = Infinity;
  // Only these actors appear on stage. No external profile reads, settlement or rewards.
  sim.queues[0].splice(0, 8, id, ...(training || id === 251 ? [ally] : []));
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
    if (id === 252 && 'morph' in e.from && Number(e.from.morph) > 0) stage.dataset.reaction = 'morph';
    if (e.signature === id) {
      stage.dataset.phase = 'cast';
      note.textContent = SKILLS[id].name;
    }
  };
  sim.onMetric = (event, unit, side) => {
    if (!side && event === 'revive') stage.dataset.reaction = unit === 151 ? 'hatch' : 'recall';
  };
  sim.onSound = (cue, x) => {
    if (cue === 'legion' || cue === 'surge') audio.play(cue, 0.32, x);
  };
  let basics=0;
  sim.onWeapon = (u,x,signature) => {
    if(u?.id===id && !signature && basics<2){
      note.textContent='普攻 · '+(++basics)+' / 2';
      stage.dataset.phase='basic';
    }
    audio.weapon(u,x,signature);
  };
  // On the isolated demonstration stage, approach the mark before taking aim.
  // Restore the real range before the first strike, including after replay.
  // Demo actors only. Finish the .26 s landing, walk for 1.22 s, then
  // restore full range in time for the actual windup. Starting farther back
  // leaves enough room that an archer won't dodge away from the mark.
  const walkIn = u.rarity >= 4 && u.attackRange >= 3 && !u.buildingOnly;
  const landed = .26, aimed = landed + 1.22;
  const approaches = new Map<(typeof sim.units)[number], { range:number; speed:number }>();
  stage.dataset.sheet = String(paintingKey(id, origins));
  function sequence() {
    approaches.clear();
    for (const a of sim.units) if (!a.side && a.unit?.id===id && !a.summonName && !a.post) {
      a.opener=2;
      if (a.range >= 3) {
        approaches.set(a, { range:a.range, speed:a.speed });
        a.range = 1.1;
        if (walkIn) {
          a.speed = 0;
          a.cd = aimed + .22;
          a.stepCD = 6.6;
          stage.dataset.approach = 'land';
        }
      }
    }
    return sim.units.map(artId);
  }
  function begin() {
    time = basics = 0;
    last = 0;
    subject = marksman = undefined;
    impactAt = Infinity;
    delete stage.dataset.reaction;
    sim.resetStageMagic();
    sim.units.length = 0;
    // Let ongoing ground effects finish before a manual replay.
    if (sim.elapsed) {
      sim.tick(1.6);
      field.render(sim.elapsed, 1.6);
      sim.elapsed = 0;
    }
    stage.dataset.phase = 'entry';
    note.textContent = cast[id]?.[1] ?? (u.buildingOnly ? '瞄准防御塔' : u.chargeTrait ? '助跑冲锋' : '接近目标');
    if (training && !cast[id]) {
      for (const tower of sim.towers) {
        tower.hp = tower.maxHp;
        tower.burn = undefined;
        tower.shred = 0;
        tower.cd = 1000;
      }
      if (isPost(id)) {
        // The pulse is cast on placement. Put a pair of footmen inside the aura first.
        for (const z of [2.45, 4.38]) {
          const target = sim.spawn(1, guard, 1.1, z)!;
          target.hp = target.maxHp = 3000;
          target.speed = 0;
          const soldier = sim.spawn(0, ally, -.75, z)!;
          if (id === 254) soldier.silence = soldier.slowTime = 4;
        }
        sim.spawn(0, id, -2.05, 3.4);
      } else if (u.buildingOnly) {
        const tower = sim.towers[4];
        const shooter = sim.spawn(0, id, tower.x, tower.z + Math.min(5.2, u.attackRange + 1.5))!;
        shooter.cd = id === 246 ? 1.4 : 1;
      } else {
        const healing = SKILLS[id].action === 'heal_wave';
        const hero = sim.spawn(0, id, walkIn ? -3.32 : -2.4, 3.4)!;
        hero.cd = 1.08;
        if (u.spawnCount === 2) sim.spawn(0, id, -2.6, 4.25)!.cd = 1.28;
        if (healing)
          for (const z of [2.2, 4.6]) {
            const patient = sim.spawn(0, ally, -0.6, z)!;
            patient.hp *= 0.36;
            patient.speed = 0;
            patient.cd = 30;
          }
        if (SKILLS[id].selfHealPct || id === 243) hero.hp *= 0.6;
        if (id === 253) {
          subject = sim.spawn(0, ally, -.4, 4.55)!;
          subject.hp *= .27;
          subject.speed = 0;
        } else if (id === 152) {
          subject = hero;
        }
        if (id === 153) {
          const partner = sim.spawn(0, ally, -.24, 4.55)!;
          partner.hp *= .55;
        }
        for (const [x, z, unit] of [
          [0.9, 3.38, guard],
          [1.58, 2.23, guard],
          [1.55, 4.58, guard],
          [id === 252 ? 1.8 : 2.86, 3.45, support],
        ]) {
          const enemy = sim.spawn(1, unit, x, z)!;
          if ((id === 253 || id === 152) && unit === support) marksman = enemy;
          enemy.hp = enemy.maxHp = 3000;
          enemy.speed = 0;
          enemy.cd = 30;
        }
      }
      return sequence();
    }
    const actor = sim.spawn(0, id, walkIn ? -3.32 : -2.62, 3.38)!;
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
    if (id === 251) {
      const allyInPath = sim.spawn(0, ally, -.06, 4.22)!;
      allyInPath.hp *= .32;
      allyInPath.speed = 0;
      allyInPath.cd = 30;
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
      if (id === 151 && troop === support) marksman = enemy;
      enemy.speed = 0;
      enemy.cd = 30;
      enemy.hp = enemy.maxHp = 2400;
    }
    return sequence();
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
      if (walkIn && time >= landed && time - delta < landed) {
        for (const [actor, stats] of approaches) actor.speed = stats.speed;
        stage.dataset.approach = 'walk';
      }
      if (time >= (walkIn ? aimed : .64) && approaches.size) {
        for (const [actor, stats] of approaches) actor.range = stats.range;
        if (walkIn) stage.dataset.approach = 'aim';
        approaches.clear();
      }
      if (marksman) {
        if (id === 151 && !subject) {
          for (const a of sim.units) if (a.summonName === '烈焰凤凰') subject = a;
        }
        if (subject && subject.age >= (id === 151 ? 1.18 : 1.65)) {
          if (!Number.isFinite(impactAt)) {
            sim.onFx?.({ kind: 'shot', from: marksman, to: subject, color: '#ffba68', sourceId: support });
            impactAt = time + .24;
          } else if (time >= impactAt) {
            sim.damage(marksman, subject, (subject.maxHp + subject.shield) * 2);
            if (subject.egg) stage.dataset.reaction = 'egg';
            if (subject.guardUntil > sim.elapsed) stage.dataset.reaction = 'guard';
            marksman = subject = undefined;
          }
        }
      }
      sim.tick(delta);
      if (time > loop) begin();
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
  const resumeStorm=()=>{ if (paused) pause.click(); };
  host.addEventListener('storm-replay',resumeStorm);
  pace.onclick = () => {
    speed = speed === 1 ? 0.5 : 1;
    pace.textContent = speed + '× 速度';
  };
  stage.querySelector<HTMLButtonElement>('[data-local=replay]')!.onclick = () => {
    if (!ready) return;
    if (paused) pause.click();
    begin();
  };
  const preload = begin();
  if (id === 151) preload.push(903, 904);
  Promise.allSettled([...new Set(preload)].flatMap(id=>{const key=paintingKey(id,origins);return [battleImage(id,key),velocityFor(id,false,key)]})).then(() => {
    if (done) return;
    field.render(sim.elapsed, 0);
    ready = true;
    raf = requestAnimationFrame(frame);
  });
  return () => {
    done = true;
    host.removeEventListener('storm-replay',resumeStorm);
    resize.disconnect();
    cancelAnimationFrame(raf);
    field.dispose();
  };
}

import { PlayerStore, memoryStore } from '../state/PlayerStore';
import { CombatSim } from '../engine/CombatSim';
import { Battlefield3D } from '../engine/Battlefield3D';
import { Battlefield } from '../engine/Battlefield';
import { art } from './Epoch';
import { StageDrill } from './StageDrill';
import { isBondHero } from './BondArt';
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
const transport = `<button type="button" data-local="cast">✦ 释放大招</button>
    <button type="button" data-local="pause">暂停</button><button type="button" data-local="speed">1× 速度</button>
    <button type="button" data-local="replay">重播</button>`;

export function mythicStage(id: number, enlist = false, origin=false) {
  if (!heroes.includes(id)) return '';
  return `<div class="showcase-body" data-hero="${id}">
  <header><small>神话演武 · ${cast[id][1]}</small><h2>${UNITS[id].name}</h2>
  <div class="show-nav">${heroes.map((other) => button('showcase', portrait(other), '', other, 'aria-label="' + UNITS[other].name + '" aria-pressed="' + (other === id) + '"')).join('')}</div></header>
  <div class="show-plate"><img src="${art(id,origin)}" alt=""><div><h3>${SKILLS[id].name}</h3><p>${cast[id][2]}</p></div></div>
  <div class="show-crop"><div class="show-field"></div><span class="show-beat" role="status">集结中</span></div>
  <footer>${transport}${button('art-page', '立绘', '', id)}
  ${enlist ? button('preview-sortie','领卡出征 ›','enlist',id,'aria-label="以'+UNITS[id].name+'为统帅，领取补给，配置推荐卡组并立即开战"') : ''}</footer>
  </div>`;
}
export function cardStage(s: PlayerStore, id: number, fieldGuide: typeof guideFor, standalone = false) {
  const u = UNITS[id],
    guide = fieldGuide(id, s.army.cards[id].mask, s.faction, s.army.command);
  return `<div class="showcase-body practice-card ${u.buildingOnly ? 'tower-target' : ''} q${u.rarity}" data-hero="${id}" ${standalone ? 'data-example' : ''}>
 <header><span class="demo-bust" aria-hidden="true">${portrait(id)}</span><small>${u.rarity === 1 ? '战技四阶演示' : '战技演示'} · ${guide.role}</small><h2>${u.name}</h2></header>
 <div class="show-plate">${isBondHero(id) ? '<img class="demo-portrait" src="'+art(id,false)+'" alt="">' : ''}${unitCard(s, id, 'display')}<div><h3>${guide.name}</h3><p>${guide.effect}</p></div></div>
 <div class="show-crop"><div class="show-field"></div><span class="show-beat" role="status">准备</span></div>
 <footer>${transport}${isBondHero(id) || heroes.includes(id) ? button('art-page','立绘','',id) : ''}${button('close', standalone ? '退出演示' : '返回卡牌')}</footer></div>`;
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
  {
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
  const drill = new StageDrill(sim, id, kind => { stage.dataset.reaction = kind; });
  const loop = id === 151 ? 8.8 : 5.7;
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
    speed = 1,
    paused = false,
    done = false,
    ready = false;
  let serial = 0;
  let observed = 0;
  const castNow = stage.querySelector<HTMLButtonElement>('[data-local=cast]')!;
  castNow.disabled = true;
  const paint = sim.onFx;
  sim.onFx = (e) => {
    paint?.(e);
    if (id === 252 && 'morph' in e.from && Number(e.from.morph) > 0) stage.dataset.reaction = 'morph';
    if (e.signature === id) {
      stage.dataset.phase = 'cast';
      stage.dataset.signature = String(e.signature);
      stage.dataset.castAt = String(sim.elapsed);
      stage.dataset.casts = String(++serial);
      observed = 0;
      note.textContent = '大招 · ' + SKILLS[id].name;
    }
  };
  sim.onMetric = (event, unit, side) => {
    if (!side && event === 'revive') stage.dataset.reaction = unit === 151 ? 'hatch' : 'recall';
  };
  sim.onSound = (cue, x) => {
    if (cue === 'legion' || cue === 'surge') audio.play(cue, 0.32, x);
  };
  sim.onWeapon = (unit, x, signature) => {
    if (!signature && stage.dataset.phase === 'entry' && unit?.id === (isPost(id) ? drill.ally : id)) {
      note.textContent = isPost(id) ? '友军普攻对照' : '普攻对照';
      stage.dataset.phase = 'basic';
      stage.dataset.basicAt = String(sim.elapsed);
      observed = 0;
    }
    audio.weapon(unit, x, signature);
  };
  stage.dataset.sheet = String(paintingKey(id, origins));
  stage.dataset.formation = drill.line ? 'column' : SKILLS[id].action === 'chain' ? 'chain' : 'group';
  function begin(instant = false) {
    last = observed = 0;
    delete stage.dataset.reaction;
    delete stage.dataset.signature;
    delete stage.dataset.basicAt;
    delete stage.dataset.castAt;
    delete stage.dataset.basicFx;
    delete stage.dataset.castFx;
    if (field instanceof Battlefield3D) field.resetStage();
    stage.dataset.phase = 'entry';
    note.textContent = cast[id]?.[1] ?? (u.buildingOnly ? '瞄准防御塔' : '准备演示');
    drill.begin(instant);
    if (instant) drill.step(1 / 60);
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
      drill.step(delta);
      if (sim.elapsed > loop) begin();
    }
    if (!paused || repaint) {
      field.render(sim.elapsed, delta);
      // Peak submitted instances for the two visible phases, not a timer-based estimate.
      if (field instanceof Battlefield3D && field.effectInstances > observed) {
        const phase = stage.dataset.phase;
        observed = field.effectInstances;
        if (phase === 'basic' || phase === 'cast') stage.dataset[phase + 'Fx'] = String(observed);
      }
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
    repaint = true;
  };
  castNow.onclick = () => {
    if (!ready || done) return;
    if (paused) pause.click();
    begin(true);
    repaint = true;
  };
  begin();
  const preload = [...sim.units.map(artId), id, drill.guard, drill.support];
  if (id === 151) preload.push(903, 904);
  Promise.allSettled([...new Set(preload)].flatMap(id=>{const key=paintingKey(id,origins);return [battleImage(id,key),velocityFor(id,false,key)]})).then(() => {
    if (done) return;
    field.render(sim.elapsed, 0);
    ready = true;
    castNow.disabled = false;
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

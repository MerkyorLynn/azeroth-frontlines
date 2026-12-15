import '../styles/rehearsal.css';
import { art } from './Epoch';
import { V24_MOTION } from '../data/motionLayout';
import { strideRate } from '../engine/motion';
import type { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';
import { layoutFor, poseCount } from '../data/motionLayout';
import { StudyRenderer } from './StudyRenderer';
import { cancelStudy, motionImage } from '../engine/studyAtlas';
import { paintingKey, velocityFor, hasWingBeat, riderOffset } from '../engine/motion';
import { labels, rarityNames, UNITS, isPost } from '../data/units';
import { SKILLS } from '../data/skills';
import { skyline } from './Expedition';
import { portrait } from './common';

const cast = Object.values(UNITS).sort((a, b) => b.rarity - a.rarity || a.id - b.id);
const names = ['连贯', '行进', '普攻', '待机', '受击', '落地', '转身', '技能'];
const frames = (start: number, n: number) => Array.from({ length: n }, (_, i) => i + start);
function tracks(id: number) {
  const l = layoutFor(UNITS[id].rarity);
  const walk = frames(0, 16),
    attack = frames(l.attack, l.skill - l.attack),
    skill = frames(l.skill, l.land - l.skill);
  const land = frames(l.land, l.turn - l.land),
    turn = frames(l.turn, l.idle - l.turn);
  const idle = frames(l.idle, l.hit - l.idle),
    hit = frames(l.hit, l.count - l.hit);
  return [
    [...land, ...idle, ...walk, ...turn, ...attack, ...attack, ...skill, ...hit],
    walk,
    attack,
    idle,
    hit,
    land,
    turn,
    skill,
  ];
}
const speeds = [1, 0.5, 0.25];
const control = (id: string, content: string, label: string) =>
  `<button type="button" data-study="${id}" aria-label="${label}">${content}</button>`;
const namesOf = (id: number) => (UNITS[id].isNeutral ? '中立' : UNITS[id].faction === 'horde' ? '部落' : '联盟');

export function rehearsal(start: number) {
  return `<div class="rehearsal" data-unit="${start}">
    <div class="theater">
      <div class="study-caption"><small>演 武 场</small><h2></h2><p></p></div>
      <div class="pediment"></div>
      <canvas width="192" height="192" aria-label="角色动作"></canvas>
      <span class="study-loading" role="status">准备动作</span>
      ${control('prev', '‹', '上一个角色')}${control('next', '›', '下一个角色')}
      <div class="study-meta"><span></span><i></i><span></span></div>
    </div>
    <div class="director">
      <div class="study-controls">${names.map((n, i) => control(String(i), n, n)).join('')}</div>
      <div class="timeline">
        ${control('play', '暂停', '暂停')}
        ${control('back', '‹', '上一帧')}
        <input type="range" aria-label="动作进度" min="0" max="${poseCount(UNITS[start].rarity) - 1}" value="0" step="1">
        ${control('forward', '›', '下一帧')}<output></output>
        ${control('speed', '1×', '切换速度')}
      </div>
      <div class="study-cast"><label>选择角色<select aria-label="选择角色">${cast.map((u) => `<option value="${u.id}"${start === u.id ? ' selected' : ''}>${namesOf(u.id)} · ${u.name}</option>`).join('')}</select></label>
      <div class="portraits"></div></div>
    </div></div>`;
}

export function startRehearsal(
  host: HTMLElement,
  start: number,
  audio: SymphonicAudioEngine,
  origins: readonly number[] = [],
) {
  const stage = host.querySelector<HTMLElement>('.rehearsal')!;
  const find = <T extends HTMLElement = HTMLElement>(selector: string) => stage.querySelector<T>(selector)!;
  const btn = (key: string) => find<HTMLButtonElement>('[data-study="' + key + '"]');
  const canvas = find<HTMLCanvasElement>('canvas'),
    ctx = canvas.getContext('2d')!;
  const select = find<HTMLSelectElement>('select');
  const slider = find<HTMLInputElement>('input');
  const info = find('output');
  const loading = find('.study-loading');
  let gpu: StudyRenderer | undefined,
    hasFlow = false;
  if (typeof WebGL2RenderingContext !== 'undefined')
    try {
      gpu = new StudyRenderer();
      canvas.after(gpu.element);
    } catch {
      /* The original frame canvas works without WebGL2. */
    }
  const showFlow = (value: boolean) => {
    if (gpu && gpu.element.hidden === value) gpu.element.hidden = !value;
    if (canvas.hidden !== value) canvas.hidden = value;
  };
  let image: HTMLCanvasElement | undefined,
    active = start,
    version = 0,
    stopped = false;
  let cycles = tracks(start);
  let mode = 0,
    cursor = 0,
    speed = 0,
    frame = 0,
    ts = 0,
    elapsed = 0;
  let playing = matchMedia('(prefers-reduced-motion:no-preference)').matches;
  const playback = () => {
    const text = playing ? '暂停' : '播放';
    btn('play').textContent = text;
    btn('play').setAttribute('aria-label', text);
    ts = 0;
    elapsed = 0;
  };
  function draw(sounds = false, sub = 0) {
    const u = UNITS[active],
      sequence = cycles[mode],
      k = sequence[cursor];
    const l = layoutFor(u.rarity);
    if (sounds && image) {
      if (k === l.skill) audio.charge(u, 0, u.rarity===5?.30:.24);
      if (k === l.strike || k === l.release) audio.weapon(u, 0, k === l.release);
      if (k === l.land + 1) audio.play('land', 0.2);
      if (k === 0 && hasWingBeat(u.id)) audio.play('wing', 0.108);
      if (k === 0 || k === 8) audio.foot(u, 0);
    }
    if (sub === 0) {
      slider.value = String(cursor);
      info.textContent = cursor + 1 + ' / ' + sequence.length;
      stage.dataset.pose = String(k);
    }
    if (!image) return;
    const hovering = u.isFlying || u.id === 248;
    const inFlow = gpu && playing && hasFlow;
    const next = sequence[(cursor + 1) % sequence.length];
    const adjacent = l.next[k] === next;
    const phase = k + (inFlow && adjacent ? Math.min(0.999, sub) : 0);
    const wing = hovering ? 12 + Math.sin(((phase % 16) * Math.PI) / 8) * 3 : 0;
    const h = Math.max(wing, k >= l.land && k < l.turn ? 12 * Math.max(0, 1 - (phase - l.land) / 2) : 0);
    const shiftY = riderOffset(u.id, phase) - h * 0.52;
    const strike = k >= l.release ? l.release : l.strike;
    const end = strike === l.release ? l.land : l.skill;
    const release = k >= strike && k < end ? (1 - (phase - strike) / (end - strike)) ** 2 : 0;
    const reach = isPost(u.id) ? 0 : release * (u.projectileKind ? -7 : 11);
    if (inFlow && gpu) {
      showFlow(true);
      gpu.draw(phase, reach * 0.52, shiftY, u.rarity);
      return;
    }
    showFlow(false);
    ctx.clearRect(0, 0, 192, 192);
    ctx.drawImage(
      image,
      (k % 8) * 192,
      Math.floor(k / 8) * 192,
      192,
      192,
      Math.round(reach * 0.52),
      Math.round(shiftY),
      192,
      192,
    );
  }
  function tick(now: number) {
    if (stopped || !stage.isConnected) return;
    if (playing && image && !document.hidden) {
      const k = cycles[mode][cursor];
      const l = layoutFor(UNITS[active].rarity);
      const duration =
        k < 16
          ? V24_MOTION.has(active) ? 1000 / (4 * strideRate(UNITS[active]) * UNITS[active].moveSpeed) : 47
          : k < l.skill
            ? 41
            : k < l.land
              ? k<l.release ? (l.count===64?300:240)/(l.release-l.skill) : (l.count===64?620:480)/(l.land-l.release)
              : k < l.turn
                ? 260 / (l.turn - l.land)
                : k < l.idle
                  ? 140 / (l.idle - l.turn)
                  : k < l.hit
                    ? 1050 / (l.hit - l.idle)
                    : 140 / (l.count - l.hit);
      const hold = [2, 4, 5, 6, 7].includes(mode) && cursor === cycles[mode].length - 1 ? 300 : 0;
      elapsed += (ts ? Math.min(80, now - ts) : 0) * speeds[speed];
      if (elapsed >= duration + hold) {
        elapsed -= duration + hold;
        cursor = (cursor + 1) % cycles[mode].length;
        draw(true);
      } else if (hasFlow && elapsed < duration) draw(false, elapsed / duration);
    }
    ts = now;
    frame = requestAnimationFrame(tick);
  }

  const neighbor = (offset: number) => {
    const current = cast.findIndex((u) => u.id === active);
    return cast[(current + offset + cast.length) % cast.length];
  };
  function choose(id: number) {
    const u = UNITS[id],
      stamp = ++version;
    active = id;
    cycles = tracks(id);
    slider.max = String(cycles[mode].length - 1);
    cursor = 0;
    elapsed = ts = 0;
    btn('1').textContent = isPost(id) ? '风动' : u.isFlying ? '飞行' : '行进';
    btn('2').textContent = isPost(id) ? '蓄能' : '普攻';
    btn('7').textContent = isPost(id) ? '脉冲' : '技能';
    for (const i of ['1', '2', '7']) btn(i).setAttribute('aria-label', btn(i).textContent!);
    btn('5').textContent = u.rarity === 5 ? '登场' : '落地';
    stage.dataset.unit = String(id);
    select.value = String(id);
    const map =
      u.frost || u.id === 144
        ? 5
        : u.id === 136
          ? 2
          : u.race === '血精灵'
            ? 3
            : u.faction === 'alliance'
              ? 0
              : u.archetype === 'siege'
                ? 4
                : 1;
    stage.style.setProperty('--landscape', 'url("' + new URL(skyline(map), document.baseURI).href + '")');
    stage.style.setProperty('--glimmer', SKILLS[id].color || '#ffd690');
    find('h2').textContent = u.name;
    find('.study-caption p').textContent =
      namesOf(id) + '　·　' + rarityNames[u.rarity] + '　·　' + (isPost(id) ? '阵地支援' : labels[u.archetype]);
    find('.study-meta span').textContent = SKILLS[id].name;
    find('.study-meta span:last-child').textContent = u.race;
    find('.portraits').innerHTML = Array.from({ length: 7 }, (_, i) => {
      const n = neighbor(i - 3);
      // A deep link such as ?motion=1136 previews an era without changing the save.
      if (n.rarity === 5) stage.style.setProperty('--skin-' + n.id,
        'url("' + new URL(art(n.id,origins.includes(n.id),true),document.baseURI).href + '")');
      return control('hero-' + n.id, portrait(n.id), n.name);
    }).join('');
    btn('hero-' + active).setAttribute('aria-pressed', 'true');
    image = undefined;
    hasFlow = false;
    showFlow(false);
    ctx.clearRect(0, 0, 192, 192);
    loading.textContent = '准备动作';
    loading.hidden = false;
    elapsed = ts = 0;
    if (playing) cursor = 0;
    draw();
    const key = paintingKey(id, origins);
    stage.dataset.sheet = String(key);
    const flow = gpu ? velocityFor(id, true, key) : Promise.resolve(null);
    void motionImage(key)
      .then((img) => {
        if (stopped || stamp !== version) return;
        image = img;
        void flow.then((v) => {
          if (!gpu || !v || stopped || stamp !== version) return;
          gpu.load(img, v);
          hasFlow = true;
          draw();
        });
        loading.hidden = true;
        draw();
      })
      .catch(() => {
        if (stamp === version && !stopped) loading.textContent = '载入失败，请重新选择角色';
      });
  }
  const go = (next: number) => {
    playing = false;
    playback();
    cursor = (next + cycles[mode].length) % cycles[mode].length;
    draw();
  };
  function setMode(next: number) {
    mode = next;
    cursor = 0;
    elapsed = ts = 0;
    slider.max = String(cycles[mode].length - 1);
    names.forEach((_, i) => btn(String(i)).setAttribute('aria-pressed', String(mode === i)));
    draw();
  }
  const input = new AbortController(),
    opts = { signal: input.signal };
  slider.addEventListener('input', () => go(+slider.value), opts);
  select.addEventListener('change', () => choose(+select.value), opts);
  stage.addEventListener(
    'click',
    (e) => {
      const op = (e.target as Element).closest<HTMLElement>('[data-study]')?.dataset.study;
      if (!op) return;
      if (op === 'prev' || op === 'next') choose(neighbor(op === 'prev' ? -1 : 1).id);
      else if (op.startsWith('hero-')) choose(Number(op.slice(5)));
      else if (op === 'play') {
        playing = !playing;
        playback();
        draw();
      } else if (op === 'back' || op === 'forward') go(cursor + (op === 'forward' ? 1 : -1));
      else if (op === 'speed') {
        speed = (speed + 1) % speeds.length;
        btn(op).textContent = speeds[speed] + '×';
      } else setMode(Number(op));
      audio.ui(op === 'next' || op === 'prev' || op.startsWith('hero-') ? 'turn' : 'touch');
    },
    opts,
  );
  playback();
  setMode(0);
  choose(start);
  // The two viewer layers share a square CSS box and a 192-unit pose grid.
  // Only change the backing store when the viewer or the display scale changes.
  const resize = () => {
    if (stopped) return;
    const visible = canvas.hidden && gpu ? gpu.element : canvas;
    // The modal starts at scale(.98). Use layout pixels, independent of the entrance transform.
    const height = Math.ceil(parseFloat(getComputedStyle(visible).height));
    if (!height) return;
    const side = Math.min(1024, Math.max(192, Math.ceil(height * Math.min(3, devicePixelRatio))));
    if (side === canvas.width && (!gpu || gpu.element.width === side)) return;
    canvas.width = canvas.height = side;
    ctx.setTransform(side / 192, 0, 0, side / 192, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    gpu?.resize(side);
    draw();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(find('.theater'));
  window.addEventListener('resize', resize, opts);
  resize();
  frame = requestAnimationFrame(tick);
  return () => {
    observer.disconnect();
    stopped = true;
    cancelStudy();
    input.abort();
    cancelAnimationFrame(frame);
    gpu?.dispose();
  };
}

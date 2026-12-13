import { UNITS } from '../data/units';
import { SKILLS } from '../data/skills';
import { button } from './common';

const order = [136, 244, 144, 145];
export function gallery(id: number) {
  const i = order.indexOf(id);
  if (i < 0) return '';
  const unit = UNITS[id];
  const turn = (step: number) =>
    button(
      'art-page',
      step > 0 ? '›' : '‹',
      'art-turn',
      order[(i + step + order.length) % order.length],
      'aria-label="' + (step > 0 ? '下一幅' : '上一幅') + '"',
    );
  return `<figure class="masterwork" data-portrait="${id}">
    <img src="./assets/ui/portraits/${id}.webp" alt="${unit.name}立绘">
    ${button('showcase', '▷ 实战演示', 'play-hero', id)}
    ${turn(-1)}${turn(1)}
    <figcaption aria-live="polite"><small>神话 · 0${i + 1} / 04</small><strong>${unit.name}</strong><span>${SKILLS[id].name}</span></figcaption>
  </figure>`;
}

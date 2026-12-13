import { UNITS } from '../data/units';
import { SKILLS } from '../data/skills';
import { art, skinButton, skinLabel } from './Epoch';
import { button } from './common';

const order = [136, 244, 144, 145];
export function gallery(id: number, origin = false) {
  const i = order.indexOf(id);
  if (i < 0) return '';
  const unit = UNITS[id];
  const title = origin ? unit.name.split('·').pop()! : unit.name;
  const turn = (step: number) =>
    button(
      'art-page',
      step > 0 ? '›' : '‹',
      'art-turn',
      order[(i + step + order.length) % order.length],
      'aria-label="' + (step > 0 ? '下一幅' : '上一幅') + '"',
    );
  return `<figure class="masterwork" data-epoch-stage="${id}" data-portrait="${id}">
    <img src="${art(id, origin)}" alt="${skinLabel(id, origin)} · ${title}立绘">
    ${skinButton(id, origin)}
    ${button('showcase', '▷ 实战演示', 'play-hero', id)}
    ${turn(-1)}${turn(1)}
    <figcaption aria-live="polite"><small>${skinLabel(id, origin)} · 0${i + 1} / 04</small><strong>${title}</strong><span>${SKILLS[id].name}</span></figcaption>
  </figure>`;
}

import { firstNode } from './FirstBattle';
import { UNITS } from '../data/units';
import { cardWings, commandWings, countLit, lit, tree } from '../data/talents';
import type { PlayerStore } from '../state/PlayerStore';
import { bar, button, disabled, heading, portrait } from './common';

function readyCard(s: PlayerStore) {
  const points = s.data.talentPoints;
  return `<div class="coach-node stage2-ready">
    <div aria-live="polite"><b>✦ 天赋已生效</b><strong>${s.commander.name}已强化</strong>
    <p>${points ? `还剩 ${points} 点，可继续点亮下方天赋，或随时出战。` : '已用完天赋点，出战检验强化效果。'}</p></div>
    <div class="ready-actions">
      ${button('talent-stage2', '立即出征 · 第 2 关 ›', 'primary')}
      ${button('talent-study', '继续研究天赋')}
      ${button('home', '返回大厅')}
    </div></div>`;
}

export function talents(s: PlayerStore, id: number) {
  const mask = s.mask(id),
    nodes = tree(id),
    power = id ? s.stats(id).withShield : 0;
  const teaching = s.data.firstStep === 'talent' && id === s.commander.id;
  const next = teaching ? firstNode(s) : undefined;
  const wings = id ? cardWings : commandWings;
  return `${s.stage2Ready ? readyCard(s) : ''}<section class="sanctuary panel">
    <div class="split"><div class="actions">${button('tree', '单卡专精', id ? 'selected' : '', id || s.deck[0])}
      ${button('tree', '统帅星图', id ? '' : 'selected', 0)}</div><b>${countLit(mask)} / ${nodes.length} 节点</b></div>
    <div class="tree-title">${id ? portrait(id) : '<span>✧</span>'}
      <div>${heading(id ? UNITS[id].name + ' · Lv.' + s.level(id) : s.theme.name + '统帅 · 战争星图')}
      ${id ? `<label>切换英雄　<select id="hero">${s.owned.map((u) => `<option value="${u.id}" ${id === u.id ? 'selected' : ''}>${u.name}</option>`).join('')}</select></label>` : '<p>本阵营全军与防御塔共享加成</p>'}</div>
      <div class="meter"><b>${id ? power.toFixed(2) + '×　' : ''}战力上限 &lt; 3.0×</b>
        ${bar((power || 2.55) / 3)}<small>有效生命 × 每秒伤害 · 封顶 2.55×</small></div>
    </div>
    ${
      teaching
        ? `<div class="coach-node">
      <div><b>${UNITS[id].name} · 单卡专精</b>
      <p>${next && s.data.talentPoints >= next.cost ? `点亮「${next.name}」，${next.desc}。消耗 ${next.cost} 点，剩余 ${s.data.talentPoints - next.cost} 点。向下逐层解锁。` : '每列从上往下逐层解锁。战斗胜负都能获得天赋点。'}</p>
      <small>已开放阵营切换，可在顶部切换。两边的卡组和关卡分别保存。</small></div>
      ${button('lesson-later', '返回大厅')}</div>`
        : ''
    }
    <div class="branches">${wings
      .map(
        (name, i) => `<article><h3>${name}</h3>
      ${nodes
        .filter((n) => n.wing === i)
        .map((n) => {
          const on = lit(mask, n.index),
            blocked = n.tier > 1 && !lit(mask, n.index - 1);
          const enabled = !on && !blocked && n.cost <= s.data.talentPoints;
          return button(
            'learn',
            `<em>${on ? '✦' : n.tier}</em><b>${n.name}</b><small>${n.desc}</small><span>${on ? '已点亮' : blocked ? '需前置节点' : n.cost + ' 天赋点'}</span>`,
            on ? 'lit' : enabled ? (n.index === next?.index ? 'available first-node' : 'available') : '',
            n.index,
            disabled(!enabled),
          );
        })
        .join('')}</article>`,
      )
      .join('')}</div></section>`;
}

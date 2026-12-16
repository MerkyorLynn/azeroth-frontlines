import { isBondHero } from './BondArt';
import { firstNode } from './FirstBattle';
import { alliedStronghold } from '../data/rivals';
import { UNITS, isPost } from '../data/units';
import { POWER_CAP, cardWings, commandWings, countLit, lit, tree } from '../data/talents';
import type { PlayerStore } from '../state/PlayerStore';
import { bar, button, disabled, galleryLink, heading, portrait } from './common';

function readyCard(s: PlayerStore) {
  const points = s.data.talentPoints;
  return `<div class="coach-node talent-coach stage2-ready">
    <div aria-live="polite"><b>✦ 天赋已生效</b><strong>${s.commander.name}已强化</strong>
    <p>${points ? `还剩 ${points} 点，可继续点亮下方天赋，或随时出战。` : '已用完天赋点，出战检验强化效果。'}</p></div>
    <div class="ready-actions">
      ${button('talent-stage2', '立即出征 · 第 2 关 ›', 'primary')}
      ${button('talent-study', '继续研究天赋')}
      ${button('home', '返回大厅')}
    </div></div>`;
}

function teachingCard(s: PlayerStore, next: ReturnType<typeof firstNode>) {
  const canLearn = next && s.data.talentPoints >= next.cost;
  return `<div class="coach-node talent-coach first-upgrade">
    <div><b>✦ 首次强化${next ? ' · ' + next.name : ''}</b><strong>${s.commander.name}</strong>
    <p>${next ? `${next.desc} · 消耗 ${next.cost} 天赋点 · 当前 ${s.data.talentPoints} 点` : '战斗胜负都能获得天赋点。'}</p></div>
    <div class="ready-actions">
      ${next ? button('learn-first', '立即点亮「' + next.name + '」', 'primary', next.index, disabled(!canLearn)) : ''}
      ${button('lesson-later', '稍后再说 · 返回大厅')}
    </div></div>`;
}

function garrison(s: PlayerStore) {
  const { level, playerCoreNodes, guard, king, hpMult, atkMult } = alliedStronghold(s);
  return `<div class="garrison">
    <small>卡组均级 ${+level.toFixed(2)} · 核心天赋 ${+playerCoreNodes.toFixed(2)} · 统帅 ${countLit(s.army.command)}</small>
    <div><b>守卫塔</b> 生命 ${guard.hp}　攻击 ${guard.atk}</div>
    <div><b>主堡</b> 生命 ${king.hp}　攻击 ${king.atk}</div>
    <small>基础成长　生命 ×${hpMult.toFixed(2)}　攻击 ×${atkMult.toFixed(2)}</small>
  </div>`;
}

export function talents(s: PlayerStore, id: number) {
  const mask = s.mask(id),
    nodes = tree(id),
    power = id ? s.stats(id).withShield : 0;
  const teaching = s.data.firstStep === 'talent' && id === s.commander.id;
  const next = teaching ? firstNode(s) : undefined;
  const wings = id ? cardWings : commandWings;
  return `${s.stage2Ready ? readyCard(s) : teaching ? teachingCard(s, next) : ''}<section class="sanctuary panel">
    <div class="split"><div class="actions">${button('tree', '单卡专精', id ? 'selected' : '', id || s.deck[0])}
      ${button('tree', '统帅星图', id ? '' : 'selected', 0)}</div><b>${countLit(mask)} / ${nodes.length} 节点</b></div>
    <div class="tree-title">${id ? (UNITS[id].rarity === 5 || isBondHero(id)) ? galleryLink(id, true) : portrait(id) : '<span>✧</span>'}
      <div>${heading(id ? UNITS[id].name + ' · Lv.' + s.level(id) : s.theme.name + '统帅 · 战争星图')}
      ${id ? `<label>切换英雄　<select id="hero">${s.owned.map((u) => `<option value="${u.id}" ${id === u.id ? 'selected' : ''}>${u.name}</option>`).join('')}</select></label>
        ${button('showcase', '▷ 战技演示', 'talent-demo', id)}` : '<p>卡组升级与天赋强化王城驻防</p>'}</div>
      ${id ? `<div class="meter"><b>${power.toFixed(2)}×　战力上限 ${POWER_CAP.toFixed(2)}×</b>
        ${bar(power / POWER_CAP)}<small>${isPost(id) ? '耐久 × 光环覆盖面积' : '有效生命 × 普攻每秒伤害'}</small></div>`
        : garrison(s)}
    </div>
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

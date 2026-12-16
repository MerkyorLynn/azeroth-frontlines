import '../styles/result-spotlight.css';
import { campaignIntel } from '../data/rivals';
import { UNITS } from '../data/units';
import { choices } from '../state/DeckPlanner';
import type { PlayerStore } from '../state/PlayerStore';
import type { BattleSettlementReport } from '../types';
import { isBondHero } from './BondArt';
import { allowedBond, bondStage } from './BondLineup';
import { button, portrait } from './common';
import { myths } from './Epoch';

export function resultSpotlight(r: BattleSettlementReport) {
  if (!r.victory) return '';
  const best = r.damageStats.find(row => row.key === r.mvpKey);
  const stage = bondStage(r);
  let highlight = '';
  if (best) {
    const id = best.unitId;
    const display = UNITS[id] ? portrait(id) : '<i class="result-laurel" aria-hidden="true">✦</i>';
    const contribution = best.siegeDamage > 0 ? '攻城 ' + best.siegeDamage : '击杀 ' + best.kills;
    const art = myths.includes(id) || isBondHero(id)
      ? button('result-art', '赏鉴原画 ›', 'result-art', id,
          'aria-label="赏鉴' + best.name + '高清原画，支持 Live2D"')
      : '';
    highlight = `<div class="result-mvp" data-mvp="${id}">
      ${display}<span><strong><em>MVP</em> ${best.name}</strong>
      <small>伤害 ${best.damageDealt} · ${contribution}</small></span>${art}</div>`;
  }
  const prompt = allowedBond(stage) ? '敌情与克制羁绊' : stage < 5 ? '敌情与羁绊预告' : '敌情与战术';
  const scout = stage >= 3
    ? button('result-scout', `第 ${stage} 关 · ${prompt}`, 'result-scout', stage,
        'aria-expanded="false" aria-controls="result-scout"') +
      '<section id="result-scout" aria-label="下关情报" hidden></section>'
    : '';
  return highlight || scout ? `<aside class="result-highlights" aria-label="战报亮点">${highlight}${scout}</aside>` : '';
}

// Preview without requesting a match variant or touching the player's deck.
export function toggleIntel(store: PlayerStore, r: BattleSettlementReport, trigger: HTMLButtonElement) {
  const stage = bondStage(r);
  if (stage < 3 || !r.victory || stage !== Number(trigger.dataset.value) || r.playerFaction !== store.faction) return;
  const box = trigger.parentElement?.querySelector<HTMLElement>('#result-scout');
  if (!box) return;
  box.hidden = !box.hidden;
  trigger.setAttribute('aria-expanded', String(!box.hidden));
  if (box.hidden) return;
  const rival = campaignIntel(store, stage);
  const opponent = rival
    ? `<span>${UNITS[rival.leader].name}</span><span>${rival.warning}</span>`
    : '等待敌军情报';
  const bond = choices(store).find(b => b.stage === Math.max(5, stage));
  const hint = bond
    ? (stage < 5 ? '第 5 关预告' : '克制推荐') + ' · ' + bond.name + '　' + bond.counterTip
    : stage === 12 ? '六神终章，五套羁绊任选。留好解场手段，等对手先交奥义。'
    : stage > 12 ? '已解锁五套羁绊，可按敌军威胁和主力等级自由选配。'
    : allowedBond(stage) ? '双红压阵，按敌军威胁从四套羁绊中选一套。' : '';
  box.innerHTML = `<strong>${opponent}</strong>${rival ? '<span>' + rival.tip + '</span>' : ''}
    ${hint ? '<span>' + hint + '</span>' : ''}
    ${allowedBond(stage) ? button('result-bonds','前往羁绊配卡 ↑', 'result-bonds',stage) : ''}`;
  box.scrollIntoView({ block:'nearest' });
}

export function focusBonds(trigger: HTMLButtonElement) {
  const guide = trigger.closest('.outcome')?.querySelector<HTMLElement>('.bond-guide');
  if (!guide || guide.dataset.stage !== trigger.dataset.value) return;
  const target = guide.querySelector<HTMLElement>('.restore-core:enabled, summary') ??
    guide.querySelector<HTMLButtonElement>('button:enabled') ?? guide;
  if (target === guide) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  guide.scrollIntoView({ block:'center' });
}

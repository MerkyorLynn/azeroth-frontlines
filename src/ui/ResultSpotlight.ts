import '../styles/result-spotlight.css';
import { UNITS } from '../data/units';
import type { BattleSettlementReport } from '../types';
import { isBondHero } from './BondArt';
import { button, portrait } from './common';
import { myths } from './Epoch';

export function resultSpotlight(r: BattleSettlementReport) {
  if (!r.victory) return '';
  const best = r.damageStats.find(row => row.key === r.mvpKey);
  if (!best) return '';
  const id = best.unitId;
  const display = UNITS[id] ? portrait(id) : '<i class="result-laurel" aria-hidden="true">✦</i>';
  const contribution = best.siegeDamage > 0 ? '攻城 ' + best.siegeDamage : '击杀 ' + best.kills;
  const art = myths.includes(id) || isBondHero(id)
    ? button('result-art', '赏鉴原画 ›', 'result-art', id,
        'aria-label="赏鉴' + best.name + '高清原画，支持 Live2D"')
    : '';
  return `<aside class="result-highlights" aria-label="战报亮点"><div class="result-mvp" data-mvp="${id}">
    ${display}<span><strong><em>MVP</em> ${best.name}</strong>
    <small>伤害 ${best.damageDealt} · ${contribution}</small></span>${art}</div></aside>`;
}

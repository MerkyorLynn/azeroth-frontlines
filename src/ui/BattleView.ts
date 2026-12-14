import { bondGuide, bondStage } from './BondLineup';
import { FACTION_THEMES } from '../config/brand';
import { UNITS } from '../data/units';
import type { BattleSettlementReport } from '../types';
import { BANNER, type CombatSim } from '../engine/CombatSim';
import { pieces, type Chess } from '../engine/Chess';
import { bar, button, disabled, formatTime, heading, portrait, relic } from './common';
import { ARENAS } from '../data/arenas';
import { rivalSettlement } from './Rivals';
import { skyline } from './Expedition';
import { income } from './Altar';
import type { PlayerStore } from '../state/PlayerStore';
import { shardTrack, unitCard } from './Lineup';

export function battleView(s: CombatSim) {
  const flag = (lane: number) =>
    button(
      'banner',
      `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M4 2h2v1l15 2-4 5 4 5-15-2v9H4z"/></svg>${lane < 0 ? '左桥' : '右桥'}<b></b>`,
      'signal',
      lane,
      `aria-label="${lane < 0 ? '左桥' : '右桥'}冲锋旗" title="地面部队冲锋 ${BANNER.duration} 秒，过桥支援 ${BANNER.support} 点，冷却 ${BANNER.cooldown} 秒"`,
    );
  return `<main class="duel">
    <img class="backdrop" alt="" src="${skyline(ARENAS.indexOf(s.arena))}">
    <div class="battle-hud">
      <span class="cast-title" aria-live="polite"></span>
      ${button('exit', '认输')}<div class="map-label"><b id="arena-title">${s.arena.name}</b><small>${s.rapid?'疾速 · ':''}${s.sigils?'双桥夺印':s.hasBanners ? '冲锋旗试炼' : s.title}</small></div>
      <div class="score">${relic(1)}<b id="crowns">0 – 0</b></div><strong id="timer">02:00</strong>
    </div>
    <div id="field"></div>
    <div class="console"><div class="battle-tools">
      ${s.hasBanners ? `<div class="signals">${flag(-1)}${flag(1)}</div>` : ''}
      <button type="button" data-action="teach-deploy" title="重播新手出兵教学" aria-label="重播新手出兵教学" id="guide">拖动卡牌至我方半场</button>
      ${button('arrow', '一支穿云箭', '', '', 'id="arrow"')}</div>
      <div id="controls">${controls(s)}</div><div class="elixir">${relic(0)}<b id="energy"></b>${bar(s.energy/10, 'energy-meter')}</div>
    </div></main>`;
}
export function controls(s: CombatSim) {
  const next = s.queue[4];
  return `<div class="hand">${s.queue
    .slice(0, 4)
    .map((id, slot) => unitCard(s.store, id, { action: 'card', slot }))
    .join(
      '',
    )}<div class="upcoming"><small>下张</small>${portrait(next)}<small>${UNITS[next].elixirCost} 费</small></div></div>`;
}
export function chessView(c: Chess) {
  const state = c.promotion ? '选择升变棋子' : c.side > 0 ? (c.check ? '被将军 · 请应将' : '我方回合') : '对方思考中';
  return `<main class="chess"><div class="split">${heading('皇家战棋')}${button('exit', '认输')}</div>
    <div class="board">${c.pos.board
      .map((v, i) => {
        const type = Math.abs(v),
          id = c.decks[v < 0 ? 1 : 0][type - 1];
        const cls = [
          (i + Math.floor(i / 8)) % 2 ? 'dark' : 'light',
          v < 0 ? 'enemy' : 'friendly',
          i === c.selected ? 'picked' : '',
          c.moves.some((m) => m.from === c.selected && m.to === i) ? 'legal' : '',
          i === c.last?.to || i === c.last?.from ? 'last' : '',
        ].join(' ');
        return button(
          'square',
          v ? portrait(id, '', true) + '<b>' + pieces[type] + '</b>' : '',
          cls,
          i,
          'aria-label="' + String.fromCharCode(97 + (i % 8)) + (8 - Math.floor(i / 8)) + pieces[type] + '"',
        );
      })
      .join('')}</div>
    <div class="split"><b>${state}</b><small>第 ${c.ply + 1} 手 · 我方在下</small></div>
    ${c.promotion ? [5, 4, 3, 2].map((type) => button('promote', pieces[type], '', type)).join('') : ''}</main>`;
}
export function rewardDrops(r: BattleSettlementReport, store?: PlayerStore) {
  return Object.entries(r.rewards.drops).map(([id, n]) => '<div>'+UNITS[+id].name + ' ×' + n + (store ? shardTrack(store,+id) : '')+'</div>');
}
export function victoryPromotion(available: number) {
  return available ? `<aside class="promotion">
      <strong>✦ 军团可晋升 · ${available} 张上阵卡可强化</strong>
      ${button('forge-result','一键强化上阵卡','primary')}
      ${button('tab','查看卡组','review-deck','deck')}
    </aside>` : '';
}

export function settlement(r: BattleSettlementReport, ads: number, lesson = '', store?:PlayerStore, available = 0) {
  const drops = rewardDrops(r, store);
  const intel = rivalSettlement(r, store, r.victory ? 0 : available);
  const maxDmg = Math.max(1, ...r.damageStats.map((v) => v.damageDealt));
  return `<div class="outcome"><div class="outcome-scroll" tabindex="0" role="region" aria-label="对战结算">
    <div class="outcome-overview${r.rapidOffer && available ? ' double-offer' : ''}"><div class="outcome-summary">
    ${relic(r.victory ? 1 : FACTION_THEMES[r.playerFaction].shield)}
    <h2>${r.reason === '平局' ? '平局' : r.victory ? '胜利' : '落败'}　${r.crowns.join(' – ')}</h2>
    <p>${r.stageTitle} · ${r.reason} · ${formatTime(r.durationSec)}</p>
    ${r.sigils?`<p class="breach-score">夺印　我方 ${r.sigils[0]} 枚　·　敌方 ${r.sigils[1]} 枚</p>`:''}
    ${r.rallies ? `<p class="breach-score">冲锋旗　我方支援 ${r.rallies[0]} 次　·　敌方支援 ${r.rallies[1]} 次</p>` : ''}
    ${income(r.rewards)}</div>
    ${store && store.faction === r.playerFaction ? bondGuide(store,bondStage(r)) : ''}
    ${intel.html}
    ${lesson}
    ${r.victory ? victoryPromotion(available) : ''}
    ${r.rapidOffer ? `<aside class="pace-invite">
      <div><strong>试试疾速战役</strong><small>6.5 费开局 · 2 秒回 1 费</small></div>
      ${button('try-rapid', r.victory ? '疾速打下一关 ›' : '疾速重试 ›', '', r.rapidOffer)}
    </aside>` : ''}</div>
    <details><summary>碎片明细 (${drops.length})</summary><div class="drops-grid">${drops.join('')}</div></details>
    ${
      r.damageStats.length
        ? `<details ${intel.html || lesson || r.rapidOffer || available ? '' : 'open'} class="war-ledger"><summary>本局伤害统计</summary><table><thead><tr><th>单位</th><th>总伤害</th><th>攻城</th><th>承伤</th><th>击杀</th></tr></thead>
    <tbody>${r.damageStats
      .slice(0, 6)
      .map(
        (v) =>
          `<tr><th>${v.key === r.mvpKey ? '👑 ' : v.key === r.topTankKey ? '🛡 ' : ''}${v.name}</th><td><b>${v.damageDealt}</b>${bar(v.damageDealt / maxDmg, 'dmg-bar')}</td><td>${v.siegeDamage}</td><td>${v.damageTaken}</td><td>${v.kills}</td></tr>`,
      )
      .join('')}</tbody></table></details>`
        : ''
    }
    ${button('double', r.rewards.doubled ? '本局奖励已翻倍' : (r.bounty ? '▷ 看广告双倍常规奖励 · ' : '▷ 看广告双倍本局奖励 · ') + ads + '/10', 'green', '', disabled(r.rewards.doubled || ads >= 10))}
    </div>
    <div class="actions">${button('home', '返回大厅')}${button('again', intel.again || (r.rapidOffer ? (r.victory?'标准下一关':'标准重试') : r.victory && r.mode === 'campaign' ? '下一关' : '再来一局'), 'primary')}</div></div>`;
}

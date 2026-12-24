import { resultDispatch } from './Dispatch';
import { resultSpotlight } from './ResultSpotlight';
import { resultBondGuide } from './BondLineup';
import { FACTION_THEMES } from '../config/brand';
import { UNITS } from '../data/units';
import type { BattleSettlementReport } from '../types';
import { BANNER, type CombatSim } from '../engine/CombatSim';
import { bar, button, fullscreenButton, formatTime, portrait, relic } from './common';
import { ARENAS, stageArena } from '../data/arenas';
import { campaignIntel } from '../data/rivals';
import { rivalSettlement } from './Rivals';
import { skyline } from './Expedition';
import { income, milestoneBadge } from './Altar';
import type { PlayerStore } from '../state/PlayerStore';
import { shardTrack, unitCard } from './Lineup';

export function battleView(s: CombatSim, champion?:string) {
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
      ${button('exit', '认输')}<div class="map-label"><b id="arena-title">${s.arena.name}</b><small>${s.rapid?'疾速 · ':''}${s.sigils && s.mode!=='campaign'?'双桥夺印':s.hasBanners ? '冲锋旗试炼' : champion ?? s.title}</small></div>
      <div class="score">${relic(1)}<b id="crowns">0 – 0</b></div><strong id="timer">02:00</strong>${fullscreenButton()}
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
export function rewardDrops(r: BattleSettlementReport, store?: PlayerStore) {
  return Object.entries(r.rewards.drops).map(([id, n]) => '<div>'+UNITS[+id].name + ' ×' + n + (store ? shardTrack(store,+id) : '')+'</div>');
}
export function victoryPromotion(available: number) {
  return available ? `<aside class="promotion">
      <strong>✦ 核心阵容可晋升 · ${available} 张主力卡可强化</strong>
      ${button('forge-result','一键强化上阵卡','primary')}
      ${button('tab','查看卡组','review-deck','deck')}
    </aside>` : '';
}

export function onboardingVictory(r: BattleSettlementReport, store: PlayerStore) {
  // Rapid battles also carry the campaign mode in settlement reports.
  return r.victory && r.mode === 'campaign' && !r.rapid && r.playerFaction === store.faction &&
    r.stageNumber <= 2 && store.army.stage === r.stageNumber + 1;
}

function nextUp(stage: number, store: PlayerStore) {
  const enemy = campaignIntel(store, stage);
  const hook = enemy ? `迎战${UNITS[enemy.leader].name}率领的${enemy.name}` : '第 5 关迎战首领';
  return `<section class="next-up">
      <h3>第 ${stage} 关 · ${stageArena(stage).name}</h3><span>约 1 分钟</span>
      <p>${hook}</p>
      ${button('again', `⚔ 继续第 ${stage} 关 ›`, 'primary')}
    </section>`;
}

export function settlement(r: BattleSettlementReport, lesson = '', store?:PlayerStore, available = 0) {
  const next = store && onboardingVictory(r, store) ? nextUp(r.stageNumber + 1, store) : '';
  const drops = rewardDrops(r, store);
  const intel = rivalSettlement(r, store, r.victory ? 0 : available);
  // Preserve the first victory lesson and the staggered conversion prompts.
  const extra = store && store.faction === r.playerFaction && !lesson ? resultSpotlight(r) : '';
  const loadout = store && store.faction === r.playerFaction ? resultBondGuide(store,r) : '';
  // A full veteran loadout panel must not push defeat remedies behind the action bar.
  const remediesFirst = !!r.bounty || (!r.victory && r.mode === 'campaign' && r.stageNumber >= 3);
  const maxDmg = Math.max(1, ...r.damageStats.map((v) => v.damageDealt));
  return `<div class="outcome"><div class="outcome-scroll" tabindex="0" role="region" aria-label="对战结算">
    <div class="outcome-overview"><div class="outcome-summary">
    ${relic(r.victory ? 1 : FACTION_THEMES[r.playerFaction].shield)}
    <h2>${r.reason === '平局' ? '平局' : r.victory ? '胜利' : '落败'}　${r.crowns.join(' – ')}</h2>
    <p>${r.stageTitle} · ${r.reason} · ${formatTime(r.durationSec)}</p>
    ${r.sigils?`<p class="breach-score">夺印　我方 ${r.sigils[0]} 枚　·　敌方 ${r.sigils[1]} 枚</p>`:''}
    ${r.rallies ? `<p class="breach-score">冲锋旗　我方支援 ${r.rallies[0]} 次　·　敌方支援 ${r.rallies[1]} 次</p>` : ''}
    ${income(r.rewards)}${milestoneBadge(r.milestone)}</div>${next}
    ${lesson}
    ${remediesFirst ? intel.html : ''}
    ${loadout}
    ${remediesFirst ? '' : intel.html}
    ${r.victory ? victoryPromotion(available) : ''}</div>
    ${extra}
    ${store ? resultDispatch(r, store) : ''}
    <details><summary>碎片明细 (${drops.length})</summary><div class="drops-grid">${drops.join('')}</div></details>
    ${
      r.damageStats.length
        ? `<details ${intel.html || lesson || available ? '' : 'open'} class="war-ledger"><summary>本局伤害统计</summary><table><thead><tr><th>单位</th><th>总伤害</th><th>攻城</th><th>承伤</th><th>击杀</th></tr></thead>
    <tbody>${r.damageStats
      .slice(0, 6)
      .map(
        (v) =>
          `<tr><th>${v.key === r.mvpKey ? '👑 ' : v.key === r.topTankKey ? '🛡 ' : ''}${v.name}</th><td><b>${v.damageDealt}</b>${bar(v.damageDealt / maxDmg, 'dmg-bar')}</td><td>${v.siegeDamage}</td><td>${v.damageTaken}</td><td>${v.kills}</td></tr>`,
      )
      .join('')}</tbody></table></details>`
        : ''
    }
    </div>
    <div class="actions">${button('home', next ? '稍后再玩' : '返回大厅')}${r.mode==='arena'||r.mode==='practice'?`<span class="tactical-action">${button('reroll-next','↻ 换对手再战')}</span>`:''}${button('again', intel.again || (r.victory && r.mode === 'campaign' ? '下一关' : '再来一局'), 'primary')}</div></div>`;
}

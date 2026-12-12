import { ARENAS, arenaKey, ladderArena, stageArena, stageBand, type Arena } from '../data/arenas';
import { DAY2_RED_ID, DAY3_RED_ID, FACTION_STARTER_RED, UNITS, opposite } from '../data/units';
import { factionTitle } from '../engine/CombatSim';
import type { FactionId } from '../types';
import type { PlayerStore } from '../state/PlayerStore';
import { bar, button, disabled, heading, muteButton, portrait, relic } from './common';

export function hall(s: PlayerStore) {
  return `<main class="hall">
    <div class="panorama"></div><div class="edge"></div>
    <div class="corners"><i></i><i></i><i></i><i></i></div>
    ${muteButton(s)}
    <header class="wordmark">
      <div class="ornament"><i></i><b></b><i></i></div>
      <h1 data-text="艾泽拉斯战线">艾泽拉斯战线</h1>
      <p class="inscription">部落远征 · 联盟北伐</p>
    </header>
    <section class="choose">
      <p class="inscription">试玩版全 100 卡进去即全部解锁可选 · 49 阵营专属 + 2 中立双神随心组牌</p>
      <div class="choices">
        ${button(
          'choose-faction',
          `${relic(2)}<div><strong>为了部落</strong><small>全 51 卡全开可选 · 希尔瓦娜斯 / 巫妖王 / 伊利丹 三红齐聚</small></div><i class="chevron"></i>`,
          'choice horde',
          'horde',
        )}
        ${button(
          'choose-faction',
          `${relic(3)}<div><strong>为了联盟</strong><small>全 51 卡全开可选 · 海潮统帅·吉安娜 / 巫妖王 / 伊利丹 三红齐聚</small></div><i class="chevron"></i>`,
          'choice alliance',
          'alliance',
        )}
      </div>
      <small>双阵营进度独立保存，中立双神跨阵营共享，随时可一键切换</small>
    </section>
  </main>`;
}

export const mapArt = (map: Arena, faction: FactionId) =>
  `--board:var(--art-${arenaKey(map.id, faction)},var(--art-${arenaKey(ARENAS[0].id, faction)},none))`;
export function preview(i: number, faction: FactionId) {
  const a = ARENAS[i];
  return `${heading(a.name)}<small>${a.region} · 第 ${stageBand(i)} 关 · ${a.cups}+ 杯</small>
    <div class="preview-map" style="${mapArt(a, faction)}"></div>${button('launch', '在此练习', 'primary', 'practice')}`;
}
function redGiftBox(s: PlayerStore) {
  const d = s.data,
    f = s.faction,
    h = f === 'horde',
    starter = UNITS[FACTION_STARTER_RED[f]],
    other = opposite(f),
    otherRed = UNITS[FACTION_STARTER_RED[other]],
    otherOwned = d[other].cards[otherRed.id].owned;
  if (s.reds.every((u) => s.army.cards[u.id].owned)) {
    return `<section class="gift-box">${portrait(s.reds[0].id)}<div><small>每日王牌馈赠 · 三红已全开</small>
      <h3>${s.day.gift ? '今日补给已领取' : '红卡专属强化补给'}</h3>
      ${s.day.gift ? '<small>明日再来领取</small>' : button('gift', '选红卡 · 45 碎片 + 12 天赋点', 'primary')}</div></section>`;
  }
  if (d.loginDays <= 1) {
    return otherOwned
      ? `<section class="gift-box">${portrait(DAY2_RED_ID)}<div><small>三日王牌馈赠 · 首日双红卡已齐</small>
        <h3>明日解锁 · 巫妖王</h3><small>希尔瓦娜斯 & 吉安娜已入列 · 第3天解锁伊利丹</small></div></section>`
      : `<section class="gift-box">${portrait(starter.id)}<div><small>三日王牌馈赠 · 第 1 / 3 天</small>
        <h3>${starter.name} 已入列</h3>${button('other-red', '兼领' + (h ? '联盟【吉安娜】' : '部落【希尔瓦娜斯】'), 'primary')}</div></section>`;
  }
  if (d.loginDays === 2) {
    return !s.army.cards[DAY2_RED_ID].owned
      ? `<section class="gift-box">${portrait(DAY2_RED_ID)}<div><small>三日王牌馈赠 · 第 2 / 3 天</small>
        <h3>${UNITS[DAY2_RED_ID].name}</h3>${button('gift', '免费解锁巫妖王', 'primary', DAY2_RED_ID)}</div></section>`
      : `<section class="gift-box">${portrait(DAY3_RED_ID)}<div><small>三日王牌馈赠 · 第 2 天已解锁</small>
        <h3>明日解锁 · 伊利丹</h3><small>巫妖王已跨阵营入列 · 第3天解锁恶魔猎手</small></div></section>`;
  }
  if (d.loginDays === 3) {
    return !s.army.cards[DAY3_RED_ID].owned
      ? `<section class="gift-box">${portrait(DAY3_RED_ID)}<div><small>三日王牌馈赠 · 第 3 / 3 天</small>
        <h3>${UNITS[DAY3_RED_ID].name}</h3>${button('gift', '免费解锁伊利丹', 'primary', DAY3_RED_ID)}</div></section>`
      : `<section class="gift-box">${portrait(DAY3_RED_ID)}<div><small>三日王牌馈赠 · 四神全集结</small>
        <h3>四张红卡已全数解锁</h3><small>明日零点起每日领 45 碎片 + 12 天赋点</small></div></section>`;
  }
  return `<section class="gift-box">${portrait(s.reds[0].id)}<div><small>每日王牌馈赠</small>
    <h3>${s.day.gift ? '今日补给已领取' : '红卡专属补给'}</h3>
    ${s.day.gift ? '<small>明日再来领取</small>' : button('gift', '选红卡 · 45 碎片 + 12 天赋点', 'primary')}</div></section>`;
}
export function hub(s: PlayerStore, i: number) {
  const a = ARENAS[i],
    d = s.data,
    f = s.faction,
    army = s.army;
  const h = f === 'horde',
    campaign = stageArena(army.stage),
    ranked = ladderArena(army.rating);
  const next = ARENAS[ARENAS.indexOf(ranked) + 1];
  const ad = s.getDailyAdStatus();
  return `<section class="hub">
    <div class="arena-column">
      <div class="feature" style="${mapArt(a, f)}">
        <div class="paint"></div>
        <div class="scene-name"><small>第 ${i + 1} 竞技场　·　${a.cups}+ 杯</small>
        <h1>${a.name}</h1><span>${a.region}</span></div>
        ${portrait(h ? 136 : 244, 'champ left')}${portrait(h ? 244 : 136, 'champ right')}
        ${button('map', '‹', 'prev round', (i + 5) % 6, 'aria-label="上一个战场"')}
        ${button('map', '›', 'next round', (i + 1) % 6, 'aria-label="下一个战场"')}
        <div class="scene-actions">${button('preview', '全图预览', '', i)}${button('launch', '练习对决', 'green', 'practice')}</div>
      </div>
      <div class="thumbs">${ARENAS.map((map, j) => button('map', `<i style="${mapArt(map, f)}"></i><b>${map.name}</b><small>${map.cups} 杯</small>`, i === j ? 'chosen' : '', j)).join('')}</div>
      <div class="modes">
        ${button('launch', relic(s.theme.shield) + '<span>' + factionTitle(f) + '<small>第 ' + army.stage + ' 关 · ' + campaign.name + '</small></span>', 'primary', 'campaign')}
        ${button('launch', relic(1) + '<span>天梯竞技<small>' + army.rating + ' 杯 · ' + ranked.name + '</small></span>', 'ranked', 'arena')}
        ${button('launch', '<span class="chess-icon">♞</span><span>皇家战棋<small>8 × 8 · 人机对弈</small></span>', '', 'chess')}
      </div>
      <div class="ladder"><span>奖杯之路</span>${bar(next ? (army.rating - ranked.cups) / (next.cups - ranked.cups) : 1)}<small>${next ? '再赢 ' + (next.cups - army.rating) + ' 杯进入' + next.name : '已到达冰冠王座'}</small></div>
    </div>
    <aside class="supplies panel">
      ${heading('每日补给', '<small>零点刷新</small>')}
      ${redGiftBox(s)}
      <div class="supply"><h3>一支穿云箭 <b>× ${d.skyArrowCount}</b></h3>
        <p>每日免费 1 支已发放。每局限用 1 支，从主堡召集双路援军。</p>
        ${button('ad-arrow', s.day.arrow ? '今日补给已领' : '▷　看广告再领 1 支', '', 0, disabled(!ad.canClaimArrow))}</div>
      <div class="split"><b>今日激励</b><strong>${d.adsWatchedToday} / 10</strong></div>${bar(d.adsWatchedToday / 10)}
      ${button('tab', '<span>军需荣誉商店<small>' + (d.introMatches < 2 ? '前两战保底 220 点，任选金卡' : '指定兑换 · 金卡 220 点') + '</small></span> ›', 'store-link', 'honorShop')}
    </aside></section>`;
}

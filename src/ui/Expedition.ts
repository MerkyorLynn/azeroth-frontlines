import { bondGuide } from './BondLineup';
import { ARENAS, arenaKey, ladderArena, stageArena, stageBand, type Arena } from '../data/arenas';
import { DAY2_RED_ID, DAY3_RED_ID, FACTION_STARTER_RED, UNITS, opposite } from '../data/units';
import { ARROW_GUARD, BANNER, factionTitle } from '../engine/CombatSim';
import type { FactionId } from '../types';
import type { PlayerStore } from '../state/PlayerStore';
import { arenaRival, campaignIntel } from '../data/rivals';
import { bountyLauncher, rivalMode } from './Rivals';
import { talentLesson, paceControl } from './FirstBattle';
import { bar, button, disabled, heading, muteButton, galleryLink, relic } from './common';

export const skyline = (i: number) => './assets/ui/' + (i ? ARENAS[i].id : 'twin-bridges') + '.webp';

export function hall(s: PlayerStore) {
  const choose = (h: boolean) => {
    const side = h ? 'horde' : 'alliance';
    const leader = UNITS[FACTION_STARTER_RED[side]];
    const join = button(
      'choose-faction',
      `
      <span class="standard">${relic(h ? 2 : 3)}</span>
      <span class="allegiance"><strong>${h ? '部落' : '联盟'}</strong>
        <small>${h ? '希尔瓦娜斯' : '吉安娜'}</small></span>
      <span class="join">加入${h ? '部落' : '联盟'} <i></i></span>`,
      'choice ' + side,
      side,
      `aria-label="加入${h ? '部落' : '联盟'} · ${leader.name}"`,
    );
    const show = button('showcase', `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">
          ${h ? '<path d="M3 21 20 4M10 3q11-1 11 11L10 3ZM3 15l6 6M6 12l6 6M3 9l3-3m9 15 3-3"/>' :
            '<path d="M12 1v22M2 6l20 12M2 18 22 6M9 4l3 3 3-3M9 20l3-3 3 3M3 10l4-1-1-4m12 14-1-4 4-1M3 14l4 1-1 4M18 5l-1 4 4 1"/>'}
        </svg>${h ? '沉默射击 · 亡灵军团' : '暴风雪 · 水元素'} <i>▶</i>`, 'leader-skill', leader.id,
      `aria-label="预览${leader.name}的战斗技能"`);
    return `<div class="oath ${side}">${join}${show}</div>`;
  };
  return `<main class="hall">
    <div class="panorama"></div><div class="veil"></div>
    <div class="cinders" aria-hidden="true">${Array.from(
      { length: 28 },
      (_, i) =>
        `<i style="left:${(i * 37 + 3) % 100}%;bottom:${(i * 19) % 55}%;animation-delay:-${i * 0.57}s;--wind:${i % 2 ? 34 : -31}px"></i>`,
    ).join('')}</div>
    ${muteButton(s)}${galleryLink(s.commander.id)}
    <header class="wordmark">
      <div class="hall-star" aria-hidden="true"><i></i></div>
      <h1>艾泽拉斯战线</h1>
      <p>AZEROTH FRONTLINES</p>
    </header>
    <section class="choose" aria-label="选择阵营">
      <div class="choices">${choose(true)}${choose(false)}</div>
      <small>${s.unlockAll ? '试玩版 · ' + Object.keys(UNITS).length + ' 张卡牌全开放' : '双阵营进度独立保存'}<i></i>${s.canSwitch ? '可随时切换阵营' : '第 1 关结束后可切换阵营'}</small>
    </section>
  </main>`;
}

export const mapArt = (map: Arena, faction: FactionId) =>
  `--board:var(--art-${arenaKey(map.id, faction)},var(--art-${arenaKey(ARENAS[0].id, faction)},none))`;
export function preview(i: number, faction: FactionId, trial: boolean) {
  const a = ARENAS[i];
  return `${heading(a.name)}<small>${a.region} · 第 ${stageBand(i)} 关 · ${a.cups}+ 杯</small>
    <div class="preview-map" style="${mapArt(a, faction)}"></div>
    ${
      trial
        ? `<p>开局 ${BANNER.ready} 秒后，点击亮起的旗帜让该路地面部队冲锋。${BANNER.duration} 秒内直奔建筑，沿途不接战。过桥后支援将对该路守卫塔造成 ${BANNER.support} 点伤害。两路共用 ${BANNER.cooldown} 秒冷却。</p>
    <p>双桥夺印在第 22、64、100 秒开启。派地面兵抵达桥心，每方每轮限取一印，封锁同路敌方守卫塔 7 秒。灵泉回复 2 点圣水，战鼓呼叫援兵，霜环冰封同路敌军 1.6 秒。</p>
    ${button('launch', '双桥夺印', 'primary', 'practice')} ${button('banners-only', '冲锋旗试炼')} ${button('classic', '常规练习')}`
        : button('launch', '在此练习', 'primary', 'practice')
    }`;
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
    return `<section class="gift-box">${galleryLink(s.reds[0].id, true)}<div><small>每日赠礼</small>
      <h3>${s.day.gift ? '今日补给已领取' : '红卡强化'}</h3>
      ${s.day.gift ? '<small>明日再来领取</small>' : button('gift', '领 45 碎片和 12 天赋点', 'primary')}</div></section>`;
  }
  if (d.loginDays <= 1) {
    return otherOwned
      ? `<section class="gift-box">${galleryLink(DAY2_RED_ID, true)}<div><small>三日王牌馈赠 · 首日双红卡已齐</small>
        <h3>明日解锁 · 巫妖王</h3><small>希尔瓦娜斯 & 吉安娜已入列 · 第3天解锁伊利丹</small></div></section>`
      : `<section class="gift-box">${galleryLink(starter.id, true)}<div><small>三日王牌馈赠 · 第 1 / 3 天</small>
        <h3>${starter.name} 已入列</h3>${!s.canSwitch ? '<small>第 1 关结束后可领另一阵营红卡</small>' : button('other-red', '兼领' + (h ? '联盟【吉安娜】' : '部落【希尔瓦娜斯】'), 'primary')}</div></section>`;
  }
  if (d.loginDays === 2) {
    return !s.army.cards[DAY2_RED_ID].owned
      ? `<section class="gift-box">${galleryLink(DAY2_RED_ID, true)}<div><small>三日王牌馈赠 · 第 2 / 3 天</small>
        <h3>${UNITS[DAY2_RED_ID].name}</h3>${button('gift', '免费解锁巫妖王', 'primary', DAY2_RED_ID)}</div></section>`
      : `<section class="gift-box">${galleryLink(DAY3_RED_ID, true)}<div><small>三日王牌馈赠 · 第 2 天已解锁</small>
        <h3>明日解锁 · 伊利丹</h3><small>巫妖王已跨阵营入列 · 第3天解锁恶魔猎手</small></div></section>`;
  }
  if (d.loginDays === 3) {
    return !s.army.cards[DAY3_RED_ID].owned
      ? `<section class="gift-box">${galleryLink(DAY3_RED_ID, true)}<div><small>三日王牌馈赠 · 第 3 / 3 天</small>
        <h3>${UNITS[DAY3_RED_ID].name}</h3>${button('gift', '免费解锁伊利丹', 'primary', DAY3_RED_ID)}</div></section>`
      : `<section class="gift-box">${galleryLink(h ? 151 : 251, true)}<div><small>王牌馈赠 · 中立双神已集结</small>
        <h3>明日解锁 · 日怒王子与赤龙女皇</h3><small>第 4 天登录，两阵营各得一张新红卡</small></div></section>`;
  }
  return `<section class="gift-box">${galleryLink(s.reds[0].id, true)}<div><small>每日王牌馈赠</small>
    <h3>${s.day.gift ? '今日补给已领取' : '红卡专属补给'}</h3>
    ${s.day.gift ? '<small>明日再来领取</small>' : button('gift', '领 45 碎片和 12 天赋点', 'primary')}</div></section>`;
}
export function hub(s: PlayerStore, i: number, rapid = false) {
  const a = ARENAS[i],
    d = s.data,
    f = s.faction,
    army = s.army;
  const stage = s.introduced ? army.stage : 1;
  const campaign = stageArena(stage), intel = campaignIntel(s, stage),
    ranked = ladderArena(army.rating);
  const next = ARENAS[ARENAS.indexOf(ranked) + 1];
  const ad = s.getDailyAdStatus();
  return `${d.firstStep === 'talent' ? talentLesson(s) : ''}
    <section class="hub">
    <div class="arena-column">
      <div class="feature">
        <div class="paint"><img src="${skyline(i)}" alt=""><i aria-hidden="true" class="war-banner" style="background-image:var(--skin-${s.commander.id})"></i></div>
        ${galleryLink(s.commander.id)}
        <div class="scene-name">
          <small>竞技场　0${i + 1}　/　06</small>
          <h1>${a.name}</h1><span>${a.region}</span>
        </div>
        <div class="scene-actions ${s.unlockAll && stage===3 ? 'try-seals' : ''}">
          ${s.unlockAll && d.firstStep === 'paused' ? button('open-guide', '继续首战引导', 'secondary') : ''}
          ${s.unlockAll ? '<p>地面兵抢占桥心 · 夺取圣水、援兵或冰封</p>' : ''}
          ${button('launch', s.unlockAll ? (stage===3 ? '推荐挑战 · 双桥夺印　›' : '双桥夺印　›') : '练习对决　›', 'enter-arena', 'practice')}
          ${button('preview', '查看战场', 'scout', i)}
        </div>
      </div>
      <div class="net-entry">
        <button type="button" data-action="network" data-pvp="open"><span>⚔ 真人实时联机</span><small class="network-state">${typeof navigator!=='undefined' && navigator.onLine===false?'网络离线':'● 网络在线'}</small></button>
        <button type="button" data-action="network" data-value="match">快速匹配</button>
        <button type="button" data-action="network" data-value="create">好友开房</button>
      </div>
      <div class="thumbs" aria-label="切换战场">${ARENAS.map((map, j) =>
        button(
          'map',
          `<img src="${skyline(j)}" alt=""><b>${map.name.replace('古拉巴什丛林', '古拉巴什')}</b>`,
          i === j ? 'chosen' : '',
          j,
          `aria-pressed="${i === j}"`,
        ),
      ).join('')}</div>
      <div class="modes rival-modes">
        ${button('launch',
          rivalMode(factionTitle(f), '第 ' + stage + ' 关 · ' + campaign.name, relic(s.theme.shield), intel) +
          `<span class="march-cta">${stage<=2?'立即出征':'继续远征'} ›</span>`,
          s.stage2Ready ? 'primary stage2-gateway' : 'primary', 'campaign')}
        ${bondGuide(s, stage, intel)}
        ${button('launch', rivalMode('天梯竞技', army.rating + ' 杯 · ' + ranked.name, '', arenaRival(s)), 'ranked', 'arena')}
        ${bountyLauncher(s)}
      </div>
      ${s.unlockAll ? '<div class="campaign-pace">'+paceControl(rapid)+'<small>首领关固定标准</small></div>' : ''}
      <div class="ladder"><span>奖杯之路</span>${bar(next ? (army.rating - ranked.cups) / (next.cups - ranked.cups) : 1)}<small>${next ? '再赢 ' + (next.cups - army.rating) + ' 杯进入' + next.name : '已到达冰冠王座'}</small></div>
    </div>
    <aside class="supplies panel">
      ${heading('每日补给', '<small>零点刷新</small>')}
      ${redGiftBox(s)}
      <div class="supply"><h3>一支穿云箭 <b>× ${d.skyArrowCount}</b></h3>
        <p class="arrow-roll">${ARROW_GUARD[f].map(id=>UNITS[id].name).join(' · ')}</p>
        <p>四金驰援 · 每局一次 · 对塔伤害 25%<br>${s.unlockAll?'正常完赛送 1 支，可累计':'每日免费 1 支，每天限用 2 支'}</p>
        ${button('ad-arrow', s.day.arrow ? '今日补给已领' : '▷　看广告再领 1 支', '', 0, disabled(!ad.canClaimArrow))}</div>
      <div class="split"><b>今日激励</b><strong>${d.adsWatchedToday} / 10</strong></div>${bar(d.adsWatchedToday / 10)}
      ${button('tab', '<span>军需荣誉商店<small>' + (d.introMatches < 2 ? '前两战保底 220 点，任选金卡' : '指定兑换 · 金卡 220 点') + '</small></span> ›', 'store-link', 'honorShop')}
    </aside></section>`;
}

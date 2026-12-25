import { winterPill } from './WinterVeil';
import { dispatchEntry } from './Dispatch';
import { giftLabel, scout } from './Veteran';
import { bondGuide } from './BondLineup';
import { ARENAS, ladderArena, stageArena } from '../data/arenas';
import { DAY2_RED_ID, DAY3_RED_ID, FACTION_STARTER_RED, UNITS, opposite } from '../data/units';
import { ARROW_GUARD, factionTitle } from '../engine/CombatSim';
import type { PlayerStore } from '../state/PlayerStore';
import { campaignLaw, counterBrief, opponent } from '../data/rivals';
import { bountyLauncher } from './Rivals';
import { talentLesson, paceControl } from './FirstBattle';
import { button, heading, fullscreenButton, popoutButton, muteButton, galleryLink, relic } from './common';

export const skyline = (i: number) => './assets/ui/' + (i ? ARENAS[i].id : 'twin-bridges') + '.webp';

export function hall(s: PlayerStore) {
  const choose = (h: boolean) => {
    const side = h ? 'horde' : 'alliance';
    const leader = UNITS[FACTION_STARTER_RED[side]];
    const roster = s.data[side];
    const label = !s.data.factionChosen ? (h ? '加入部落' : '加入联盟')
      : roster.stage === 1 && !roster.matches ? '从第1关开始' : `继续第${roster.stage}关`;
    const join = button(
      'choose-faction',
      `
      <span class="standard">${relic(h ? 2 : 3)}</span>
      <span class="allegiance"><strong>${h ? '部落' : '联盟'}</strong>
        <small>${h ? '希尔瓦娜斯' : '吉安娜'}</small></span>
      <span class="join">${label} <i></i></span>`,
      'choice ' + side,
      side,
      `aria-label="${h ? '部落' : '联盟'} · ${leader.name} · ${label}"`,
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
    ${fullscreenButton()}${muteButton(s)}${galleryLink(s.commander.id)}${s.data.factionChosen ? winterPill() : ''}
    <header class="wordmark">
      <div class="hall-star" aria-hidden="true"><i></i></div>
      <h1>艾泽拉斯战线</h1>
      <p>AZEROTH FRONTLINES</p>
    </header>
    <section class="choose" aria-label="选择阵营">
      <div class="choices">${choose(true)}${choose(false)}</div>
      <small>${s.unlockAll && !s.data.factionChosen ? '试玩版 · ' + Object.keys(UNITS).length + ' 张卡牌全开放' : '双阵营进度独立保存'}<i></i>${s.canSwitch ? '可随时切换阵营' : '第 1 关结束后可切换阵营'}</small>
    </section>
  </main>`;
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
    const best=s.recommendedGiftRed();
    return `<section class="gift-box">${galleryLink(best, true)}<div><small>每日赠礼 · 推荐补给</small>
      <h3>${s.day.gift ? '今日补给已领取' : giftLabel(s,best)}</h3>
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
export const supplyUpdate = button('reload-update',
  '<strong>✦ 发现线上新版本</strong><small>当前进度已自动保存 · 点此无缝刷新 ›</small>', 'update-pill');

export function hub(s: PlayerStore, rapid = false, updateReady = false) {
  const { data: d, faction: f, army } = s;
  const stage = s.introduced ? army.stage : 1;
  const campaign = stageArena(stage);
  const foe = stage >= 3 ? opponent(s,'campaign',stage,opposite(f),0) : undefined;
  const intel = foe?.rival;
  const law = campaignLaw(stage);
  const warning = law ? intel?.warning.replace(law.name+' · ', '').replace(/^法则 · |章节统领警报 · (?=双红协同)/g, '') : intel?.warning;
  const ranked = ladderArena(army.rating), next = ARENAS[ARENAS.indexOf(ranked) + 1];
  const rankLabel = next ? '再赢 ' + (next.cups - army.rating) + ' 杯进入' + next.name : '已到达最高赛区';
  return `${d.firstStep === 'talent' ? talentLesson(s) : ''}
    <section class="hub">
    <div class="arena-column">
      <section class="feature" aria-label="主线远征">
        <div class="paint" aria-hidden="true"><img src="${skyline(ARENAS.indexOf(campaign))}" alt=""><i class="war-banner" style="background-image:var(--skin-${s.commander.id})"></i></div>
        ${galleryLink(s.commander.id)}
        <div class="expedition-title"><span>${relic(s.theme.shield)}${factionTitle(f)}</span>
          <h1>第 ${stage} 关 · ${campaign.name}</h1></div>
        ${intel && foe ? `<div class="rival-intel"><b>敌军情报</b> ${intel.name}${law ? ` <em class="law-tag" title="${law.description}">⚡ ${law.name}</em>` : ''}<small>${UNITS[intel.leader].name} · ${warning}</small>
          <span class="counter-line"><em class="counter-cue">${counterBrief(foe.deck)}</em>${button('matrix','克制表','intel-matrix')}</span></div>`
          : s.unlockAll && d.firstStep==='paused' ? button('open-guide','继续首战引导 ›','resume-guide')
          : `<p class="rally-tip">${stage===1?'前排先行，远程跟进掩护':'攻城兵擅长突破敌方城防'}</p>`}
        ${s.leapTarget ? button('veteran-leap','⚡ 老兵跨阵营直通令 · 第 '+s.leapTarget+' 关 ›','leap') : ''}
        <div class="campaign-actions">
          ${s.unlockAll ? '<div class="campaign-pace">'+paceControl(rapid)+'<small>首领关固定标准</small></div>' : ''}
          ${button('launch', '<span class="march-cta">'+(stage<=2?'立即出征':'继续远征')+' ›</span>',
            'primary' + (s.stage2Ready ? ' stage2-gateway' : ''), 'campaign', 'aria-label="第 '+stage+' 关 · '+campaign.name+'，'+(stage<=2?'立即出征':'继续远征')+'"')}
        </div>
      </section>
      ${bondGuide(s, stage, intel)}
      <div class="net-entry">
        <button type="button" data-action="network" data-pvp="open"><span>⚔ 真人实时联机</span><small class="network-state">${typeof navigator!=='undefined' && navigator.onLine===false?'网络离线':'● 网络在线'}</small></button>
        <button type="button" data-action="network" data-value="match">快速匹配</button>
        <button type="button" data-action="network" data-value="create">好友开房</button>
      </div>
      <div class="modes">
        ${button('sigils', '<span>双桥夺印<small>下一战 · '+scout(s,true)+'</small></span>', 'bridge-mode')}
        ${button('launch', '<span>天梯竞技 <em>'+army.rating+' 杯</em><small>下一战 · '+scout(s)+'<br>'+rankLabel+'</small></span>', 'ranked', 'arena')}
        ${bountyLauncher(s)}
      </div>
    </div>
    <aside class="supplies panel">
      ${heading('王牌与军需',popoutButton())}
      ${updateReady ? supplyUpdate : ''}
      ${dispatchEntry(s)}
      ${redGiftBox(s)}
      <div class="supply"><h3>一支穿云箭 <b>× ${d.skyArrowCount}</b></h3>
        <p class="arrow-roll">${ARROW_GUARD[f].map(id=>UNITS[id].name).join(' · ')}</p>
        <p>四金驰援 · 每局一次 · 对塔伤害 25%<br>${s.unlockAll?'每完赛一局自动补给 +1 支':'每日免费 1 支，每天限用 2 支'}</p></div>
      ${button('tab', '<span>军需荣誉商店<small>' + (d.introMatches < 2 ? '前两战保底 220 点，任选金卡' : '指定兑换 · 金卡 220 点') + '</small></span> ›', 'store-link', 'honorShop')}
    </aside></section>`;
}

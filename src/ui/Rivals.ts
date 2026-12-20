import { duty } from '../data/veteran';
import { callName, dutySeat } from './Veteran';
import { dailyBounty, TIERS, type Rival } from '../data/rivals';
import { UNITS } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';
import type { BattleSettlementReport } from '../types';
import { button, disabled, portrait } from './common';
import '../styles/rivals.css';

const leader = (r: Rival) => UNITS[r.leader].name;
const stars = (n: number) =>
  `<span class="bounty-stars" role="img" aria-label="已获得 ${n} 颗星">${'★'.repeat(n)}<span>${'☆'.repeat(TIERS.length - n)}</span></span>`;

function seal(r: Rival) {
  return `<span class="rival-seal" role="img" aria-label="${leader(r)}">${portrait(r.leader)}</span>`;
}

function remainingRewards(count: number) {
  return TIERS.slice(count).reduce((sum, tier) => ({
    red:sum.red+tier.red, cards:sum.cards+tier.cards, talents:sum.talents+tier.talents,
  }), {red:0,cards:0,talents:0});
}

export function bountyLauncher(s: PlayerStore) {
  const { stars: count, rule, date } = dailyBounty(s);
  const today=duty(date);
  const call=today.length===6?'周日六神集结'+(count?'':' · 额外诸神礼袋'):'今日值班 · '+callName(today[0]);
  const left = remainingRewards(count);
  const summary = TIERS[count]
    ? `红卡碎片 +${left.red} · 上阵碎片 +${left.cards} · 天赋 +${left.talents}`
    : '今日三阶悬赏已全通 · 明日零点轮换';
  return button('bounties', `<span class="bounty-copy">
    <strong>每日宿敌悬赏 ${stars(count)}</strong><small>${call} · ${rule.name}<br>${summary}</small>
  </span>`, 'bounty-launch');
}

type Schedule = ReturnType<typeof dailyBounty>;
function forecast(today: Schedule, rolled = false) {
  const next = rolled ? today : today.tomorrow;
  return `<div class="bounty-forecast">${seal(next.rival)}
    <span><b>${rolled ? '悬赏已轮换' : '明日零点轮换'}</b> <span>${next.rule.name} · ${leader(next.rival)}</span>
    <small>首通领红卡碎片与天赋补给</small></span></div>`;
}

export function bountyPanel(s: PlayerStore, selected?:number): string {
  const today = dailyBounty(s);
  const { rival, stars: count, rule } = today;
  const current = TIERS[count];
  const challenge = current
    ? `⚔️ 立即迎战 · ${current.name}阶 <span>首通领红卡碎片 +${current.red} · 天赋 +${current.talents}</span> ›`
    : '⚔️ 再次切磋 · 传说阶 ›';
  return `<article class="bounty-board">
    <div class="bounty-header"><h2>每日宿敌悬赏</h2>${stars(count)}</div>
    <section class="bounty-command">
      ${seal(rival)}
      <div><strong>${rule.name}</strong><p>${rule.description}</p>
        <span>${leader(rival)} · ${rival.name}</span><small>${rival.warning}</small>
      </div>
    </section>
    ${dutySeat(s,selected)}
    <section class="bounty-tiers" aria-label="选择悬赏难度">
      <p>${count === TIERS.length ? '今日悬赏已制服 · 重战不重复发放首通奖励' : '逐阶挑战 · 每阶每日可领一次首通奖励'}</p>
      <div class="bounty-row bounty-legend" aria-hidden="true"><span>难度</span><span>红卡碎片</span><span>上阵卡碎片</span><span>天赋点</span><span>状态</span></div>
      ${TIERS.map(({ name, red, cards, talents }, tier) => {
        const cleared = tier < count, locked = tier > count;
        const label = cleared ? '重战' : locked ? '未解锁' : '挑战';
        const note = cleared ? '已领取首通奖励' : locked ? '先通关' + TIERS[tier - 1].name : '可领取首通奖励';
        return button('bounty', `
          <strong>${name}</strong><span>${red}</span><span>${cards}</span><span>${talents}</span>
          <b>${label}${locked ? '' : ' ›'}</b>`,
          'bounty-row ' + (cleared ? 'bounty-cleared' : locked ? 'bounty-locked' : 'bounty-next'), tier,
          `${disabled(locked)} aria-label="${name} · ${label} · ${note}，红卡碎片 ${red}、上阵卡碎片 ${cards}、天赋点 ${talents}"`);
      }).join('')}
    </section>
    ${button('bounty', challenge, 'primary bounty-fight', Math.min(count, TIERS.length-1))}
    ${forecast(today)}
  </article>`;
}

export function offerRecovery(r?: BattleSettlementReport) {
  return !!r && !r.victory && r.reason !== '平局';
}

// Use the same checks on render and click, including when the daily rule rolls over.
export function bountyBridge(r: BattleSettlementReport, store: PlayerStore) {
  if (r.playerFaction !== store.faction || r.mode === 'bounty') return;
  const today = dailyBounty(store);
  const next = TIERS[today.stars];
  if (!next) return;
  if (r.bountyInvite && r.victory && r.mode === 'campaign' && r.stageNumber === 3 && !today.stars)
    return { action: 'result-bounty', today, next };
  if (offerRecovery(r) && (r.mode !== 'campaign' || r.stageNumber >= 3))
    return { action: 'rival-bounty', today, next };
}

function fallbackTip(r: BattleSettlementReport) {
  if (r.sigils) return '派地面部队抢占桥心。夺印后敌方同路守卫塔暂时停火，趁机跟上远程部队。';
  if (r.rallies) return '先在同一路集结前排和射手，靠近桥头时再举起冲锋旗。';
  if (r.mode === 'campaign' && r.stageNumber <= 2)
    return '先下前排吸引火力，再跟上射手和统帅。敌军压境时，点穿云箭召唤四金援军，不耗圣水。';
  if (r.mode === 'boss_raid') return '留足圣水等首领现身，前排接敌后用远程集火，趁另一路空虚派攻城兵推塔。';
  return '守卫塔前放下前排拦截，后排集中火力。守住后，补上攻城兵一起过桥。';
}

export function rivalSettlement(r: BattleSettlementReport, store?: PlayerStore, available=0) {
  const { rival, bounty } = r;
  const bridge = store && bountyBridge(r, store);
  if (bridge?.action === 'result-bounty') {
    const total = remainingRewards(0);
    const html = `<aside class="bounty-invite">
      <div><strong>✦ 每日宿敌悬赏 · ${bridge.today.rule.name}</strong>
        <small>今日三阶首通共可领</small>
        <span>红卡碎片 +${total.red} · 上阵碎片 +${total.cards} · 天赋 +${total.talents}</span>
      </div>
      ${button(bridge.action, '挑战先锋悬赏 ›', 'bounty-invite-start')}
    </aside>`;
    return { html, again: '继续第 4 关' };
  }
  const recovery = offerRecovery(r);
  const talent = recovery ? store?.affordableTalent : undefined;
  const unusedArrow = recovery && !r.usedSkyArrow && (store?.data.skyArrowCount ?? 0) > 0;
  const firstTalent = talent && store?.data.firstStep==='talent' &&
    r.mode==='campaign' && r.stageNumber===1 && talent.id===store.commander.id;
  const retry = r.mode === 'campaign' && r.stageNumber === 2;
  const advice = recovery ? `<div class="rival-advice">
    <div class="rival-advice-head">${rival ? seal(rival) : ''}<strong>破局建议 ${rival ? `<span>· ${rival.name}</span>` : ''}</strong></div>
    <p>${rival?.tip ?? fallbackTip(r)}</p>
    ${talent||available||bridge||unusedArrow?`<div class="rival-power">
      ${unusedArrow?`<span class="arrow-supply">🏹 存有 ${store!.data.skyArrowCount} 支穿云箭 · <span>危急时局内 0 费召四金救场</span></span>`:''}
      ${talent?`<span>可点亮 · ${talent.name}　余 ${store!.data.talentPoints} 点</span>`:''}
      ${available?`<span class="forge-copy">${available} 张上阵卡可升级</span>`:''}
      ${bridge?`<span class="bounty-supply">今日${bridge.next.name}悬赏 · 红卡碎片 +${bridge.next.red} · 天赋 +${bridge.next.talents}</span>`:''}
    </div>`:''}
    <div class="rival-links">
      ${talent?button(firstTalent?'guide-talents':'rival-talents',retry?'⚡ 去点亮天赋 ›':'去点亮天赋 ›','primary'):''}
      ${available?button('forge-result',retry?'🔨 一键强化':'一键强化','primary rival-forge'):''}
      ${bridge ? button(bridge.action, '⚔️ 悬赏补给 ›', !talent && !available ? 'primary' : '') : ''}
      ${button('rival-deck','调整卡组 ›')}
    </div>
  </div>` : '';
  if (!bounty) return { html: advice, again: '' };

  const { tier, reward, stars: count, rule } = bounty;
  const today = store && dailyBounty(store);
  const rolled = !!today && today.date !== bounty.date;
  const next = r.victory && reward && TIERS[tier + 1];
  const again = rolled ? '查看今日悬赏' : next ? '挑战' + next.name : '再战' + TIERS[tier].name;
  const status = count === TIERS.length ? '今日悬赏已制服' : '悬赏进度';
  const html = `<div class="bounty-result">
    <div class="bounty-earned"><strong>${rolled ? '本轮悬赏' : status}</strong> ${stars(count)}
      <small>${rule.name} · ${TIERS[tier].name}</small></div>
    ${reward ? `<p class="bounty-prize"><b>首通奖励已到账</b>
       <span>${UNITS[reward.redId].name}碎片 +${reward.red}</span>
       <span>${UNITS[reward.cardId].name}碎片 +${reward.cards}</span>
       <span>天赋点 +${reward.talents}</span></p>`
      : r.victory ? `<p>${rolled ? '本轮悬赏已结束' : '本阶首通奖励已领，重战不重复发放'}</p>` : ''}
    ${bounty.sundayBonus?`<p class="mastery">诸神集结礼袋 · ${UNITS[bounty.sundayBonus.redId].name}碎片 +30 · 天赋点 +6</p>`:''}
    ${advice}
    ${today ? forecast(today, rolled) : ''}
  </div>`;
  return { html, again };
}

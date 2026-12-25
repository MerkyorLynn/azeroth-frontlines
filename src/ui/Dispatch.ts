import { dailyBounty, TIERS } from '../data/rivals';
import { duty, honor } from '../data/veteran';
import { FACTION_STARTER_RED, opposite } from '../data/units';
import { CHAMPION_GHOSTS, championIndex } from '../data/champions';
import type { PlayerStore } from '../state/PlayerStore';
import type { BattleSettlementReport } from '../types';
import { callName } from './Veteran';
import { winterDispatchRow } from './WinterVeil';
import { button } from './common';

const otherName = (s: PlayerStore) => s.faction === 'horde' ? '联盟' : '部落';
export function dutyName(date: string) {
  const ids = duty(date);
  return ids.length > 1 ? '六神集结' : callName(ids[0]);
}

export function dispatchEntry(s: PlayerStore) {
  const date = s.bountyDate(), target = s.switchLeapTarget;
  const hint = duty(date).length > 1 ? '周日六神集结 · 自由点将领额外礼袋' :
    '今日值班：'+dutyName(date)+' · 切阵营/守擂一键直达';
  const dot = s.data.dispatchSeenDate !== date || !s.data.bounties[date];
  return button('dispatch', '<strong>📣 今日活动与双阵营</strong>'+
    (target ? '<em>可直通第 '+target+' 关</em>' : '')+'<small>'+hint+'</small>',
    'dispatch-entry'+(dot ? ' unread' : ''));
}

function switchCard(s: PlayerStore) {
  if (!s.canSwitch) return '';
  const other = opposite(s.faction), name = otherName(s), target = s.switchLeapTarget;
  const line = name+' · '+callName(FACTION_STARTER_RED[other])+' · 第 '+s.data[other].stage+' 关';
  return `<section><strong>${line}</strong>
    <small>${target ? '老兵特权 · 免打新兵关，自动配齐首发羁绊' : '55 张卡牌与 5 套羁绊 · 两阵营独立远征'}</small>
    ${target ? button('dispatch-switch-leap','⚡ 切换'+name+' · 直通第 '+target+' 关领首发羁绊 ›') :
      button('dispatch-switch','⇄ 切换'+name+'体验另一半 55 张牌 ›')}</section>`;
}

export const dispatchUpdate = button('reload-update', '✦ 新版本已上线 · 点此刷新领新关卡与活动（进度已保存） ›', 'update-pill');

export function dispatchPanel(s: PlayerStore, updateReady = false, fromResult = false) {
  const {date, stars, rule} = dailyBounty(s);
  const sunday = duty(date).length > 1, name = dutyName(date);
  const index = championIndex(date);
  const title = sunday ? '周日六神集结盛典 · 诸神礼袋开启' : '今日军情速报 · '+name+'值班';
  const reward = sunday ? (stars ? '已领' : '首通')+'红卡碎片+30 天赋+6' :
    (TIERS[stars] ? '下一阶 · '+TIERS[stars].name : '三阶已通 · 可再战传说阶');
  return `<header><h2>📣 ${title}</h2>
    <small>${s.data.loginDays > 1 ? honor(s).rank+' · 欢迎归队' : '欢迎加入远征，统帅！'}</small></header>
    ${updateReady ? dispatchUpdate : ''}
    <section><strong>${sunday ? '六神自由点将' : '今日值班 · '+name}　${rule.name}</strong>
      <small>${reward} · 借阵同步战力，不改原卡组</small>
      ${button('dispatch-duty',sunday ? '✦ 前往六神点将台 ›' : '⚡ 免费借阵 · 立即迎战 ›','primary',date)}</section>
    ${switchCard(s)}
    <section><strong>🏆 巅峰守擂台 · 今日冠军残影</strong>
      <small>${CHAMPION_GHOSTS[index].name} · 已破擂 ${s.clearedCount}/6</small>
      ${button('dispatch-champion','⚔ 零等待单挑今日守擂冠军（在线自动挂真人旗） ›')}</section>
    ${fromResult ? '' : winterDispatchRow()}
    ${button('dispatch-close','先去打主线')}`;
}

export function resultDispatch(r: BattleSettlementReport, s: PlayerStore) {
  if (r.mode !== 'campaign' || r.playerFaction !== s.faction) return '';
  const card = (text: string, actions: string) =>
    '<aside class="dispatch-strip"><strong>'+text+'</strong>'+actions+'</aside>';
  const stage = r.stageNumber;
  if (stage === 1 && r.reason !== '认输' && s.unlockAll)
    return card('✦ 已解锁双阵营（108 张牌）与今日六神值班活动',
      button('dispatch-switch','⇄ 切换'+otherName(s)+'尝鲜 55 张新牌')+button('dispatch','📣 看今日值班活动'));
  if (!r.victory || (stage !== 2 && stage < 5)) return '';
  const date = s.bountyDate(), stars = s.data.bounties[date] ?? 0;
  if (stage >= 20 && stars) {
    const pillars: string[] = [];
    if (s.canSwitchAndLeap)
      pillars.push(card(`⚡ ${otherName(s)}55 张新牌待开荒 · 共享当前 ${s.data.arenaPoints} 竞技点与天赋，直通第 ${s.switchLeapTarget} 关`,
        button('dispatch-switch-leap','切换'+otherName(s)+'并直通 ›')));
    if (!(s.data.championsCleared & (1 << championIndex(date))))
      pillars.push(card(`🏆 巅峰守擂台已破 ${s.clearedCount}/6 · 零等待单挑今日守擂冠军`,
        button('dispatch-champion','⚔ 挑战守擂冠军 ›')));
    if (stage >= 30 && s.army.rating < 450)
      pillars.push(card(`🏅 天梯竞技当前 ${s.army.rating} 杯 · 6 大赛区 1500 杯冰冠王座待征服`,
        button('launch','冲击天梯赛区 ›','','arena')));
    return pillars.length ? pillars[stage % pillars.length] : '';
  }
  if (stage >= 5 && s.canSwitchAndLeap && (stars || [6,8,10,12,15].includes(stage)))
    return card('⚡ 另一阵营已解锁老兵直通 · 免打新兵关直接进第 '+s.switchLeapTarget+' 关',
      button('dispatch-switch-leap','切换'+otherName(s)+'并直通 ›'));
  if (!stars) {
    const title = duty(date).length > 1 ? '周日六神集结 · 首通附赠 +30 红卡礼袋' :
      '今日值班'+dutyName(date)+(stage === 2 ? '开放满编借阵' : '军令未领');
    return card('✦ '+title, button('dispatch-duty',stage === 2 ? '⚡ 免费借阵打一局 ›' : '⚡ 一键借阵出击 ›','',date));
  }
  if (stage >= 5 && !(s.data.championsCleared & (1 << championIndex(date))))
    return card('🏆 联机厅今日守擂冠军待挑战 · 可边排真人边打',button('dispatch-champion','⚔ 挑战守擂冠军 ›'));
  return '';
}

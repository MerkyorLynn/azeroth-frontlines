import { FIRST_BOND_WINDOW } from '../data/bonds';
import { campaignIntel, type Rival } from '../data/rivals';
import { UNITS } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';
import type { BattleSettlementReport } from '../types';
import { button, disabled } from './common';
import { bondMedals } from './BondMedals';

import { bondPlan, choices } from '../state/DeckPlanner';
export { bondPlan } from '../state/DeckPlanner';

const cost = (deck: number[]) => (deck.reduce((n,id) => n + UNITS[id].elixirCost,0) / deck.length).toFixed(2);
const previous = new WeakMap<number[], { before: number[]; after: string }>();
function restorePoint(s: PlayerStore) {
  const mark = previous.get(s.deck);
  return mark?.after === s.deck.join() ? mark.before : undefined;
}

export function bondStage(r: BattleSettlementReport) {
  return r.mode === 'campaign' ? r.stageNumber + Number(r.victory) : 0;
}
export function allowedBond(stage: number, slot?: number) {
  if (!Number.isInteger(stage) || stage < 5 || stage > 12) return false;
  if (slot === undefined) return true;
  if (!Number.isInteger(slot) || slot < 0) return false;
  if (stage <= 8) return slot === stage - 5;
  if (stage <= 10) return slot < 4;
  return stage === 11 ? slot === 4 : slot < 5;
}

export function applyBond(s: PlayerStore, slot: number) {
  const plan = bondPlan(s,slot);
  const before = s.deck.slice();
  if (!plan || plan.join() === before.join() || !s.applyDeck(plan)) return false;
  previous.set(s.deck,{before, after:plan.join()});
  return true;
}
export function undoBond(s: PlayerStore) {
  const before = restorePoint(s);
  return !!before && s.applyDeck(before);
}
function undoButton(s: PlayerStore) {
  return restorePoint(s) ? button('bond-undo','撤销配卡','bond-back') : '';
}

function choice(s: PlayerStore, slot: number, mode: 'rack' | 'counter' | 'exam') {
  const b = choices(s)[slot], plan = bondPlan(s,slot);
  const active = b.ids.every(id => s.deck.includes(id));
  const full = active && b.bonus.some(id => s.deck.includes(id));
  const applied = !!plan && plan.join() === s.deck.join();
  const third = plan ? b.bonus.find(id => plan.includes(id)) : b.bonus[0];
  const ids = [...b.ids,...(third ? [third] : [])];
  const names = ids.map(id => UNITS[id].name).join(' · ');
  const medals = bondMedals(ids);
  const average = plan ? '均费 ' + cost(plan) : '尚未集齐';
  let label: string;
  if (mode === 'counter') {
    const prompt = !plan ? '尚未集齐【' + b.name + '】'
      : applied ? '✓ 【' + b.name + '】克制编队已就绪 · ' + average : '一键启用【' + b.name + '】羁绊 ›';
    label = '<strong>' + (applied ? '' : '✦ 第 ' + b.stage + ' 关克制推荐 · ') + prompt +
      '</strong>' + medals + '<small>敌情：' + b.foeTag + ' → ' + b.counterTip + (b.stage === 5 ? ' · 首次同场压制敌箭 ' + FIRST_BOND_WINDOW + ' 秒' : '') + '</small>' +
      (applied ? '<small class="bond-order">首张沉底，第二张跟同路。两人同场激活羁绊</small>' : '');
  } else if (mode === 'exam') {
    label = '<strong>' + (applied ? '✓ ' : '') + b.name + '</strong>' + medals + '<small>' + average + '</small>';
  } else {
    const status = full ? '三人已编入' : active ? '双人已编入' : '一键启用 ›';
    label = '<strong>' + b.name + '<em>' + average + '</em></strong><span>第 ' + b.stage + ' 关 · ' +
      b.foeTag + '</span>' + medals + '<small>' + b.effect + '</small>' +
      (plan ? '<b>' + status + '</b>' : '');
  }
  const equip = button('bond',label,'bond-choice' + (applied ? ' active' : ''),slot,
    'title="' + names + ' · ' + b.counterTip + '" aria-pressed="' + applied + '" ' + disabled(!plan || applied));
  if (mode !== 'rack') return equip;
  const inspect = button('art-open','✦ 赏画','bond-art-open',b.ids[0],
    'data-art-bond="' + b.name + '" aria-label="欣赏' + b.name + '英雄原画，打开' + UNITS[b.ids[0]].name + '"');
  return '<div class="bond-preset">' + equip + inspect + '</div>';
}

export function bondRack(s: PlayerStore) {
  const stage = s.introduced ? s.army.stage : 1;
  const recommended = choices(s).find(b => b.stage === stage);
  return '<section class="bond-rack" data-faction="' + s.faction + '">' +
    '<div class="bond-head"><strong>✦ 英雄羁绊 · 三人编队战技冷却 −15%</strong>' + undoButton(s) + '</div>' +
    (recommended ? '<div class="bond-intel">第 ' + stage + ' 关 · 推荐' + recommended.name + ' → ' +
      recommended.counterTip + '</div>' : '') +
    '<div class="bond-options">' + choices(s).map((_,i) => choice(s,i,'rack')).join('') + '</div></section>';
}

export function bondGuide(s: PlayerStore, stage: number, intel?: Rival) {
  if (!allowedBond(stage)) return '';
  const attrs = ' data-stage="' + stage + '" data-faction="' + s.faction + '"';
  const options = choices(s);
  const lesson = options.findIndex(b => b.stage === stage);
  if (lesson >= 0)
    return '<section class="bond-guide bond-counter"' + attrs + '>' +
      choice(s,lesson,'counter') + undoButton(s) + '</section>';
  const foe = intel ?? campaignIntel(s,stage);
  const warning = foe ? UNITS[foe.leader].name + ' · ' + foe.warning : '双红压阵';
  return '<section class="bond-guide bond-exam"' + attrs + '>' +
    '<div class="bond-head"><strong>🎓 第 ' + stage + (stage === 12 ? ' 关 · 六神终章试炼' : ' 关 · 双红毕业试炼') + '</strong>' + undoButton(s) + '</div>' +
    '<div class="bond-intel">敌情：' + warning + '</div>' +
    '<div class="bond-caption">' + (stage === 12 ? '五套' : '四套') + '羁绊自由选配' + (stage === 10 ? ' · 双方各一支穿云箭' : ' · 根据敌情选阵') + '</div>' +
    '<div class="bond-matrix">' + options.map((_,i) => allowedBond(stage,i) ? choice(s,i,'exam') : '').join('') + '</div></section>';
}

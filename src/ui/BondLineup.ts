import { BONDS } from '../data/bonds';
import { campaignIntel, type Rival } from '../data/rivals';
import { UNITS } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';
import type { BattleSettlementReport, FactionId } from '../types';
import { button, disabled } from './common';

// Combat indices are stable. The stage order of the two factions is different.
const roster = (f: FactionId) => BONDS.filter(b => b.faction === f).sort((a,b) => a.stage - b.stage);
const groups = { alliance: roster('alliance'), horde: roster('horde') };
const choices = (s: PlayerStore) => groups[s.faction];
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
  return Number.isInteger(stage) && stage >= 5 && stage <= 10 &&
    (slot === undefined || (Number.isInteger(slot) && slot >= 0 && slot <= 3 && (stage >= 9 || slot === stage - 5)));
}

export function bondPlan(s: PlayerStore, slot: number) {
  const b = choices(s)[slot];
  const owned = (id: number) => !!s.army.cards[id]?.owned;
  if (!b || !b.ids.every(owned) || !owned(s.commander.id)) return;
  // At the first boss, place the healer or charging warrior deep, then
  // bring the partner up at the bridge as the two meet.
  const [first,second] = b.stage === 5 ? [b.ids[1], b.ids[0]] : b.ids;
  const third = b.bonus.find(owned);
  // A cheap blocker and a ranged cover card in hand. At the wall trade
  // pierce for 135% magic. Both partners are ready from the opening draw.
  const fastWing = b.stage === 5 && s.faction === 'horde';
  const supports = fastWing ? [101,104,114,122,103,105,108]
    : s.faction === 'horde'
    ? [103, b.stage === 6 ? 115 : 105, 114, b.stage === 7 ? 122 : 150, 104, 108, 107, 101, 105]
    : [201, b.stage === 6 ? 207 : 206, 203, b.stage === 7 ? 247 : 246, 206, 207, 208, 201, 202];
  const pool = [...new Set([...supports, ...s.owned.filter(u => u.elixirCost <= 3).map(u => u.id)])]
    .filter(id => owned(id) && id !== third && !b.ids.includes(id));
  if (pool.length < (third ? 4 : 5)) return;
  if (fastWing) return [first, second, pool[0], pool[1], s.commander.id, pool[2], third ?? pool[4], pool[3]];
  return [first, second, pool[0], pool[1], pool[3], pool[2], third ?? pool[4], s.commander.id];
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
  const names = [...b.ids,...(third ? [third] : [])].map(id => UNITS[id].name).join(' · ');
  const line = [...b.ids,...(third ? [third] : [])].map(id =>
    '<span>' + UNITS[id].name + '</span>').join('');
  const average = plan ? '均费 ' + cost(plan) : '尚未集齐';
  let label: string;
  if (mode === 'counter') {
    const prompt = !plan ? '尚未集齐【' + b.name + '】'
      : applied ? '✓ 【' + b.name + '】克制编队已就绪 · ' + average : '一键启用【' + b.name + '】羁绊 ›';
    label = '<strong>' + (applied ? '' : '✦ 第 ' + b.stage + ' 关克制推荐 · ') + prompt +
      '</strong><small>敌情：' + b.foeTag + ' → ' + b.counterTip + '</small>' +
      (applied ? '<small class="bond-order">首张沉底，第二张跟同路。两人同场激活羁绊</small>' : '');
  } else if (mode === 'exam') {
    label = '<strong>' + (applied ? '✓ ' : '') + b.name + '</strong><small>' + average + '</small>';
  } else {
    const status = full ? '三人已编入' : active ? '双人已编入' : '一键启用 ›';
    label = '<strong>' + b.name + '<em>' + average + '</em></strong><span>第 ' + b.stage + ' 关 · ' +
      b.foeTag + '</span><small class="bond-roster">' + line + '</small><small>' + b.effect + '</small>' +
      (plan ? '<b>' + status + '</b>' : '');
  }
  return button('bond',label,'bond-choice' + (applied ? ' active' : ''),slot,
    'title="' + names + ' · ' + b.counterTip + '" aria-pressed="' + applied + '" ' + disabled(!plan || applied));
}

export function bondRack(s: PlayerStore) {
  const stage = s.introduced ? s.army.stage : 1;
  const recommended = allowedBond(stage) && stage <= 8 ? choices(s)[stage - 5] : undefined;
  return '<section class="bond-rack" data-faction="' + s.faction + '">' +
    '<div class="bond-head"><strong>✦ 英雄羁绊 · 三人编队战技冷却 −15%</strong>' + undoButton(s) + '</div>' +
    (recommended ? '<div class="bond-intel">第 ' + stage + ' 关 · 推荐' + recommended.name + ' → ' +
      recommended.counterTip + '</div>' : '') +
    '<div class="bond-options">' + choices(s).map((_,i) => choice(s,i,'rack')).join('') + '</div></section>';
}

export function bondGuide(s: PlayerStore, stage: number, intel?: Rival) {
  if (!allowedBond(stage)) return '';
  const attrs = ' data-stage="' + stage + '" data-faction="' + s.faction + '"';
  if (stage <= 8)
    return '<section class="bond-guide bond-counter"' + attrs + '>' +
      choice(s,stage - 5,'counter') + undoButton(s) + '</section>';
  const foe = intel ?? campaignIntel(s,stage);
  const warning = foe ? UNITS[foe.leader].name + ' · ' + foe.warning : '双红压阵';
  return '<section class="bond-guide bond-exam"' + attrs + '>' +
    '<div class="bond-head"><strong>🎓 第 ' + stage + ' 关 · 双红毕业试炼</strong>' + undoButton(s) + '</div>' +
    '<div class="bond-intel">敌情：' + warning + '</div>' +
    '<div class="bond-caption">四套羁绊自由选配' + (stage === 10 ? ' · 双方各一支穿云箭' : ' · 根据敌情选阵') + '</div>' +
    '<div class="bond-matrix">' + choices(s).map((_,i) => choice(s,i,'exam')).join('') + '</div></section>';
}

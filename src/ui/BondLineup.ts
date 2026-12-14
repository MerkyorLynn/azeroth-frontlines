import { BONDS } from '../data/bonds';
import { UNITS } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';
import { button, disabled } from './common';

const choices = (s: PlayerStore) => s.faction === 'alliance' ? BONDS.slice(0,3) : BONDS.slice(3);
const cost = (cards: number[]) => (cards.reduce((sum,id) => sum + UNITS[id].elixirCost,0) / 8).toFixed(2);
const previous = new WeakMap<number[], { before: number[]; after: string }>();
function restorePoint(s: PlayerStore) {
  const mark = previous.get(s.deck);
  return mark?.after === s.deck.join() ? mark.before : undefined;
}

export function bondPlan(s: PlayerStore, slot: number) {
  const bond = choices(s)[slot];
  const owned = (id:number) => !!s.army.cards[id]?.owned;
  if (!bond || !bond.ids.every(owned) || !owned(s.commander.id)) return;
  const third = bond.bonus.find(id => s.deck.includes(id) && owned(id)) ?? bond.bonus.find(owned);
  const [first,second] = bond.ids;
  const horde = s.faction === 'horde';
  // Keep cheap cover and the commander in the opening hand. The partner is the next draw.
  const supports = horde ? [103,104,114,122,108,107,101,105] : [204,206,203,247,207,208,201,202];
  const pool = [...new Set([...supports, ...s.owned.filter(u => u.elixirCost<=3).map(u=>u.id)])].filter(owned);
  if (pool.length < (third ? 4 : 5)) return;
  return [s.commander.id, pool[0], pool[1], first, second, pool[2], third ?? pool[4], pool[3]];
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
function choice(s: PlayerStore, slot: number, stage?: number) {
  const b = choices(s)[slot], plan = bondPlan(s,slot);
  const active = b.ids.every(id=>s.deck.includes(id));
  const full = active && b.bonus.some(id=>s.deck.includes(id));
  const flag = full ? '三人已编入' : active ? '双人已编入' : '';
  const applied = !!plan && plan.join() === s.deck.join();
  const hero = plan ? b.bonus.find(id=>plan.includes(id)) : b.bonus[0];
  const names = [...b.ids,...(hero ? [hero] : [])].map(id=>UNITS[id].name).join(' · ');
  const label = stage
    ? '<strong>✦ '+(applied ? b.name+'已编入' : '一键启用 · '+b.name+'羁绊 ›')+'</strong><small>第 '+stage+' 关 · '+b.effect+'</small>'
    : '<strong>✦ '+b.name+'<em>'+(plan ? '均费 '+cost(plan) : '尚未集齐')+'</em></strong><small>'+names+'</small><span>'+b.effect+'</span>'+
      (flag ? '<b>'+flag+'</b>' : '');
  return button('bond',label,'bond-choice'+(active?' active':''),slot,
    'title="'+names+'" aria-pressed="'+applied+'" '+disabled(!plan || applied));
}

export function bondRack(s: PlayerStore) {
  return '<section class="bond-rack"><div>✦ 英雄羁绊 · 三人编队战技冷却 −15%'+undoButton(s)+'</div><div class="bond-options">'+
    choices(s).map((_,i)=>choice(s,i)).join('')+'</div></section>';
}

export function bondGuide(s: PlayerStore, stage: number) {
  const slot = stage - 5;
  if (stage < 5 || stage > 7 || !bondPlan(s,slot)) return '';
  return '<div class="bond-guide">'+choice(s,slot,stage)+undoButton(s)+'</div>';
}

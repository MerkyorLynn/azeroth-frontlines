import { counterSlot } from '../data/veteran';
import { FIRST_BOND_WINDOW, formation } from '../data/bonds';
import { campaignIntel, type Rival } from '../data/rivals';
import { UNITS } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';
import type { BattleSettlementReport } from '../types';
import { button, disabled } from './common';
import { bondMedals } from './BondMedals';

import { bondPlan, choices, deckPlans } from '../state/DeckPlanner';
export { bondPlan } from '../state/DeckPlanner';

const cost = (deck: number[]) => (deck.reduce((n,id) => n + UNITS[id].elixirCost,0) / deck.length).toFixed(2);
const previous = new WeakMap<number[], { before: number[]; after: string; slot: number }>();
function restorePoint(s: PlayerStore) {
  const mark = previous.get(s.deck);
  return mark?.after === s.deck.join() ? mark.before : undefined;
}

export function bondStage(r: BattleSettlementReport, s?: PlayerStore) {
  if (r.mode === 'campaign') return r.stageNumber + Number(r.victory);
  return s?.pastIntro && (!formation(s.deck).size || restorePoint(s)) ? s.army.stage : 0;
}
export function allowedBond(stage: number, slot?: number) {
  if (!Number.isInteger(stage) || stage < 1) return false;
  if (slot === undefined) return true;
  if (!Number.isInteger(slot) || slot < 0) return false;
  if (stage < 5) return slot < 4;
  if (stage <= 8) return slot === stage - 5;
  if (stage <= 10) return slot < 4;
  return stage === 11 ? slot === 4 : slot < 5;
}

export function applyBond(s: PlayerStore, slot: number) {
  const plan = bondPlan(s,slot);
  const before = s.deck.slice();
  if (!plan || plan.join() === before.join() || !s.applyDeck(plan, slot)) return false;
  previous.set(s.deck,{before, after:plan.join(),slot:s.army.starterBond});
  if (s.army.stage <= 4 && slot < 4) {
    s.army.starterBond = slot;
    s.save();
  }
  return true;
}
export function undoBond(s: PlayerStore) {
  const before = restorePoint(s);
  const mark = previous.get(s.deck);
  if (!before || !mark || !s.applyDeck(before)) return false;
  s.army.starterBond = mark.slot;
  s.save();
  return true;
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
      '</strong>' + medals + '<small>敌情：' + b.foeTag + ' → ' + b.counterTip + (b.stage === 5 ? ' · 任意羁绊双核首次同场，压制敌方穿云箭 ' + FIRST_BOND_WINDOW + ' 秒' : '') + '</small>' +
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

type Surface = 'hub' | 'rack' | 'result';
function bondAlert(s: PlayerStore) {
  return s.pastIntro && !formation(s.deck).size
    ? '<div class="bond-alert"><b>⚠ 当前卡组未激活英雄羁绊</b><small>少享 +15% 属性与满编 −15% 冷却</small></div>' : '';
}
function prepare(s: PlayerStore, where: Surface, stage: number) {
  if (!s.pastIntro || s.data.firstStep === 'talent') return '';
  const missing = !formation(s.deck).size;
  if (where === 'result' && !missing && !restorePoint(s)) return '';
  const options = choices(s);
  const best = missing && (where === 'rack' || stage >= 9 && stage !== 11)
    ? deckPlans(s).find(p => p.bond && allowedBond(stage,options.indexOf(p.bond)) &&
        p.bond.bonus.some(id=>p.deck.includes(id)))?.bond : undefined;
  const slot = best ? options.indexOf(best) : -1;
  const count = s.upgradableInDeck;
  const items = [
    slot >= 0 ? button('bond-fit','一键启用 · '+choices(s)[slot].name,'bond-fit',slot) : '',
    count && where !== 'rack' ? button('bond-forge','🔨 一键强化上阵卡 ('+count+')','bond-forge') : '',
    s.affordableTalent ? button('bond-talent','⚡ 可点亮天赋 ›','bond-talent') : '',
  ].join('');
  return items ? '<div class="bond-tools">'+items+'</div>' : '';
}

export function bondRack(s: PlayerStore) {
  const stage = s.pastIntro ? s.army.stage : 1;
  const recommended = choices(s).find(b => b.stage === stage);
  return '<section class="bond-rack" data-faction="' + s.faction + '">' +
    bondAlert(s) + prepare(s,'rack',stage) +
    '<div class="bond-head"><strong>✦ 英雄羁绊 · 三人编队战技冷却 −15%</strong>' + undoButton(s) + '</div>' +
    (recommended ? '<div class="bond-intel">第 ' + stage + ' 关 · 推荐' + recommended.name + ' → ' +
      recommended.counterTip + '</div>' : '') +
    '<div class="bond-options">' + choices(s).map((_,i) => choice(s,i,'rack')).join('') + '</div></section>';
}

export function resultBondGuide(s: PlayerStore, r: BattleSettlementReport) {
  const lost = r.mode==='campaign' && r.stageNumber>=13 && !r.victory && r.reason!=='平局';
  return bondGuide(s,bondStage(r,s),lost ? r.rival ?? campaignIntel(s,r.stageNumber) : undefined,'result');
}

export function bondGuide(s: PlayerStore, stage: number, intel?: Rival, where: Surface = 'hub') {
  if (!allowedBond(stage) || (stage === 1 && !s.pastIntro)) return '';
  const alert = bondAlert(s), tools = prepare(s,where,stage);
  if (stage > 12 && where === 'result' && !intel && !alert && !restorePoint(s)) return '';
  if (stage === 1 && !alert && !restorePoint(s) && !tools) return '';
  const attrs = ' data-stage="' + stage + '" data-faction="' + s.faction + '"';
  const options = choices(s);
  if (stage < 5) {
    const slot = s.army.starterBond, b = options[slot];
    const third = b.bonus.find(id => s.deck.includes(id));
    const full = third && b.ids.every(id => s.deck.includes(id)) && s.deck.includes(s.commander.id);
    const medals = bondMedals([...b.ids,third || b.bonus[0]]);
    const name = b.name + ' × ' + s.commander.name.split('·').pop();
    const status = full ? '<strong>✓ '+name+' 已满编 · 均费 '+cost(s.deck)+'</strong>'
      : (alert || '<strong>主力未满编 · '+name+'</strong>') +
        button('bond','✦ 一键启用主力羁绊 · '+b.name+' ›','primary bond-choice restore-core',slot,disabled(!bondPlan(s,slot)));
    return '<section class="bond-guide starter-guide"'+attrs+'><div class="starter-state">'+status+
      '<div>'+medals+'<small>同路先后出战，双人同场觉醒</small></div></div>'+
      '<details><summary>切换羁绊</summary><div class="bond-options">'+
      options.slice(0,4).map((_,i)=>choice(s,i,'exam')).join('')+'</div></details>'+
      undoButton(s)+tools+'</section>';
  }
  const lesson = options.findIndex(b => b.stage === stage);
  if (lesson >= 0)
    return '<section class="bond-guide bond-counter"' + attrs + '>' +
      alert + choice(s,lesson,'counter') + undoButton(s) + tools + '</section>';
  // The full roster stays one tap away. Keep the recommendation and upgrades
  // beside the campaign without pushing matchmaking below the fold.
  if (where === 'hub') {
    const pool = options.map((_,i) => stage > 12 || allowedBond(stage,i) ? choice(s,i,'exam') : '').filter(Boolean);
    const slot=stage>=13 && intel ? counterSlot(intel.id) : -1;
    const bond=options[slot];
    const ready=bond && formation(s.deck).get(bond.ids[0])?.full;
    const chip=bond ? button('bond','✦ 当关针对推荐 · '+bond.name+(ready?' ✓':' ›'),'counter-chip',slot,
      disabled(!!ready || !bondPlan(s,slot))) : '';
    const title = stage > 12 ? '远征整备' : stage === 12 ? '六神终章试炼' : '双红毕业试炼';
    const info = stage === 10 ? '<div class="bond-caption">双方各一支穿云箭</div>' : '';
    return '<section class="bond-guide bond-exam"'+attrs+'>'+alert+tools+undoButton(s)+chip+
      '<details class="bond-library"><summary>'+title+' · 切换羁绊（'+pool.length+' 套）</summary>'+
      info+'<div class="bond-matrix">'+pool.join('')+'</div></details></section>';
  }
  if (stage > 12 && intel) {
    const slot=counterSlot(intel.id), b=options[slot];
    const ready=formation(s.deck).get(b.ids[0])?.full;
    const available=!!bondPlan(s,slot);
    const label=ready ? '✓ 已装备当关推荐【'+b.name+'】'
      : '✦ 当关针对推荐 · '+(available?'一键启用':'尚未集齐')+'【'+b.name+'】';
    const chip=button('bond',label,'counter-chip',slot,disabled(!!ready || !available));
    const pool=options.flatMap((_,i)=>ready && i===slot ? [] : [choice(s,i,'exam')]);
    return '<section class="bond-guide counter-retry"'+attrs+'>'+alert+chip+
      (ready?'<small>可一键强化、点亮天赋，或尝试下方备选流派</small>':'')+
      '<details class="bond-library"'+(ready || !available?' open':'')+'><summary>切换其他羁绊（'+pool.length+' 套）</summary>'+
      '<div class="bond-matrix">'+pool.join('')+'</div></details>'+undoButton(s)+'</section>';
  }
  if (stage > 12) return '<section class="bond-guide bond-exam"'+attrs+'>'+alert+
    '<div class="bond-head"><strong>✦ 远征整备 · 五套羁绊自由选配</strong>'+undoButton(s)+'</div>'+tools+
    '<div class="bond-matrix">'+options.map((_,i)=>choice(s,i,'exam')).join('')+'</div></section>';
  const foe = intel ?? campaignIntel(s,stage);
  const warning = foe ? UNITS[foe.leader].name + ' · ' + foe.warning : '双红压阵';
  return '<section class="bond-guide bond-exam"' + attrs + '>' +
    alert + tools + '<div class="bond-head"><strong>🎓 第 ' + stage + (stage === 12 ? ' 关 · 六神终章试炼' : ' 关 · 双红毕业试炼') + '</strong>' + undoButton(s) + '</div>' +
    '<div class="bond-intel">敌情：' + warning + '</div>' +
    '<div class="bond-caption">' + (stage === 12 ? '五套' : '四套') + '羁绊自由选配' + (stage === 10 ? ' · 双方各一支穿云箭' : ' · 根据敌情选阵') + '</div>' +
    '<div class="bond-matrix">' + options.map((_,i) => allowedBond(stage,i) ? choice(s,i,'exam') : '').join('') + '</div></section>';
}

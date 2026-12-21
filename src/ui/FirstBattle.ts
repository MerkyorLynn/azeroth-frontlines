import { dutyName } from './Dispatch';
import { art,skinButton } from './Epoch';
import { ARENAS } from '../data/arenas';
import { UNITS } from '../data/units';
import { lit, tree } from '../data/talents';
import type { PlayerStore } from '../state/PlayerStore';
import { choices } from '../state/DeckPlanner';
import { bondMedals } from './BondMedals';
import { button, factionButtons, relic } from './common';
import { unitCard } from './Lineup';

export function paceControl(rapid: boolean) {
  return button('pace', '<i></i><b>' + (rapid?'疾速':'标准') + '战役</b><span>' +
    (rapid?'6.5 费起 · 2 秒回 1 费':'5 费起 · 2.4 秒回 1 费') + '</span>', 'pace-toggle','',
    'aria-label="疾速战役" aria-pressed="'+rapid+'" title="切换战役节奏，首领关保持标准"');
}
export function starterPreview(s: PlayerStore) {
  const slot = s.army.starterBond, bonds = choices(s).slice(0,4), b = bonds[slot];
  const deck = s.recommendedDeck();
  const cost = deck.reduce((sum, id) => sum + UNITS[id].elixirCost, 0) / deck.length;
  const tabs = bonds.map((v,i) => button('starter-bond',v.name,'starter-option',i,
    'aria-pressed="'+(slot===i)+'"'+(s.army.starterBondGranted ? ' disabled' : ''))).join('');
  return `<div class="starter-label"><b>选择本命羁绊</b><span>均费 ${cost.toFixed(2)}</span></div>
    <nav class="starter-tabs" aria-label="首战羁绊">${tabs}</nav>
    <div class="starter-faces" aria-live="polite">${bondMedals([...b.ids,b.bonus[0]])}
      <small>${b.effect} · 满编冷却 −15%</small></div>
    <div class="brief-cards">${deck.map((id,i) =>
      `<div class="deal" style="--i:${i}">${unitCard(s,id,'display')}</div>`).join('')}</div>`;
}

export function briefing(s: PlayerStore, receipt = '', rapid = false) {
  const step = s.data.firstStep;
  const red = step === 'red',
    ready = step === 'ready';
  const current = red ? 0 : ready ? 2 : 1;
  const side = s.faction,
    hero = s.commander;
  const gift = s.unlockAll && !s.day.gift;
  const deck = ready ? s.deck : s.recommendedDeck();
  const cost = deck.reduce((sum, id) => sum + UNITS[id].elixirCost, 0) / deck.length;
  const troops = deck.map((id) => UNITS[id]);
  const cards = (ids: number[]) =>
    ids.map((id, i) => `<div class="deal" style="--i:${i}">${unitCard(s, id, 'display')}</div>`).join('');
  const steps = ['领取红卡', '一键配卡', '开战']
    .map(
      (label, i) =>
        `<li ${i === current ? 'aria-current="step"' : ''} class="${i < current ? 'passed' : ''}"><i>${i < current ? '✓' : i + 1}</i>${label}</li>`,
    )
    .join('');
  const title = ready ? ARENAS[0].name : '双桥推进';
  const cta = ready ? '立即开战' : '一键配置最优卡组';
  const ability = side === 'horde' ? '召唤亡灵军团，沉默射击掩护过桥。' : '召唤水元素，三重暴风雪冰封敌军。';
  if (red) {
    return `<main class="briefing muster ${side}" aria-labelledby="order-title">
      <div class="brief-art" aria-hidden="true"></div>
      <div class="muster-portrait" data-epoch-stage="${hero.id}" style="background-image:url('${art(hero.id,s.data.origins.includes(hero.id))}')" aria-hidden="true"></div>
      <header><div class="brief-switch">${s.unlockAll ? factionButtons(s) : ''}</div>${button('skip-guide','跳过引导','brief-skip')}</header>
      <section class="muster-body">
        <div class="muster-leader">
          <small>${s.theme.name} · 第一关　/　${ARENAS[0].name}</small>
          <h1 id="order-title" tabindex="-1">${hero.name}</h1>
          ${button('art-open','查看原画','muster-art',hero.id)}${skinButton(hero.id,s.data.origins.includes(hero.id))}
          <p>${ability}</p>
        </div>
        <section class="muster-deck" aria-label="首战推荐卡组">
          ${starterPreview(s)}
        </section>
        <div class="muster-go">
          ${s.unlockAll ? '<span class="dispatch-intro">双阵营 108 牌随时可 ⇄ 切换 · 今日值班'+dutyName(s.bountyDate())+'可免费借阵</span>' : ''}
          ${s.unlockAll ? paceControl(rapid) : ''}
          <div class="muster-reward">${gift || (!s.unlockAll && !s.army.starterBondGranted) ? '统帅 +45 · 天赋 +12' : '统帅已入列'}${s.army.starterBondGranted ? '' : ' · 羁绊三人各 +15 碎片'}</div>
          ${button(s.unlockAll ? 'guide-sortie':'guide-red',(s.unlockAll?'领取统帅与羁绊，立即出征':'领取统帅与羁绊')+'<i aria-hidden="true"></i>','brief-primary',hero.id)}
          ${s.unlockAll ? '<div class="muster-choice"><span>出征将换上这 8 张牌</span>'+button('guide-red',gift?'分步领取与配牌':'分步配牌','muster-step')+'</div>' : ''}
        </div>
      </section>
    </main>`;
  }
  return `<main class="briefing brief-${step} ${side}" aria-labelledby="order-title">
    <div class="brief-art" aria-hidden="true"></div>
    ${red ? `<div class="oath-painting" aria-hidden="true" style="background-image:url('${art(hero.id,s.data.origins.includes(hero.id))}')"></div>` : ''}
    <header>${s.unlockAll ? '<div class="brief-switch">' + factionButtons(s) + '</div>' : `<div>${relic(s.theme.shield)}${s.theme.name} · 首战</div>`}
      <ol aria-label="备战进度">${steps}</ol>
      ${button('skip-guide', '跳过引导', 'brief-skip')}</header>
    <section class="orders">
      <div class="order-title">
        <small>${ready ? '战役 · 第 1 关' : '推荐卡组 · 平均 ' + cost.toFixed(1) + ' 圣水'}</small>
        <h1 id="order-title" tabindex="-1">${title}</h1>
        ${ready && s.unlockAll ? paceControl(rapid) : '<p>'+(ready ? '点选手牌，再点己方桥头部署部队。' : '首排四张先上手，后排依次补入。')+'</p>'}
      </div>
      <div class="brief-cards">${cards(ready ? deck.slice(0,4) : deck)}</div>
      <div class="orders-foot">
        ${ready
              ? `<p><b>${troops[0].name}</b>先行，<b>${troops[1].name}</b>跟进。<br>攒满 ${hero.elixirCost} 点圣水，再派<b>${hero.name}</b>压阵。</p>`
              : `<p role="status"><b>${receipt || hero.name + '已入列'}</b><br>配置后替换当前八张牌</p>`
        }
        ${button(ready ? 'guide-fight' : 'guide-deck', cta + '<i aria-hidden="true"></i>', 'brief-primary')}
      </div>
    </section>
  </main>`;
}

export const firstNode = (s: PlayerStore) =>
  tree(s.commander.id).find((n) => n.tier === 1 && !lit(s.mask(s.commander.id), n.index));

export function talentLesson(s: PlayerStore, activated = '') {
  const hero = s.commander, node = firstNode(s);
  const canLearn = !activated && node && s.data.talentPoints >= node.cost;
  return `<section class="first-lesson command-lesson" aria-live="polite">
    <b>第 2 关战前整备 · ${hero.name.split('·').pop()} × ${choices(s)[s.army.starterBond].name}</b>
    ${activated ? `<strong>✓ 已激活 · ${activated}</strong>` :
      canLearn ? button('quick-talent', '⚡ 点亮'+node.name+'（−'+node.cost+'点）','primary',node.index) :
      '<span>专精强化统帅，星图强化全军与塔</span>'}
    ${button('guide-talents','天赋树深研 ›','study-tree')}
  </section>`;
}

import { art,skinButton } from './Epoch';
import { ARENAS } from '../data/arenas';
import { UNITS } from '../data/units';
import { lit, tree } from '../data/talents';
import type { PlayerStore } from '../state/PlayerStore';
import { button, factionButtons, relic } from './common';
import { unitCard } from './Lineup';

export function paceControl(rapid: boolean) {
  return button('pace', '<i></i><b>' + (rapid?'疾速':'标准') + '战役</b><span>' +
    (rapid?'6.5 费起 · 2 秒回 1 费':'5 费起 · 2.4 秒回 1 费') + '</span>', 'pace-toggle','',
    'aria-label="疾速战役" aria-pressed="'+rapid+'" title="切换战役节奏，首领关保持标准"');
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
  const title = red ? hero.name : ready ? ARENAS[0].name : '双桥推进';
  const cta = red
    ? gift
      ? '领取红卡补给'
      : s.army.cards[hero.id].owned
        ? '查看推荐卡组'
        : '领取红卡'
    : ready
      ? '立即开战'
      : '一键配置最优卡组';
  const ability = side === 'horde' ? '召唤亡灵军团，沉默射击掩护过桥。' : '召唤水元素，三重暴风雪冰封敌军。';
  if (red && s.unlockAll) {
    return `<main class="briefing muster ${side}" aria-labelledby="order-title">
      <div class="brief-art" aria-hidden="true"></div>
      <div class="muster-portrait" data-epoch-stage="${hero.id}" style="background-image:url('${art(hero.id,s.data.origins.includes(hero.id))}')" aria-hidden="true"></div>
      <header><div class="brief-switch">${factionButtons(s)}</div>${button('skip-guide','跳过引导','brief-skip')}</header>
      <section class="muster-body">
        <div class="muster-leader">
          <small>${s.theme.name} · 第一关　/　${ARENAS[0].name}</small>
          <h1 id="order-title" tabindex="-1">${hero.name}</h1>
          ${button('art-open','查看原画','muster-art',hero.id)}${skinButton(hero.id,s.data.origins.includes(hero.id))}
          <p>${ability}</p>
        </div>
        <section class="muster-deck" aria-label="首战推荐卡组">
          <div><b>双统帅 · 第五张摸入巫妖王</b><span>均费 ${cost.toFixed(1)}</span></div>
          <div class="brief-cards">${cards(deck)}</div>
        </section>
        <div class="muster-go">
          ${paceControl(rapid)}
          <div class="muster-reward">${gift?'今日红卡补给　<b>碎片 +45</b>　<b>天赋点 +12</b>':'今日补给已领取'}</div>
          ${button('guide-sortie',(gift?'领取统帅':'统帅就绪')+'，立即出征<i aria-hidden="true"></i>','brief-primary',hero.id)}
          <div class="muster-choice"><span>出征将换上这 8 张牌</span>${button('guide-red',gift?'分步领取与配牌':'分步配牌','muster-step')}</div>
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
        <small>${red ? s.theme.name + '专属 · 神话红卡' : ready ? '战役 · 第 1 关' : '推荐卡组 · 平均 ' + cost.toFixed(1) + ' 圣水'}</small>
        <h1 id="order-title" tabindex="-1">${title}</h1>
        ${ready && s.unlockAll ? paceControl(rapid) : '<p>'+(red ? ability : ready ? '点选手牌，再点己方桥头部署部队。' : '首排四张先上手，后排依次补入。')+'</p>'}
      </div>
      <div class="brief-cards">${red ? button('art-open', cards([hero.id]) + '<span aria-hidden="true"></span>', 'art-browse', hero.id, 'aria-label="查看' + hero.name + '原画"') : cards(ready ? deck.slice(0, 4) : deck)}</div>
      <div class="orders-foot">
        ${
          red
            ? gift
              ? `<div class="brief-gift"><b>专属碎片 <strong>+45</strong></b><b>天赋点 <strong>+12</strong></b></div>
        <p>试玩已开放全卡，领取将使用今日红卡补给。</p>`
              : `<p>${s.unlockAll ? '红卡已入列 · 今日补给已领取' : s.army.cards[hero.id].owned ? '专属红卡已入列' : '首日赠送，加入你的军团。'}</p>`
            : ready
              ? `<p><b>${troops[0].name}</b>先行，<b>${troops[1].name}</b>跟进。<br>攒满 ${hero.elixirCost} 点圣水，再派<b>${hero.name}</b>压阵。</p>`
              : `<p role="status"><b>${receipt || hero.name + '已入列'}</b><br>配置后替换当前八张牌</p>`
        }
        ${button(red ? 'guide-red' : ready ? 'guide-fight' : 'guide-deck', cta + '<i aria-hidden="true"></i>', 'brief-primary')}
      </div>
    </section>
  </main>`;
}

export const firstNode = (s: PlayerStore) =>
  tree(s.commander.id).find((n) => n.tier === 1 && !lit(s.mask(s.commander.id), n.index));

export function talentLesson(s: PlayerStore) {
  const hero = s.commander;
  const node = firstNode(s);
  const canLearn = node && s.data.talentPoints >= node.cost;
  return `<section class="first-lesson">
    ${relic(4)}<div><b>首战结束 · ${s.unlockAll ? '点亮你的第一个天赋' : '阵营切换已开放'}</b>
    <p>单卡专精只强化这张牌，统帅星图强化本阵营全军和防御塔。</p>
    ${canLearn ? `<p>${hero.name} · <strong>${node.name}</strong>　${node.desc}　消耗 ${node.cost} 点</p>` : ''}</div>
    ${button('guide-talents', canLearn ? '去点亮天赋' : '查看天赋树', 'primary')}
  </section>`;
}

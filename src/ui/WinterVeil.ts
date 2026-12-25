import { isWinterEquipped, isWinterGiftSeen, myths, winterTitles } from './Epoch';
import { button } from './common';

const guests = [
  [136, '希尔瓦娜斯'], [244, '吉安娜'], [251, '阿莱克丝塔萨'],
  [144, '阿尔萨斯'], [145, '伊利丹'], [151, '凯尔萨斯'],
] as const;

export function winterPill() {
  return button('winter-gift', '❄ 冬幕赠礼', 'winter-pill' + (isWinterGiftSeen() ? '' : ' unread'));
}

export function winterDispatchRow() {
  return button('winter-gift',
    '<strong>❄ 冬幕赠礼 · 六神全新立绘免费领</strong><small><span>赏画 / </span>一键换装 ›</small>',
    'winter-dispatch' + (isWinterGiftSeen() ? '' : ' unread'));
}

export function winterToggleLabel() {
  return myths.every(isWinterEquipped) ? '恢复默认立绘' : '一键全员换装冬幕卡面';
}

export function winterGift() {
  const cards = guests.map(([id, name]) => button('winter-open',
    `<img src="./assets/winter/${id}-card.webp?v=59" width="512" height="768" alt="">
     <span><b>${name}</b><small>${winterTitles[id]}</small></span>`,
    'winter-card', id)).join('');
  return `<header>
    <h2>✦ 冬幕雪夜彩蛋<i> · </i>六神统帅全新重绘典藏</h2>
    <p>艾泽拉斯冬幕节快乐！六神统帅全新原著重绘冬幕立绘已向所有统帅免费开放，支持 Live2D 赏画与一键换装出战。</p>
  </header>
  <div class="winter-guests">${cards}</div>
  <footer>
    ${button('winter-open', '✦ 拆封赏画 · 希尔瓦娜斯 永歌冬幕 ›', 'winter-unseal', 136)}
    ${button('winter-equip-all', winterToggleLabel(), 'winter-all')}
  </footer>`;
}

import { masteryBadge } from './Veteran';
import { BONDS } from '../data/bonds';
import { bondPortrait } from './BondArt';
import { bondRack } from './BondLineup';
import { CARD_PRICE, SHARD_PRICE, TALENT_PRICE, MAX_LEVEL, shardCost } from '../data/economy';
import {
  ATTACK_TYPE_META,
  ARMOR_TYPE_META,
  WARCRAFT_COUNTER_MATRIX,
  formatUnitCombatBadge,
} from '../data/counterMatrix';
import { art, hasOrigin, isWinterEquipped, skinButton, skinLabel } from './Epoch';
import type { fieldGuide as guideFor } from '../data/fieldGuide';
import { UNITS, rarityNames, labels, redUnlockDay, isPost, opposite } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';
import type { WarcraftArmorType, WarcraftAttackType } from '../types';
import { button, disabled, energy, galleryLink, heading, portrait } from './common';

const armors: WarcraftArmorType[] = ['light', 'medium', 'heavy', 'fort'];
const attacks: WarcraftAttackType[] = ['normal', 'pierce', 'magic', 'siege'];
const badge = (id: number) => formatUnitCombatBadge(UNITS[id].armorType, UNITS[id].attackType);
const counterTable = `<aside class="panel matrix">
  ${heading('魔兽护甲与陆空克制军略图')}
  <table><thead><tr><th>攻 / 防</th>${armors.map((a) => `<th>${ARMOR_TYPE_META[a].short}${ARMOR_TYPE_META[a].icon}</th>`).join('')}</tr></thead>
  <tbody>${attacks
    .map(
      (a) =>
        `<tr><th>${ATTACK_TYPE_META[a].short}${ATTACK_TYPE_META[a].icon}</th>${armors
          .map((b) => {
            const v = WARCRAFT_COUNTER_MATRIX[a][b];
            return `<td class="${v > 1 ? 'up' : v < 1 ? 'down' : ''}">${Math.round(100 * v)}%</td>`;
          })
          .join('')}</tr>`,
    )
    .join('')}</tbody></table>
  <small>攻城破城防 · 魔法克重甲 · 穿刺克轻甲 · 普通克中甲</small><p>飞行越河，地面近战无法对空。远程和法师可拦截空军。唯攻建筑的单位会绕过守军。</p></aside>`;

export function shardTrack(s:PlayerStore,id:number){
  const c=s.army.cards[id];
  if(!c?.owned)return '';
  if(c.level===MAX_LEVEL)return '<span class="shard-track full">'+masteryBadge(s,id,true)+'</span>';
  const cost=shardCost(c.level,UNITS[id].rarity), ready=cost>0&&c.shards>=cost;
  const label=cost?c.shards+' / '+cost:'♛ 满级';
  return `<span class="shard-track ${!cost?'full':ready?'ready':''}" style="--fill:${cost?Math.min(1,c.shards/cost):1}" aria-label="${ready?'可升级，':''}${label}" title="${ready?'可升级 · ':''}${label}">${ready?'<b>▲</b>':''}${label}</span>`;
}
type CardUse = 'display' | 'detail' | 'shop' | { action: 'swap' | 'card'; slot: number };

export function unitCard(s: PlayerStore, id: number, use: CardUse = 'detail') {
  const u = UNITS[id],
    c = s.army.cards[id],
    st = s.stats(id),
    atk = Math.round(st.finalAtk),
    hp = Math.round(st.finalHp),
    role = isPost(id) ? '阵地' : (u.isNeutral ? '中立' : '') + labels[u.archetype].split(' ')[1],
    redHint = u.rarity === 5 && !c.owned ? (redUnlockDay(id) === 1 ? '选阵营赠送' : `第${redUnlockDay(id)}天解锁`) : '',
    subtitle =
      !c.owned && use === 'shop'
        ? redHint || '🏆 ' + CARD_PRICE[u.rarity]
        : role + ' · ' + (c.owned ? 'Lv.' + c.level : redHint || '未拥有'),
    { action, slot } = typeof use === 'string' ? { action: 'detail', slot: id } : use;
  const armor = ARMOR_TYPE_META[u.armorType], attack = ATTACK_TYPE_META[u.attackType];
  const counter = isPost(id) ? '' : `<i class="hs-counter" aria-hidden="true" style="--attack:${attack.color}">${armor.short[0]}·<b>${attack.short[0]}</b></i>`;
  const face = `<span class="hs-portrait-well">${portrait(id, u.kit)}</span>
    <span class="hs-frame" aria-hidden="true" style="background-position:${(u.rarity - 1) * 25}% 0"></span>
    ${counter}${energy(u.elixirCost)}
    <b class="hs-name" style="--letters:${u.name.length}">${u.name}</b>
    <small class="hs-sub">${subtitle}</small>
    <b class="hs-atk">${atk}</b><b class="hs-hp${hp >= 1000 ? ' four-digits' : ''}">${hp}</b>
    ${u.spawnCount === 2 ? '<em>×2</em>' : ''}`;
  const cls = 'unit hs-card q' + u.rarity;
  const title = counter ? `title="${armor.label} · ${attack.label}（${attack.bestAgainst}）" ` : '';
  const attrs = title + `aria-label="${u.name}，${rarityNames[u.rarity]}，${u.elixirCost} 圣水，${subtitle}，攻击 ${atk}，生命 ${hp}${u.spawnCount === 2 ? '，双人小队' : ''}"`;
  if (use === 'display') return `<div role="img" data-id="${id}" class="${cls}" ${attrs}>${face}</div>`;
  return button(action, face+(use==='detail'?shardTrack(s,id):''), cls + (c.owned ? '' : ' locked'), slot, attrs);
}
function filters(rarity: number) {
  return `<div class="filters"><div role="group" aria-label="按品质筛选">${[0, 5, 4, 3, 2, 1].map(r =>
    button('rarity', r ? rarityNames[r] : '全部', r === rarity ? 'selected' : '', r, 'aria-pressed="' + (r === rarity) + '"')
  ).join('')}</div></div>`;
}
const filtered = (s: PlayerStore, r: number) => s.roster.filter(u => !r || r === u.rarity);
function cycleHint(s: PlayerStore, undo: boolean) {
  if (undo) return `<aside class="cycle-note done"><div><b>周转牌已加入</b><small>红金卡及其位置已保留</small></div>${button('cycle-undo','撤销调整')}</aside>`;
  const plan = s.cyclePlan();
  if (!plan) return '';
  const preview = plan.changes.map(c => UNITS[c.from].name+' → '+UNITS[c.to].name).join('　');
  const alternative = plan.manual && !plan.changes.length ? button('equip','换入'+UNITS[plan.manual].name,'',plan.manual) : '';
  return `<aside class="cycle-note"><div><b>均费偏高 · 建议带 2–3 张低费先锋</b>
    <small>${preview || '红金卡不会自动替换，可手选换出位置。'}</small></div>
    ${preview ? button('cycle','保留红金 · 降至 '+plan.average.toFixed(2)) : alternative}</aside>`;
}
export function lineup(s: PlayerStore, r: number, undo = false) {
  const available=s.deck.filter(id=>s.upgradePlan(id)).length;
  const deck = s.deck.map((id) => UNITS[id]),
    avg = deck.reduce((n, u) => n + u.elixirCost, 0) / 8;
  return `<section class="panel deck-panel">${heading('皇家卡组', button('autoDeck', '一键最优配卡', 'primary', '',
    s.introduced && s.army.stage >= 5 ? 'title="优先配装克制羁绊，再点切换可用流派"' : ''))}
  <div class="deck-notice" role="status" aria-live="polite"></div>
  <div class="forge-bar"><span>${available?available+' 张可升级':'收集同名碎片以强化'}</span>${skinButton(s.commander.id,s.data.origins.includes(s.commander.id))}${galleryLink(s.commander.id)}${button('forge-deck','▲ 一键强化上阵卡组','forge-all','',disabled(!available))}</div>
  ${cycleHint(s,undo)}
  ${bondRack(s)}
  <div class="deck-row">${s.deck.map((id) => unitCard(s, id)).join('')}</div>
  <div class="coverage"><b>平均圣水 ${avg.toFixed(2)}</b>${button('study', '演武场', 'study-open', s.faction === 'horde' ? 136 : 244)}${button('matrix', '克制军略图')}</div></section>
  <section class="panel">${heading(s.theme.name + '收藏 · ' + s.owned.length + ' / ' + s.roster.length, '<small>' + s.roster.filter(u => !u.isNeutral).length + ' 张阵营专属 + 2 张中立双神</small>')}
  ${filters(r)}<div class="grid-cards">${
    filtered(s, r)
      .map((u) => unitCard(s, u.id))
      .join('') || '暂无符合条件的卡牌'
  }</div></section>`;
}
function bundles(funds: number, id = 0) {
  const price = id ? SHARD_PRICE : TALENT_PRICE;
  const max = Math.floor(funds / price);
  const pack = id ? 'shards' : 'talent-pack';
  const label = id ? '碎片' : '天赋点';
  const quantity = id ? 15 : 6;
  const option = (times: number, caption: string, variant: string) => {
    const cost = price * times;
    return button(pack, caption + '<small>' + cost + ' 竞技点</small>', 'bundle ' + variant, id,
      `data-qty="${times}" aria-label="${id ? UNITS[id].name : ''}${label} +${quantity * times}，消耗 ${cost} 竞技点" ` +
      disabled(!times || cost > funds));
  };
  return `<div class="bundles ${id ? 'shard-bundles' : 'talent-bundles'}">
    ${option(1, label+' +'+quantity, 'single')}
    ${option(5, '×5', 'five')}
    ${option(max, '最大可兑 ×'+max, 'maximum')}
  </div>`;
}
function crossSupply(s: PlayerStore, funds: number) {
  if (funds < 220 || !s.canSwitch) return '';
  const other = opposite(s.faction), name = other === 'horde' ? '部落' : '联盟';
  const leap = s.switchLeapTarget;
  if (!leap && !Object.values(s.data[other].cards).some(c => !c.owned)) return '';
  const text = leap
    ? `⚡ 共享军需库 · 当前 <span>${funds} 竞技点</span>与 <span>${s.data.talentPoints} 天赋点</span>跨阵营通用`
    : `⇄ 共享军需库 · 当前 <span>${funds} 竞技点</span>可直接解锁/强化另一阵营卡牌`;
  return `<aside class="cross-supply-banner"><strong>${text}</strong>${leap
    ? button('dispatch-switch-leap', '切换'+name+'直通第 '+leap+' 关并武装新军团 ›', 'primary')
    : button('dispatch-switch', '切换至'+name+'军需处 ›')}</aside>`;
}

export function honorShop(s: PlayerStore, r: number) {
  const funds = s.data.arenaPoints;
  const allOpen = s.owned.length === s.roster.length;
  return `<section class="panel">${heading('军需荣誉商店', '<small>指定兑换 · 零随机抽卡</small>')}
    <p>${
      allOpen
        ? `全服 ${Object.keys(UNITS).length} 张卡牌，本阵营 ${s.roster.length} 张已集齐，含 ${s.reds.length} 张神话红卡。竞技点可兑换指定英雄碎片与天赋点。`
        : '绿卡 60　蓝卡 110　紫卡 170　金卡 220 竞技点（首日领阵营统帅，次日领巫妖王，第 3 天领伊利丹，第 4 天自动解锁日怒王子与赤龙女皇）。已拥有的英雄可兑换指定碎片。'
    }</p>
    ${s.data.introMatches < 2 ? '<p>新兵补给 · 完成前两场对局后，基础竞技点不足 220 的差额由军需处补足。已完成 ' + s.data.introMatches + ' / 2 场。</p>' : ''}
    ${allOpen ? crossSupply(s, funds) : ''}
    ${bundles(funds)}
    ${filters(r)}
    <div class="grid-cards">${
      filtered(s, r)
        .sort((a, b) => Math.abs(a.rarity - 4) - Math.abs(b.rarity - 4))
        .map((u) => {
          const owned = s.army.cards[u.id].owned,
            isLockedRed = !owned && u.rarity === 5,
            day = redUnlockDay(u.id),
            price = CARD_PRICE[u.rarity];
          return `<article>${unitCard(s, u.id, 'shop')}${
            isLockedRed
              ? button('redeem', day === 1 ? '选阵营即送' : `第 ${day} 天免费解锁`, 'buy', u.id, disabled(true))
              : owned ? bundles(funds, u.id) : button('redeem','兑换 · ' + price,'buy',u.id,disabled(funds < price))
          }</article>`;
        })
        .join('') || '暂无符合条件的卡牌'
    }</div></section>`;
}
function bondDetail(id: number) {
  const bond = BONDS.find(b => b.ids.includes(id) || b.bonus.includes(id));
  if (!bond) return '';
  const partners = [...bond.ids, ...bond.bonus].filter(other => other !== id);
  return `<section class="bond-detail" aria-label="羁绊与原画">
    <div><strong>✦ 英雄羁绊 · ${bond.name}</strong>
      <div class="bond-partners">${partners.map(other => {
        const name = UNITS[other].name;
        return button('guide-pair', `<img src="${bondPortrait(other)}" width="36" height="36" alt="">`,
          'bond-partner', other, `aria-label="查看搭档${name}" title="${name}"`);
      }).join('')}</div>
    </div>
    ${button('art-open', '✦ 高清动态立绘 ›', 'bond-portrait-open', id, `data-art-bond="${bond.name}"`)}
  </section>`;
}

function eraPicker(id: number, origin: boolean) {
  return `<div class="era-picker" role="group" aria-label="选择英雄纪元">
    ${[false,true].map(on => button('epoch',
      `<img alt="" src="${art(id,on,true,true)}"><span>${on?'起源纪元':'现世纪元'}<small>${on?skinLabel(id,true):UNITS[id].name}</small></span>`,
      'era-option', id, `data-era="${on ? 'origin' : 'classic'}" aria-pressed="${!isWinterEquipped(id) && on===origin}"`)).join('')}
    ${button('art-open','动态原画 ›','era-gallery',id)}
  </div>`;
}
export function detail(s: PlayerStore, id: number, fieldGuide: typeof guideFor) {
  const c = s.army.cards[id],
    u = UNITS[id],
    plan = s.upgradePlan(id),
    cost = shardCost(c.level, u.rarity),
    v = s.stats(id);
  const guide = fieldGuide(id, c.mask, s.faction, s.army.command);
  const partner = UNITS[guide.partner];
  const stat = (name: string, value: string | number) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
  const post = isPost(id);
  const targets = post ? '固定阵地 · 不攻击' : u.buildingOnly ? '只攻建筑' : u.canTargetAir ? '对空对地' : '只对地';
  return `<div class="codex q${u.rarity}" data-guide="${id}">
     <div class="inspect">
     ${button('study', unitCard(s, id, 'display') + '<span>动作演示　›</span>', 'study-portrait', id, 'aria-label="查看' + u.name + '的动作"')}
     <div class="bio">
       <small>${u.isNeutral ? '中立' : s.theme.name}　/　${rarityNames[u.rarity]}　/　${u.elixirCost} 圣水</small>
       <h2>${u.name}</h2>
       <p><b>${guide.role}</b>　${targets}${u.spawnCount === 2 ? ' × 2' : ''}</p>
       <dl>${stat('生命', Math.round(v.finalHp))}${post
         ? stat('驻场', '14秒') + stat('半径', guide.range) + stat('脉冲', guide.cooldown + '秒')
         : stat('攻击', Math.round(v.finalAtk)) + stat('射程', guide.range) + stat('间隔', v.interval.toFixed(2) + '秒')}</dl>
       <p class="identity">${u.race} · ${post ? ARMOR_TYPE_META[u.armorType].short + ' · 光环支援' : labels[u.archetype].split(' ')[1] + ' · ' + badge(id)}</p>
     </div>
     </div>
     ${hasOrigin(id) ? eraPicker(id,s.data.origins.includes(id)) : bondDetail(id)}
     <section class="signature">
       <h3>${guide.name}<small>${post ? '脉冲' : '冷却'} ${guide.cooldown} 秒</small></h3>
       ${button('card-demo', '<i aria-hidden="true"></i> 实战演示', 'demo-launch', id)}
       <div class="condition ${guide.enabled ? '' : 'locked'}">${post ? '落地后自动生效 · 同类光环不叠加' : guide.enabled ? '就绪后随下次攻击自动施放 · 沉默时暂停施放' : '战技四阶解锁 · 解锁后随攻击自动施放'}</div>
       <p>${guide.effect}</p>
       ${guide.trait ? '<p><strong>特性</strong>' + guide.trait + '</p>' : ''}
     </section>
     <section class="tactic"><div><h3>怎么打</h3>
     ${button('guide-pair', portrait(guide.partner) + '<span>搭配 ' + partner.name + '　›</span>', 'ally', guide.partner)}</div>
     <p>${guide.play}</p><p><strong>留意</strong>${guide.caution}</p>
     </section>
     <footer>${c.owned ? 'Lv.' + c.level + ' / ' + MAX_LEVEL : '尚未拥有'} ${masteryBadge(s,id)}　专属碎片 ${c.shards}${cost ? ' / ' + cost : ''}</footer>
   </div>
    <div class="actions">${
      c.owned
        ? button(
            'upgrade',
            cost ? '升 1 级 · ' + cost + ' 碎片' : '等级已满',
            'green',
            id,
            disabled(!cost || c.shards < cost),
          ) +
          (plan?button('forge-max','一键升至 Lv.'+plan.to+'（消耗 '+plan.cost+' 碎片）','forge-max',id):'') +
          button('equip', s.deck.includes(id) ? '已上阵' : '替换上阵', 'primary', id, disabled(s.deck.includes(id))) +
          button('tree', '查看天赋', '', id) +
          button('shards', '碎片 +15 · 🏆 ' + SHARD_PRICE, '', id, disabled(s.data.arenaPoints < SHARD_PRICE))
        : u.rarity === 5
          ? button(
              'redeem',
              redUnlockDay(id) === 1 ? '首日选阵营免费赠送' : `第 ${redUnlockDay(id)} 天登录免费解锁`,
              'primary',
              id,
              disabled(true),
            )
          : button(
              'redeem',
              '整卡兑换 · 🏆 ' + CARD_PRICE[u.rarity],
              'primary',
              id,
              disabled(s.data.arenaPoints < CARD_PRICE[u.rarity]),
            ) + button('tab', '荣誉商店', '', 'honorShop')
    }</div>`;
}
export function swapMenu(s: PlayerStore, id: number) {
  return (
    heading('将 ' + UNITS[id].name + ' 换入哪个位置？') +
    '<div class="swaps">' +
    s.deck.map((old, slot) => unitCard(s, old, { action: 'swap', slot })).join('') +
    '</div>'
  );
}
export const matrix = () => counterTable;

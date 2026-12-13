import { CARD_PRICE, SHARD_PRICE, TALENT_PRICE, MAX_LEVEL, shardCost } from '../data/economy';
import {
  ATTACK_TYPE_META,
  ARMOR_TYPE_META,
  WARCRAFT_COUNTER_MATRIX,
  formatUnitCombatBadge,
} from '../data/counterMatrix';
import { SKILLS } from '../data/skills';
import { UNITS, rarityNames, archetypes, labels, redUnlockDay } from '../data/units';
import type { PlayerStore } from '../state/PlayerStore';
import type { WarcraftArmorType, WarcraftAttackType } from '../types';
import { button, disabled, energy, heading, portrait } from './common';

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

const traits: Record<number, string> = {
  122: '高速飞矛持续淬毒',
  126: '妖术削弱敌军，治疗波恢复全队',
  127: '雷霆践踏群晕，首次阵亡原地复活',
  130: '斩杀生命低于 24% 的敌人，击杀刷新并回血',
  131: '黄金重炮远程击退',
  133: '疾风突袭，首击暴击并携带镜像',
  134: '闪电链打断，幽灵狼随行',
  135: '血吼冲锋，濒死锁血一次',
  136: '召唤三名亡灵，穿透并沉默落点周围敌军',
  138: '地狱火陨石腐蚀敌群',
  142: '太阳井群疗与护盾',
  143: '战熊米莎随行推进',
  144: '召唤死灵，汲魂顺劈后寒气随身 3 秒',
  145: '突进变身，眼棱扫过陆空，汲取生命 3.2 秒',
  147: '越河投弹，直取敌塔',
  148: '邪能扇形顺劈，恐惧震退',
  149: '液态烈火持续烧塔',
  150: '远距跨河抛射熔岩巨石',
  219: '重甲攻城，阵亡自爆',
  221: '重甲炮艇，太阳光束贯穿',
  232: '高压电弧麻痹，发条卫士随行',
  233: '重骑双倍冲锋，号角鼓舞禁卫',
  234: '奥术连珠与寒冰减速场',
  235: '超远跨河疾风排箭',
  236: '闪烁切入后排，刀扇流血',
  237: '神圣风暴，短暂无敌',
  238: '宁静群疗，树人缠绕',
  239: '荆棘定身与自然治疗光环',
  240: '圣光群疗，附加护盾',
  241: '飞锤打断，天神重甲',
  242: '群星防空，强击光环',
  243: '制裁眩晕与圣光救赎',
  244: '召唤水元素，三重暴风雪冰封一片区域',
  245: '双剑冲锋与破阵顺劈',
  246: '架炮蓄力，隔河轰塔',
  247: '极速空中拦截',
  248: '免疫魔法伤害',
  249: '蓄势冲锋造成双倍伤害',
  250: '月刃直线穿透',
};
type CardUse = 'display' | 'detail' | 'shop' | { action: 'swap' | 'card'; slot: number };

export function unitCard(s: PlayerStore, id: number, use: CardUse = 'detail') {
  const u = UNITS[id],
    c = s.army.cards[id],
    st = s.stats(id),
    atk = Math.round(st.finalAtk),
    hp = Math.round(st.finalHp),
    role = (u.isNeutral ? '中立' : '') + labels[u.archetype].split(' ')[1],
    redHint = u.rarity === 5 && !c.owned ? (redUnlockDay(id) === 1 ? '选阵营赠送' : `第${redUnlockDay(id)}天解锁`) : '',
    subtitle =
      !c.owned && use === 'shop'
        ? redHint || '🏆 ' + CARD_PRICE[u.rarity]
        : role + ' · ' + (c.owned ? 'Lv.' + c.level : redHint || '未拥有'),
    { action, slot } = typeof use === 'string' ? { action: 'detail', slot: id } : use;
  const face = `<span class="hs-portrait-well">${portrait(id, u.kit)}</span>
    <span class="hs-frame" aria-hidden="true" style="background-position:${(u.rarity - 1) * 25}% 0"></span>
    ${energy(u.elixirCost)}
    <b class="hs-name" style="--letters:${u.name.length}">${u.name}</b>
    <small class="hs-sub">${subtitle}</small>
    <b class="hs-atk">${atk}</b><b class="hs-hp${hp >= 1000 ? ' four-digits' : ''}">${hp}</b>
    ${u.spawnCount === 2 ? '<em>×2</em>' : ''}`;
  const cls = 'unit hs-card q' + u.rarity;
  const attrs = `aria-label="${u.name}，${rarityNames[u.rarity]}，${u.elixirCost} 圣水，${subtitle}，攻击 ${atk}，生命 ${hp}${u.spawnCount === 2 ? '，双人小队' : ''}"`;
  if (use === 'display') return `<div role="img" data-id="${id}" class="${cls}" ${attrs}>${face}</div>`;
  return button(action, face, cls + (c.owned ? '' : ' locked'), slot, attrs);
}
function filters(s: PlayerStore, rarity: number, role: string) {
  return `<div class="filters"><div>${[0, 5, 4, 3, 2, 1].map((r) => button('rarity', r ? rarityNames[r] + ' ' + s.roster.filter((u) => u.rarity === r).length : '全部', r === rarity ? 'selected' : '', r)).join('')}</div>
    <div>${button('role', '全兵种', role ? '' : 'selected')}${archetypes.map((t) => button('role', labels[t], role === t ? 'selected' : '', t)).join('')}</div></div>`;
}
const filtered = (s: PlayerStore, r: number, type: string) =>
  s.roster.filter((u) => (!r || r === u.rarity) && (!type || type === u.archetype));
export function lineup(s: PlayerStore, r: number, type: string) {
  const deck = s.deck.map((id) => UNITS[id]),
    avg = deck.reduce((n, u) => n + u.elixirCost, 0) / 8;
  return `<section class="panel deck-panel">${heading('皇家卡组', button('autoDeck', '一键最优配卡', 'primary'))}
  <div class="deck-row">${s.deck.map((id) => unitCard(s, id)).join('')}</div>
  <div class="coverage"><b>平均圣水 ${avg.toFixed(2)}</b>${archetypes
    .map((t) => {
      const n = deck.filter((u) => u.archetype === t).length;
      return '<span class="' + (n ? '' : 'missing') + '">' + labels[t] + ' ' + n + '</span>';
    })
    .join(
      '',
    )}${button('study', '演武场', 'study-open', s.faction === 'horde' ? 136 : 244)}${button('matrix', '克制军略图')}</div></section>
  <section class="panel">${heading(s.theme.name + '收藏 · ' + s.owned.length + ' / ' + s.roster.length, '<small>49张阵营专属 + 2张中立双神(两边通用)</small>')}
  ${filters(s, r, type)}<div class="grid-cards">${
    filtered(s, r, type)
      .map((u) => unitCard(s, u.id))
      .join('') || '暂无符合条件的卡牌'
  }</div></section>`;
}
export function honorShop(s: PlayerStore, r: number, type: string) {
  const funds = s.data.arenaPoints;
  const allOpen = s.owned.length === s.roster.length;
  return `<section class="panel">${heading('军需荣誉商店', '<small>指定兑换 · 零随机抽卡</small>')}
    <p>${
      allOpen
        ? '当前试玩版全 100 张卡牌（本阵营 51 张含 3 张神话红卡）已全部解锁开放组牌！竞技点可定向兑换任意英雄碎片（+15）与天赋点（+6）。'
        : '绿卡 60　蓝卡 110　紫卡 170　金卡 220 竞技点（4 张神话红卡按首日选阵营 / 次日巫妖王 / 三日伊利丹免费解锁）。已拥有的英雄可兑换指定碎片。'
    }</p>
    ${s.data.introMatches < 2 ? '<p>新兵补给 · 完成前两场对局后，基础竞技点不足 220 的差额由军需处补足。已完成 ' + s.data.introMatches + ' / 2 场。</p>' : ''}
    ${button('talent-pack', '天赋点 +6　·　🏆 ' + TALENT_PRICE, 'green', 0, disabled(funds < TALENT_PRICE))}
    ${filters(s, r, type)}
    <div class="grid-cards">${
      filtered(s, r, type)
        .sort((a, b) => Math.abs(a.rarity - 4) - Math.abs(b.rarity - 4))
        .map((u) => {
          const owned = s.army.cards[u.id].owned,
            isLockedRed = !owned && u.rarity === 5,
            day = redUnlockDay(u.id),
            price = owned ? SHARD_PRICE : CARD_PRICE[u.rarity];
          return `<article>${unitCard(s, u.id, 'shop')}${
            isLockedRed
              ? button('redeem', day === 1 ? '选阵营即送' : `第 ${day} 天免费解锁`, 'buy', u.id, disabled(true))
              : button(
                  owned ? 'shards' : 'redeem',
                  (owned ? '碎片 +15' : '兑换') + ' · ' + price,
                  'buy',
                  u.id,
                  disabled(funds < price),
                )
          }</article>`;
        })
        .join('') || '暂无符合条件的卡牌'
    }</div></section>`;
}
export function detail(s: PlayerStore, id: number) {
  const c = s.army.cards[id],
    u = UNITS[id],
    skill = SKILLS[id],
    cost = shardCost(c.level, u.rarity),
    v = s.stats(id);
  return `${heading(u.name)}<div class="inspect q${u.rarity}">${button('study', portrait(id) + '<span>查看动作　›</span>', 'study-portrait', id)}
    <div><h3>${u.isNeutral ? '中立' : s.theme.name}${rarityNames[u.rarity]} · ${labels[u.archetype]} · ${u.elixirCost} 圣水</h3>
    <p>${u.race}　${badge(id)}　${u.buildingOnly ? '唯攻建筑' : u.canTargetAir ? '对空对地' : '对地'}${u.spawnCount === 2 ? ' · 双人小队' : ''}</p>
    <b>生命 ${Math.round(v.finalHp)}　攻击 ${Math.round(v.finalAtk)}　射程 ${u.attackRange.toFixed(1)}</b>
    <p>${skill.name} · ${(skill.cd * (u.rarity > 1 && c.mask & 8 ? 0.78 : 1)).toFixed(1)} 秒${u.rarity === 1 && !(c.mask & 8) ? ' · 战技四阶解锁' : ''}</p>
    <p>${traits[id] ?? (u.spawnCount === 2 ? '一张卡同时部署两名士兵。' : u.healerFollow ? '跟随队友，治疗伤员。' : u.chargeTrait ? '冲锋命中造成双倍伤害。' : u.tankTaunt ? '近身嘲讽保护后排。' : '')}</p></div></div>
    <p>${c.owned ? 'Lv.' + c.level + ' / ' + MAX_LEVEL : '尚未拥有'}　专属碎片 ${c.shards}${cost ? ' / ' + cost : ''}</p>
    <div class="actions">${u.rarity === 5 ? button('art-open', '查看原画', '', id) : ''}${
      c.owned
        ? button(
            'upgrade',
            cost ? '升级 · ' + cost + ' 碎片' : '等级已满',
            'green',
            id,
            disabled(!cost || c.shards < cost),
          ) +
          button('equip', s.deck.includes(id) ? '已上阵' : '替换上阵', 'primary', id, disabled(s.deck.includes(id))) +
          button('tree', '查看天赋', '', id) +
          button('shards', '碎片 +15 · 🏆 ' + SHARD_PRICE, '', id, disabled(s.data.arenaPoints < SHARD_PRICE)) +
          button('training', '▷ 特训 · 9 碎片 + 4 天赋点', '', id, disabled(s.data.adsWatchedToday >= 10))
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

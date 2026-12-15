import type { Archetype, FactionId, UnitDefinition, RarityTier, WarcraftAttackType } from '../types';
import { SPRITE_SHEETS } from './sprites';

type Def = [
  number,
  string,
  number,
  number,
  string,
  UnitDefinition['roleClass'],
  Archetype,
  UnitDefinition['armorType'],
  number,
  RarityTier,
];
// ID, name, sprite sheet and row, lineage, role, archetype, armor, elixir, rarity
const definitions: Def[] = [
  [101, '兽人步兵', 0, 0, '兽人', 'dps', 'melee', 'heavy', 2, 1],
  [102, '暗影斥候', 0, 1, '兽人', 'dps', 'melee', 'light', 2, 1],
  [103, '黑石盾卫', 0, 3, '兽人', 'tank', 'melee', 'heavy', 2, 1],
  [104, '幽暗游侠', 0, 5, '被遗忘者', 'dps', 'ranged', 'light', 2, 1],
  [105, '暗矛猎头', 0, 4, '巨魔', 'dps', 'ranged', 'light', 2, 1],
  [106, '牛头勇士', 0, 2, '牛头人', 'tank', 'siege', 'heavy', 3, 1],
  [107, '锈水火枪', 0, 7, '地精', 'dps', 'ranged', 'medium', 3, 1],
  [108, '霜狼萨满', 0, 6, '兽人', 'support', 'magic', 'light', 3, 1],
  [109, '重锤苦工', 1, 0, '兽人', 'tank', 'siege', 'medium', 3, 1],
  [110, '战歌狼骑', 1, 1, '兽人', 'dps', 'melee', 'medium', 3, 1],
  [111, '暗矛巫医', 1, 2, '巨魔', 'support', 'magic', 'light', 3, 1],
  [112, '科多战鼓', 1, 5, '牛头人', 'support', 'magic', 'medium', 3, 1],
  [113, '食人魔卫', 1, 3, '食人魔', 'tank', 'melee', 'heavy', 3, 1],
  [114, '爆破工兵', 1, 6, '地精', 'dps', 'siege', 'medium', 2, 1],
  [115, '凋零术士', 1, 7, '被遗忘者', 'dps', 'magic', 'light', 3, 1],
  [116, '银月破法', 1, 4, '血精灵', 'tank', 'melee', 'heavy', 4, 2],
  [117, '库卡隆卫', 2, 0, '兽人', 'tank', 'melee', 'heavy', 4, 2],
  [118, '皇家药剂', 2, 6, '被遗忘者', 'support', 'magic', 'light', 3, 2],
  [119, '日怒魔导', 2, 7, '血精灵', 'dps', 'flying', 'light', 4, 2],
  [120, '血蹄图腾', 2, 1, '牛头人', 'tank', 'siege', 'heavy', 5, 2],
  [121, '巨熊战卫', 2, 5, '莫克纳萨', 'dps', 'melee', 'heavy', 4, 2],
  [122, '双足飞龙', 2, 2, '兽人', 'dps', 'flying', 'light', 3, 3],
  [123, '赞达拉卫', 2, 4, '巨魔', 'tank', 'melee', 'heavy', 4, 2],
  [124, '撕裂机甲', 2, 3, '地精', 'dps', 'siege', 'medium', 4, 2],
  [125, '杜隆坦', 3, 0, '兽人', 'tank', 'melee', 'heavy', 3, 1],
  [126, '沃金', 3, 1, '巨魔', 'support', 'magic', 'light', 5, 3],
  [127, '凯恩·血蹄', 3, 2, '牛头人', 'tank', 'melee', 'heavy', 5, 3],
  [128, '卡加斯·刃拳', 3, 3, '兽人', 'dps', 'melee', 'light', 5, 2],
  [129, '督军扎伊拉', 3, 4, '兽人', 'dps', 'flying', 'heavy', 5, 2],
  [130, '萨鲁法尔', 3, 7, '兽人', 'tank', 'melee', 'heavy', 5, 3],
  [131, '加里维克斯', 3, 6, '地精', 'dps', 'siege', 'medium', 5, 3],
  [132, '艾萨斯', 3, 5, '血精灵', 'dps', 'magic', 'light', 5, 2],
  [133, '剑圣萨穆罗', 4, 0, '兽人', 'dps', 'melee', 'light', 5, 4],
  [134, '先知萨尔', 4, 1, '兽人', 'support', 'magic', 'heavy', 6, 4],
  [135, '格罗玛什', 4, 2, '兽人', 'dps', 'melee', 'heavy', 6, 4],
  [136, '希尔瓦娜斯', 4, 3, '被遗忘者', 'dps', 'ranged', 'light', 6, 5],
  [137, '加尔鲁什', 4, 4, '兽人', 'tank', 'melee', 'heavy', 5, 3],
  [138, '古尔丹', 4, 5, '兽人', 'dps', 'magic', 'light', 6, 4],
  [139, '洛瑟玛', 4, 6, '血精灵', 'dps', 'melee', 'heavy', 5, 2],
  [140, '贝恩·血蹄', 4, 7, '牛头人', 'tank', 'melee', 'heavy', 5, 2],
  [141, '纳萨诺斯', 5, 0, '被遗忘者', 'dps', 'melee', 'light', 5, 2],
  [142, '大星术师索兰莉安', 9, 0, '血精灵', 'support', 'magic', 'light', 4, 4],
  [143, '兽神雷克萨', 5, 2, '莫克纳萨', 'tank', 'melee', 'heavy', 6, 3],
  [144, '巫妖王·阿尔萨斯', 8, 1, '亡灵', 'tank', 'melee', 'heavy', 7, 5],
  [145, '恶魔猎手·伊利丹', 8, 0, '恶魔', 'dps', 'melee', 'light', 6, 5],
  [146, '神王拉斯塔哈', 5, 1, '巨魔', 'support', 'magic', 'medium', 4, 2],
  [147, '地精重装飞艇', 5, 3, '地精', 'dps', 'flying', 'heavy', 5, 3],
  [148, '深渊领主玛诺洛斯', 5, 4, '恶魔', 'tank', 'melee', 'heavy', 6, 3],
  [149, '巨魔蝙蝠骑士', 14, 0, '巨魔', 'dps', 'flying', 'light', 4, 2],
  [150, '奥格瑞玛投石车', 14, 1, '兽人', 'dps', 'siege', 'medium', 4, 3],
  [201, '暴风步兵', 6, 0, '人类', 'tank', 'melee', 'heavy', 2, 1],
  [202, '军情密探', 6, 1, '人类', 'dps', 'melee', 'light', 2, 1],
  [203, '铁炉破城兵', 6, 2, '矮人', 'tank', 'siege', 'heavy', 2, 1],
  [204, '白银卫士', 6, 3, '人类', 'tank', 'melee', 'heavy', 2, 1],
  [205, '洛丹伦枪卫', 6, 4, '人类', 'dps', 'melee', 'medium', 2, 1],
  [206, '暗夜哨兵', 6, 5, '暗夜精灵', 'dps', 'ranged', 'light', 2, 1],
  [207, '肯瑞托法师', 6, 6, '人类', 'dps', 'magic', 'light', 3, 1],
  [208, '矮人火枪', 6, 7, '矮人', 'dps', 'ranged', 'medium', 3, 1],
  [209, '蛮锤猎手', 5, 5, '矮人', 'dps', 'ranged', 'medium', 3, 1],
  [210, '达拉然魔导', 5, 6, '人类', 'dps', 'magic', 'light', 3, 1],
  [211, '银色游侠', 5, 7, '高等精灵', 'dps', 'ranged', 'light', 3, 1],
  [212, '侏儒飞行器', 13, 0, '侏儒', 'dps', 'flying', 'medium', 3, 1],
  [213, '暗夜树妖', 13, 1, '林地守护者', 'support', 'magic', 'light', 3, 1],
  [214, '白银神圣牧师', 13, 2, '人类', 'support', 'magic', 'light', 3, 1],
  [215, '吉尔尼斯狼卫', 13, 3, '狼人', 'dps', 'melee', 'light', 3, 1],
  [216, '库尔提拉斯海卫', 13, 4, '人类', 'tank', 'melee', 'heavy', 3, 1],
  [217, '德莱尼守备官', 12, 2, '德莱尼', 'tank', 'melee', 'heavy', 4, 2],
  [218, '利爪熊德', 12, 3, '暗夜精灵', 'tank', 'melee', 'heavy', 4, 2],
  [219, '铁炉堡蒸汽坦克', 12, 4, '矮人', 'tank', 'siege', 'heavy', 5, 3],
  [220, '蛮锤狮鹫骑士', 12, 5, '矮人', 'dps', 'flying', 'medium', 4, 2],
  [221, '光铸战争机甲', 12, 6, '德莱尼', 'dps', 'flying', 'heavy', 5, 3],
  [222, '虚空精灵游侠', 12, 7, '虚空精灵', 'dps', 'ranged', 'light', 3, 2],
  [223, '王牌猎人奈辛瓦里', 11, 6, '矮人', 'dps', 'ranged', 'medium', 4, 2],
  [224, '狮鹫领主弗斯塔德', 11, 3, '矮人', 'dps', 'flying', 'light', 4, 2],
  [225, '伯瓦尔公爵', 11, 5, '人类', 'tank', 'melee', 'heavy', 5, 2],
  [226, '狼王格雷迈恩', 11, 4, '狼人', 'dps', 'melee', 'light', 5, 2],
  [227, '珊蒂斯·羽月', 11, 2, '暗夜精灵', 'dps', 'ranged', 'light', 5, 2],
  [228, '安东尼达斯', 11, 1, '人类', 'dps', 'magic', 'light', 5, 2],
  [229, '大主教图拉扬', 11, 0, '人类', 'tank', 'melee', 'heavy', 5, 2],
  [230, '先知维伦', 11, 7, '德莱尼', 'support', 'magic', 'light', 5, 2],
  [231, '铜须国王麦格尼', 10, 6, '矮人', 'tank', 'melee', 'heavy', 5, 2],
  [232, '大工匠梅卡托克', 10, 7, '侏儒', 'dps', 'siege', 'medium', 5, 3],
  [233, '铁马统帅洛萨', 10, 4, '人类', 'tank', 'melee', 'heavy', 6, 3],
  [234, '大法师卡德加', 10, 5, '人类', 'dps', 'magic', 'light', 6, 3],
  [235, '奥蕾莉亚', 10, 3, '虚空精灵', 'dps', 'ranged', 'light', 5, 3],
  [236, '守望者玛维·影歌', 10, 0, '暗夜精灵', 'dps', 'melee', 'light', 5, 3],
  [237, '灰烬使者弗丁', 10, 1, '人类', 'tank', 'melee', 'heavy', 6, 4],
  [238, '大德鲁伊玛法里奥', 10, 2, '暗夜精灵', 'support', 'magic', 'light', 6, 4],
  [239, '半神塞纳留斯', 12, 1, '林地守护者', 'support', 'magic', 'medium', 6, 3],
  [240, '圣光国王安度因', 12, 0, '人类', 'support', 'magic', 'heavy', 4, 4],
  [241, '山丘之王穆拉丁', 7, 3, '矮人', 'tank', 'melee', 'heavy', 5, 2],
  [242, '月神泰兰德', 7, 4, '暗夜精灵', 'dps', 'ranged', 'light', 6, 3],
  [243, '光明使者乌瑟尔', 7, 2, '人类', 'tank', 'melee', 'heavy', 6, 4],
  [244, '海潮统帅·吉安娜', 7, 1, '人类', 'dps', 'magic', 'light', 6, 5],
  [245, '至高王·瓦里安', 7, 0, '人类', 'dps', 'melee', 'heavy', 6, 4],
  [246, '矮人迫击炮小队', 14, 2, '矮人', 'dps', 'siege', 'medium', 5, 3],
  [247, '暗夜角鹰兽骑士', 14, 3, '暗夜精灵', 'dps', 'flying', 'light', 3, 2],
  [248, '银月奥术魔像', 14, 4, '奥术构造体', 'tank', 'melee', 'heavy', 5, 2],
  [249, '暴风白银铁骑', 14, 5, '人类', 'dps', 'melee', 'heavy', 4, 2],
  [250, '暗夜月刃弩车', 14, 6, '暗夜精灵', 'dps', 'siege', 'medium', 4, 2],
];

export const archetypes: Archetype[] = ['melee', 'ranged', 'magic', 'siege', 'flying'];
export const labels = { melee: '⚔ 近战', ranged: '🏹 远程', magic: '🔮 魔法', siege: '⚙ 工程', flying: '🪽 飞行' };
export const rarityNames = ['', '基础', '精英', '史诗', '传说', '神话'];
export const opposite = (f: FactionId): FactionId => (f === 'horde' ? 'alliance' : 'horde');
const attacks: Record<Archetype, WarcraftAttackType> = {
  melee: 'normal',
  ranged: 'pierce',
  magic: 'magic',
  siege: 'siege',
  flying: 'magic',
};
export const UNITS: Record<number, UnitDefinition> = {};
for (const [id, name, sheet, row, race, roleClass, archetype, armorType, elixirCost, rarity] of definitions) {
  // Price changes must not reduce the original combat budget.
  const discount = [245,238,242,243,237,134,135,143,140,234,233,138,148,128].includes(id);
  const strengthen = discount || [133,127,240,142,235].includes(id);
  const squad = [101, 105, 201, 205].includes(id);
  const tank = roleClass === 'tank',
    mage = archetype === 'magic',
    ranged = archetype === 'ranged',
    isFlying = archetype === 'flying';
  const artillery = [131, 232, 124, 150, 246, 250].includes(id),
    buildingOnly = [109, 114, 120, 147, 149, 150, 203, 219, 246].includes(id);
  const attackType = [122, 247].includes(id)
    ? 'pierce'
    : [147, 149, 212, 221].includes(id)
      ? 'siege'
      : attacks[archetype];
  const attackRange =
    id === 246
      ? 11.8
      : id === 150
        ? 11
        : id === 235
          ? 9.4
          : id === 147
            ? 1.4
            : artillery
              ? 7
              : id === 219
                ? 3.6
                : ranged
                  ? 5.6 + (id % 4) * 0.45
                  : mage
                    ? 4.9
                    : isFlying && id !== 145
                      ? 4.3
                      : 1.18;
  const power =
    (1 + (elixirCost - 2) * 0.19) *
    (rarity === 1 ? 1.06 : rarity === 2 ? 0.96 : rarity === 3 ? 1.12 : 1.21) *
    (squad ? 0.62 : 1);
  const hp = tank ? 630 : buildingOnly ? 520 : artillery || ranged || mage ? 285 : isFlying && id !== 145 ? 355 : 420;
  const isNeutral = id === 144 || id === 145;
  UNITS[id] = {
    id,
    name,
    race,
    roleClass,
    archetype,
    armorType,
    elixirCost: elixirCost - Number(discount),
    attackType,
    attackRange,
    rarity,
    isNeutral,
    faction: id === 248 ? 'horde' : id < 200 ? 'horde' : 'alliance',
    kit: SPRITE_SHEETS[sheet].rows[row],
    isApex: rarity === 5,
    spawnCount: squad ? 2 : 1,
    isFlying,
    canTargetAir: !buildingOnly && (isFlying || ranged || mage || id === 145),
    buildingOnly,
    artillery,
    splashRadius: artillery ? 2 : mage ? 1.8 + (id % 6) * 0.1 : [129, 119, 221, 212].includes(id) ? 1.6 : 0,
    deathBomb: [114, 124, 219].includes(id),
    chargeTrait: [110, 135, 128, 215, 226, 233, 245, 249].includes(id),
    assassinDash: [102, 133, 141, 145, 202, 236].includes(id),
    tankTaunt: [103, 113, 117, 127, 137, 140, 204, 216, 217, 218, 225, 231, 243].includes(id),
    healerFollow: [142, 111, 118, 240, 214, 230, 238, 239, 213].includes(id),
    frost: [244, 234, 228, 207].includes(id),
    zap: [134, 108, 126].includes(id),
    projectileKind:
      attackRange < 2
        ? undefined
        : attackType === 'siege' || id === 129
          ? 'siege'
          : attackType === 'pierce'
            ? 'arrow'
            : 'magic',
    baseHp: Math.round(Math.round(hp * power) * (strengthen ? 1.08 : 1)),
    baseAtk: Math.round(Math.round((tank ? 65 : roleClass === 'support' ? 52 : mage ? 61 : artillery ? 90 : 84) * power) * (strengthen ? 1.08 : 1)),
    atkInterval: id === 247 ? 0.8 : artillery ? 1.65 : tank || mage ? 1.24 : ranged ? 1.06 : 0.98,
    moveSpeed: isFlying
      ? id === 247
        ? 2.95
        : id === 122
          ? 2.65
          : id === 147
            ? 1.46
            : 2.05
      : tank || artillery
        ? 1.27
        : ranged || mage
          ? 1.54
          : 1.92,
  };
}

// These units have dedicated atlases, independent of the original sheet rows.
export const isPost = (id: number) => id === 154 || id === 254;
export const isExpansion = (id: number) => (id >= 151 && id <= 154) || (id >= 251 && id <= 254);
const expansion: Array<[
  id: number, name: string, race: string, role: UnitDefinition['roleClass'], kind: Archetype,
  armor: UnitDefinition['armorType'], rarity: 3 | 4 | 5, hp: number, atk: number, interval: number,
  range: number, speed: number, splashRadius: number,
]> = [
  [151, '日怒王子·凯尔', '血精灵', 'dps', 'magic', 'light', 5, 620, 128, 1.24, 5.4, 1.54, 1.6],
  [152, '狂血督军·祖尔', '森林巨魔', 'dps', 'ranged', 'medium', 4, 688, 129, 1.12, 5.8, 1.64, 0],
  [153, '猩红女王·兰娜', '萨莱茵', 'dps', 'flying', 'light', 4, 634, 137, 1.12, 4.6, 1.96, 0],
  [154, '嗜血风暴图腾', '图腾', 'support', 'magic', 'medium', 3, 740, 0, 2, 3.6, 0, 0],
  [251, '赤龙女皇·阿莱克丝', '赤龙', 'dps', 'flying', 'heavy', 5, 828, 152, 1.24, 4.9, 1.76, 1.3],
  [252, '星界守护·麦迪', '人类', 'dps', 'magic', 'light', 4, 550, 119, 1.24, 5.2, 1.54, 1.4],
  [253, '绯红神官·怀特', '人类', 'support', 'magic', 'light', 4, 540, 98, 1.24, 5, 1.54, 0],
  [254, '暴风圣光战旗', '战旗', 'support', 'magic', 'heavy', 3, 740, 0, 3, 3.6, 0, 0],
];
for (const [id, name, race, roleClass, archetype, armorType, rarity, baseHp, baseAtk, atkInterval, attackRange, moveSpeed, splashRadius] of expansion) {
  UNITS[id] = {
    id, name, race, roleClass, archetype, armorType, rarity, baseHp, baseAtk, atkInterval, attackRange, moveSpeed, splashRadius,
    faction: id < 200 ? 'horde' : 'alliance', kit: 'v33_' + id, isApex: rarity === 5,
    elixirCost: rarity === 5 ? 6 : rarity === 4 ? 5 : 3,
    attackType: attacks[archetype], projectileKind: isPost(id) ? undefined : archetype === 'ranged' ? 'arrow' : 'magic',
    spawnCount: 1, isFlying: archetype === 'flying', canTargetAir: !isPost(id),
    buildingOnly: false, artillery: false, deathBomb: false, chargeTrait: false, assassinDash: false,
    tankTaunt: false, healerFollow: false, frost: false, zap: false,
  };
}
export const NEUTRAL_IDS = [144, 145] as const;
export const FACTION_STARTER_RED = { horde: 136, alliance: 244 } as const;
export const FACTION_TRIAL_RED = { horde: 151, alliance: 251 } as const;
export const DAY2_RED_ID = 144;
export const DAY3_RED_ID = 145;
export const redUnlockDay = (id: number) => (id === DAY2_RED_ID ? 2 : id === DAY3_RED_ID ? 3 : isExpansion(id) && UNITS[id].rarity === 5 ? 4 : 1);
const all = Object.values(UNITS);
export const ROSTER = {
  horde: all.filter((u) => u.faction === 'horde' || u.isNeutral),
  alliance: all.filter((u) => u.faction === 'alliance' || u.isNeutral),
};
const starters = (f: FactionId) =>
  ROSTER[f]
    .filter((u) => u.rarity === 1)
    .slice(0, 8)
    .map((u) => u.id);
export const STARTERS = { horde: starters('horde'), alliance: starters('alliance') };
// Three 2-elixir openers, faction commander and a guaranteed melee fifth draw.
// Campaign onboarding only. Enemy and general-purpose decks stay independent.
export const FIRST_BATTLE_DECK = {
  horde: [103, 104, 114, 136, 144, 122, 101, 150],
  alliance: [204, 206, 203, 244, 144, 247, 201, 240],
} as const;
export const GOLDEN_DECK = {
  horde: [103, 104, 108, 109, 122, 110, 111, 145],
  alliance: [204, 206, 207, 203, 220, 215, 214, 245],
};
export const RAID_BOSSES = { horde: [244, 245, 243, 237, 242, 240], alliance: [136, 145, 144, 135, 134, 142] };

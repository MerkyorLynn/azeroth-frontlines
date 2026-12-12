import { WarcraftArmorType, WarcraftAttackType } from '../types';

/**
 * Authentic Warcraft III Attack × Armor Damage Multiplier Matrix:
 * - 普通 (normal): 140% vs 中甲, 100% vs 轻甲, 75% vs 重甲, 45% vs 城防
 * - 穿刺 (pierce): 150% vs 轻甲 (+减速压制), 100% vs 中甲, 70% vs 重甲, 30% vs 城防
 * - 魔法 (magic):  160% vs 重甲, 85% vs 中甲, 75% vs 轻甲 (+奥术扰乱), 30% vs 城防
 * - 攻城 (siege):  185% vs 城防, 115% vs 中甲, 85% vs 重甲, 65% vs 轻甲
 */
export const WARCRAFT_COUNTER_MATRIX: Record<WarcraftAttackType, Record<WarcraftArmorType, number>> = {
  normal: {
    medium: 1.40,
    light: 1.00,
    heavy: 0.75,
    fort: 0.45,
  },
  pierce: {
    light: 1.50,
    medium: 1.00,
    heavy: 0.70,
    fort: 0.30,
  },
  magic: {
    heavy: 1.60,
    medium: 0.85,
    light: 0.75,
    fort: 0.30,
  },
  siege: {
    fort: 1.85,
    medium: 1.15,
    heavy: 0.85,
    light: 0.65,
  },
};

export const ATTACK_TYPE_META: Record<
  WarcraftAttackType,
  { label: string; short: string; icon: string; color: string; bestAgainst: string }
> = {
  normal: {
    label: '普通近战',
    short: '普通',
    icon: '⚔',
    color: '#f59e0b',
    bestAgainst: '克制中甲 (140%)',
  },
  pierce: {
    label: '穿刺远程',
    short: '穿刺',
    icon: '🏹',
    color: '#34d399',
    bestAgainst: '克制轻甲 (150%+减速)',
  },
  magic: {
    label: '魔法奥术',
    short: '魔法',
    icon: '🔮',
    color: '#60a5fa',
    bestAgainst: '克制重甲 (160%)',
  },
  siege: {
    label: '攻城重炮',
    short: '攻城',
    icon: '💣',
    color: '#f87171',
    bestAgainst: '克制主城城防 (185%)',
  },
};

export const ARMOR_TYPE_META: Record<
  WarcraftArmorType,
  { label: string; short: string; icon: string; color: string; desc: string }
> = {
  light: {
    label: '轻型护甲',
    short: '轻甲',
    icon: '🪶',
    color: '#38bdf8',
    desc: '对魔法减伤(75%)，惧怕穿刺火力(150%)',
  },
  medium: {
    label: '中型护甲',
    short: '中甲',
    icon: '🥋',
    color: '#a3e635',
    desc: '均衡机动护甲，惧怕近战刀斧突击(140%)',
  },
  heavy: {
    label: '重型板甲',
    short: '重甲',
    icon: '🛡',
    color: '#fbbf24',
    desc: '大幅减免普攻与箭矢，惧怕魔法轰击(160%)',
  },
  fort: {
    label: '要塞城防甲',
    short: '城防',
    icon: '🏰',
    color: '#e879f9',
    desc: '主城专属重型城防：大幅减免刀剑箭矢魔法(30%–45%)，唯攻城器械可重创(185%)！',
  },
};

export function getCounterMultiplier(attack: WarcraftAttackType, armor: WarcraftArmorType): number {
  return WARCRAFT_COUNTER_MATRIX[attack]?.[armor] ?? 1.0;
}

export function formatUnitCombatBadge(
  armor: Exclude<WarcraftArmorType, 'fort'>,
  attack: WarcraftAttackType
): string {
  return `${ARMOR_TYPE_META[armor].icon}${ARMOR_TYPE_META[armor].short}·${ATTACK_TYPE_META[attack].icon}${ATTACK_TYPE_META[attack].short}`;
}

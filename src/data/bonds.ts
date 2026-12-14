export interface HeroBond {
  name: string;
  ids: readonly number[];
  bonus: readonly number[];
  effect: string;
}

export const BONDS: readonly HeroBond[] = [
  { name: '暴风父子', ids: [245, 240], bonus: [226], effect: '攻疗盾 +15% · 满编并肩攻移速 +12%' },
  { name: '暗夜眷侣', ids: [238, 242], bonus: [227, 236], effect: '伤害 +15% 每秒回血 1.8% · 满编并肩射程 +0.45' },
  { name: '白银三杰', ids: [243, 237], bonus: [229], effect: '护盾 +15% 攻击 +14% · 满编并肩减伤 10%' },
  { name: '血契兄弟', ids: [134, 135], bonus: [143, 125], effect: '攻击 +16% 普攻汲取 10% · 满编并肩生命 +14%' },
  { name: '雷霆血蹄', ids: [127, 140], bonus: [126], effect: '生命 +18% 护盾抗控 · 满编并肩每秒回血 1.8%' },
  { name: '银月剑星', ids: [133, 142], bonus: [139], effect: '攻速与技能伤害 +15% · 满编并肩爆发 +18%' },
];

// A full formation retains skill haste even when only one member is alive.
export function formation(deck: readonly number[]) {
  const byId = new Map<number, { bond: HeroBond; full: boolean }>();
  for (const bond of BONDS) {
    if (!bond.ids.every(id => deck.includes(id))) continue;
    const thirds = bond.bonus.filter(id => deck.includes(id));
    const team = { bond, full: thirds.length > 0 };
    for (const id of [...bond.ids, ...thirds]) byId.set(id, team);
  }
  return byId;
}

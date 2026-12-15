// The first successful stage-five pairing suppresses the enemy flare once.
export const FIRST_BOND_WINDOW = 72;

export interface HeroBond {
  name: string;
  faction: 'alliance' | 'horde';
  stage: 5 | 6 | 7 | 8 | 11;
  foeTag: string;
  counterTip: string;
  ids: readonly number[];
  bonus: readonly number[];
  effect: string;
}

export const BONDS: readonly HeroBond[] = [
  {
    name: '暴风父子', faction: 'alliance', stage: 5, foeTag: '首领试锋消耗阵',
    ids: [245, 240], bonus: [226], effect: '攻疗盾 +15% · 满编并肩攻移速 +12%',
    counterTip: '瓦里安扛住首领，安度因在后排续疗，等敌军力竭再反推',
  },
  {
    name: '暗夜眷侣', faction: 'alliance', stage: 6, foeTag: '黑石重甲铁壁阵',
    ids: [238, 242], bonus: [227, 236], effect: '伤害 +15% 每秒回血 1.8% · 满编并肩射程 +0.45',
    counterTip: '月火与自然魔法击穿重甲，持续回血顶住攻城慢推',
  },
  {
    name: '白银三杰', faction: 'alliance', stage: 7, foeTag: '暗影双路疾袭阵',
    ids: [243, 237], bonus: [229], effect: '护盾 +15% 攻击 +14% · 满编并肩减伤 10%',
    counterTip: '圣盾接住冲锋，分路拦截刺客，保护后排反打',
  },
  {
    name: '血契兄弟', faction: 'horde', stage: 5, foeTag: '首领试锋消耗阵',
    ids: [134, 135], bonus: [143, 125], effect: '攻击 +16% 普攻汲取 10% · 满编并肩生命 +14%',
    counterTip: '萨尔和格罗玛什并肩吸血续战，扛过首领攻势再反推',
  },
  {
    name: '雷霆血蹄', faction: 'horde', stage: 7, foeTag: '暗影双路疾袭阵',
    ids: [127, 140], bonus: [126], effect: '生命 +18% 护盾抗控 · 满编并肩每秒回血 1.8%',
    counterTip: '牛头父子加血抗控，分守两桥拦截冲锋和刺客',
  },
  {
    name: '银月剑星', faction: 'horde', stage: 6, foeTag: '黑石重甲铁壁阵',
    ids: [133, 142], bonus: [139], effect: '攻速与技能伤害 +15% · 满编并肩爆发 +18%',
    counterTip: '索兰莉安施法破重甲，萨穆罗切入后排拆攻城车',
  },
  {
    name: '洛萨之子', faction: 'alliance', stage: 8, foeTag: '风暴空骑攻城阵',
    ids: [235, 234], bonus: [233], effect: '对空与远程伤害 +16% · 满编并肩攻速 +12% 护盾 +10%',
    counterTip: '超远穿刺 + 冰奥双制空锁死飞兵，洛萨重甲顶住攻城火力',
  },
  {
    name: '邪能之血', faction: 'horde', stage: 8, foeTag: '风暴空骑攻城阵',
    ids: [138, 148], bonus: [128], effect: '对空与技能伤害 +16% · 满编并肩生命 +12% 击杀回血 10%',
    counterTip: '古尔丹邪能范围制空破甲，深渊巨坦扛炮、刃拳突进拆攻城器',
  },
  {
    name: '日怒鲜血', faction: 'horde', stage: 11, foeTag: '龙火圣契阵',
    ids: [151, 153], bonus: [152], effect: '法术与穿刺伤害 +16% · 满编并肩凤凰卵护盾 +25% 汲取 +10%',
    counterTip: '兰娜联结前排，凯尔用烈焰引爆人群，祖尔的回斧追击后排神官',
  },
  {
    name: '龙火圣契', faction: 'alliance', stage: 11, foeTag: '日怒鲜血阵',
    ids: [251, 253], bonus: [252], effect: '治疗、护盾与魔法伤害 +16% · 满编并肩冷却再减 10% 复生附盾',
    counterTip: '赤龙女皇吐息护住前排，麦迪变形打断集火，怀特救回阵亡主力',
  },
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

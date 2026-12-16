import type { Archetype, UnitDefinition } from '../types';
import { isPost, UNITS } from './units';
import { SKILLS } from './skills';

export const cardWings = ['战技', '坚守', '奇谋'];
export const commandWings = ['王城守卫', '战场补给', '五军统御'];
import { MAX_LEVEL } from './economy';
export const lit = (mask: number, i: number) => !!(mask & (1 << i));
export const countLit = (mask: number) => mask.toString(2).split('1').length - 1;
export const FULL_CARD = 0xfff,
  FULL_COMMAND = 0x3ffff,
  POWER_CAP = 2.55;

// Multiply independent progression tracks before the six garrison upgrades.
// Keep fractional deck levels and talent counts until the final displayed stats.
export function strongholdStats(
  level: number, coreNodes: number, command: number,
  opts: { bastion?: boolean; fortifiedGuards?: boolean } = {},
) {
  const rank = (Math.min(MAX_LEVEL, Math.max(1, level)) - 1) / (MAX_LEVEL - 1);
  const core = Math.min(12, Math.max(0, coreNodes)) / 12;
  const stars = countLit(command & FULL_COMMAND) / 18;
  const hpMult = (1 + .64 * rank) * (1 + .46 * core) * (1 + .12 * stars);
  const atkMult = (1 + .45 * rank) * (1 + .25 * core);
  return {
    hpMult, atkMult,
    guard: {
      hp: Math.round(2100 * hpMult * (lit(command, 0) ? 1.12 : 1) * (opts.fortifiedGuards ? 1.10 : 1)),
      atk: Math.round(74 * atkMult),
      interval: .96 / (lit(command, 1) ? 1.10 : 1),
    },
    king: {
      hp: Math.round(3600 * hpMult * (lit(command, 4) ? 1.15 : 1) * (opts.bastion ? 1.18 : 1)),
      atk: Math.round(104 * atkMult * (lit(command, 5) ? 1.10 : 1)),
      interval: 1.1,
    },
  };
}

export const xpAt = (level: number) => 80 * (level - 1) + 5 * (level - 1) * (level - 2);
export function levelAt(xp: number) {
  let level = 1;
  while (level < 30 && xp >= xpAt(level + 1)) level++;
  return level;
}

type Talent = [string, string];
const command: Talent[] = [
  ['石垒', '左右守卫塔生命 +12%'],
  ['连弩', '守卫塔射速 +10%'],
  ['霜箭', '守卫塔减速 16%，持续 1.3 秒'],
  ['灼羽', '守卫塔造成 22% 范围伤害'],
  ['铁门', '主堡生命 +15%，任一守卫塔生命低于 65% 时提前协防'],
  ['重炮', '主堡攻击 +10%，炮击溅射半径 +0.6 格'],
  ['泉源', '初始圣水 +1'],
  ['回流', '圣水回复 +2%'],
  ['蓄能', '加时开始时补充 1 圣水'],
  ['奔流', '双倍期间圣水回复再 +2%'],
  ['绝境', '进入加时，存活塔获得 5% 护盾'],
  ['先锋', '援军入场获得短暂抗击退'],
  ['步战', '近战移速 +6%'],
  ['鹰眼', '远程射程 +0.25 格'],
  ['奥术', '魔法溅射半径 +8%'],
  ['火炮', '工程爆炸半径 +0.3 格'],
  ['御风', '飞行移速 +6%'],
  ['统帅', '攻血 +4% 攻速 +2% · 高阶过桥强袭'],
];
// Each row specializes the same four positions in the three branches.
function specialties(u: UnitDefinition): Talent[] {
  const spec: Record<Archetype, Talent[]> = {
    melee: [
      u.chargeTrait
        ? ['雷奔', '冲锋蓄势从 1.8 秒降至 1.4 秒']
        : u.assassinDash
          ? ['追影', '突袭距离 +1.2 格']
          : ['横斩', '普攻解锁 360° 顺劈'],
      ['铁卫', u.tankTaunt ? '嘲讽半径 +1 格' : '近身嘲讽敌军'],
      ['旋刃', '顺劈半径 +0.55 格，解锁环斩'],
      ['破阵', '首次接敌击晕 0.25 秒'],
    ],
    ranged: [
      ['渡河狙击', '射程 +0.45 格'],
      ['游击', '后跳冷却缩短至 4 秒'],
      ['穿云', '后跳距离 +0.6 格'],
      ['缚足', '穿刺减速对所有地面兵生效'],
    ],
    magic: [
      ['奥爆', u.splashRadius ? '普攻溅射半径 +15%' : '单体普攻，战技范围固定'],
      u.healerFollow ? ['祝祷', '随队治疗范围从 4 格扩大至 5 格']
        : u.frost ? ['凝霜', '天生冰缓 28%，同类效果不叠加']
        : ['威压', '普攻减速 28%，持续 1.35 秒'],
      u.healerFollow ? ['余晖', '随队治疗间隔从 1.9 秒缩至 1.6 秒']
        : u.frost ? ['余寒', '冰缓延长 0.6 秒']
        : [SKILLS[u.id].action === 'heal_wave' ? '余韵' : '余震', '点亮威压后，减速延长 0.6 秒'],
      u.healerFollow ? ['圣域', '随队治疗额外惠及至多 3 名友军']
        : ['雷击', u.zap ? '天生每击打断 0.35 秒，不叠加' : '每第 3 击打断 0.35 秒'],
    ],
    siege: [
      ['蚀甲', '击中建筑使护甲破损 2 秒，友军普攻受益'],
      ['铆接', '受到的击退减半'],
      [u.deathBomb ? '引信' : '震荡', u.deathBomb ? '亡语爆破半径 +0.8 格' : '对城防射程 +0.45 格'],
      ['震地', '攻击使目标周围地面敌军减速'],
    ],
    flying: [
      ['俯冲', '入场移速 +20%，持续 3 秒'],
      ['霞光', '空中护盾提升至 4%，与护佑合计上限 4%'],
      u.buildingOnly ? ['俯瞰', '对城防射程 +0.45 格'] : ['猎空', '对空索敌距离 +2 格'],
      u.buildingOnly ? ['震爆', '每第 3 击使塔旁地面守军减速'] : ['狂风', '每第 3 击使敌军减速'],
    ],
  };
  return spec[u.archetype];
}
// Posts cannot attack, move, heal, or refund elixir on expiry. Their upgrades
// extend the area held or increase the damage needed to cut a pulse short.
export const postRadius = (mask: number) =>
  (36 + 2 * (Number(lit(mask, 1)) + Number(lit(mask, 5)) + Number(lit(mask, 9)) + Number(lit(mask, 11)))) / 10;
function cardNodes(u: UnitDefinition): Talent[] {
  if (isPost(u.id)) return [
    ['夯土', '耐久 +3%'], ['传声', '光环半径 +0.2 格'], ['补强', '耐久 +3%'],
    [SKILLS[u.id].name, '脉冲间隔缩短 22%'],
    ['基石', '耐久 +3%'], ['回音', '光环半径 +0.2 格'], ['铆接', '耐久 +3%'], ['固守', '耐久 +3%'],
    ['锻钢', '耐久 +3%'], ['号令', '光环半径 +0.2 格'], ['堡垒', '耐久 +3%'], ['战域', '光环半径 +0.2 格'],
  ];

  const [a, b, c, d] = specialties(u);
  return [
    ['磨砺', '攻击 +5%'],
    a,
    ['急速', '攻速 +5%'],
    [SKILLS[u.id].name, u.rarity > 1 ? '招牌技能冷却缩短 22%' : '解锁技能 · ' + SKILLS[u.id].cd + ' 秒冷却'],
    ['甲胄', '生命 +6%'],
    b,
    ['步伐', '移动速度 +5%'],
    ['护佑', '入场获得 3% 护盾'],
    ['军威', '生命与攻击各 +3%'],
    c,
    d,
    ['亡语回响', '阵亡返还 1 点圣水'],
  ];
}
export function tree(id: number) {
  const tiers = id ? 4 : 6;
  return (id ? cardNodes(UNITS[id]) : command).map(([name, desc], index) => {
    const tier = (index % tiers) + 1;
    return {
      name,
      desc,
      index,
      tier,
      wing: Math.floor(index / tiers),
      cost: [1, 2, 3, 5, 7, 9][tier - 1],
      capstone: tier === tiers,
    };
  });
}

// Charge, armor counters and area coverage are tactical properties of the attack.
// Bound progression on a single target, even during temporary buffs. Count shields as HP.
interface ComputedStats {
  levelMult: number;
  finalHp: number;
  finalAtk: number;
  interval: number;
  shield: number;
  finalAtkSpeedBoost: number;
  power: number;
  withShield: number;
}
export function combatStats(
  u: UnitDefinition,
  level: number,
  mask = 0,
  command = 0,
  speedBuff = 0,
  shred = false,
  ward = 0,
  out?: ComputedStats,
) {
  const levelMult = level >= MAX_LEVEL ? 1.348 : 1 + (Math.max(1, Math.min(MAX_LEVEL, level)) - 1) * 0.348 / (MAX_LEVEL - 1);
  const general = lit(command, 17) ? 0.04 : 0;
  if (isPost(u.id)) {
    const stats = out ?? {} as ComputedStats;
    const durability = Math.min(1.68, levelMult * (1 + general + .03 * countLit(mask & 0x5d5)));
    stats.levelMult = levelMult;
    stats.finalHp = u.baseHp * durability;
    stats.finalAtk = stats.finalAtkSpeedBoost = stats.shield = 0;
    stats.interval = u.atkInterval * (lit(mask, 3) ? .78 : 1);
    // Compare durability × area rather than dividing by zero attack damage.
    stats.power = stats.withShield = durability * (postRadius(mask) / u.attackRange) ** 2;
    return stats;
  }
  const hp = Math.min(1.68, levelMult * (1 + general + (lit(mask, 4) ? 0.06 : 0) + (lit(mask, 8) ? 0.03 : 0)));
  const entry = (lit(mask, 7) ? 0.03 : 0) + (u.isFlying && lit(mask, 5) ? 0.04 : 0);
  const shield = Math.min(1.68 - hp, hp * Math.min(0.04, Math.max(entry, ward)));
  const attack = Math.min(
    1.58,
    levelMult * (1 + general + (lit(mask, 0) ? 0.05 : 0) + (lit(mask, 8) ? 0.03 : 0)) * (shred ? 1.04 : 1),
    POWER_CAP / (hp + shield),
  );
  const rate = Math.min(
    1.22,
    1 + (lit(command, 17) ? 0.02 : 0) + (lit(mask, 2) ? 0.05 : 0) + speedBuff,
    POWER_CAP / ((hp + shield) * attack),
  );
  const finalHp = u.baseHp * hp,
    finalAtk = u.baseAtk * attack,
    interval = u.atkInterval / rate;
  const stats = out ?? {} as ComputedStats;
  stats.levelMult = levelMult;
  stats.finalHp = finalHp;
  stats.finalAtk = finalAtk;
  stats.interval = interval;
  stats.shield = shield * u.baseHp;
  stats.finalAtkSpeedBoost = rate - 1;
  stats.power = ((finalHp / u.baseHp) * (finalAtk / interval)) / (u.baseAtk / u.atkInterval);
  stats.withShield = (hp + shield) * attack * rate;
  return stats;
}
export function verifyPowerCeiling() {
  const rows = Object.values(UNITS).map((u) => {
    const s = combatStats(u, MAX_LEVEL, FULL_CARD, FULL_COMMAND);
    const buffed = combatStats(u, MAX_LEVEL, FULL_CARD, FULL_COMMAND, 0.2, true, 0.03);
    const pass =
      [s, buffed].every(
        (v) =>
          v.finalHp + v.shield <= u.baseHp * 1.68 + 1e-8 &&
          v.finalAtk <= u.baseAtk * 1.58 + 1e-8 &&
          v.finalAtkSpeedBoost <= 0.220000001 &&
          v.power < 2.85 &&
          v.withShield <= POWER_CAP + 1e-9,
      ) && s.power >= 2.45 - 1e-9;
    return { id: u.id, ...s, peak: buffed.withShield, pass };
  });
  return {
    pass: rows.length === 108 && rows.every((r) => r.pass),
    count: rows.length,
    cap: POWER_CAP,
    min: Math.min(...rows.map((r) => r.power)),
    max: Math.max(...rows.map((r) => r.power)),
    maxBuffed: Math.max(...rows.map((r) => r.peak)),
    rows,
  };
}

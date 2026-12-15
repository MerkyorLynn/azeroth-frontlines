import {
  SKILLS,
  hasSignature,
  skillCooldown,
  secondaryScale,
  lineScale,
  lineSkills,
  silenceSeconds,
  stormDelay,
  stormPower,
  frostDuration,
  demonDuration,
  leech,
} from './skills';
import { postRadius } from './talents';
import { isPost, UNITS } from './units';
import { tips } from './cardTips';
import type { FactionId } from '../types';

const pct = (factor: number) => Number((factor * 100).toFixed(1)) + '%';
const passives: Record<number, string> = {
  122: '每次命中附毒，持续造成 3 次攻击力 18% 的伤害。',
  127: '首次濒死时恢复 48% 生命，无敌 0.65 秒。',
  130: '斩杀生命低于 24% 的敌兵。击杀后立即重置攻击和战技冷却，恢复 22% 生命。',
  133: '带镜像入场，潜行最多 5 秒。首次攻击现身，主目标伤害翻倍。',
  134: '幽灵狼随行。普通攻击也能打断 0.35 秒。',
  135: '首次濒死时保留 1 点生命，无敌 1.8 秒。',
  136: '部署时召唤 3 名亡灵，两名前卫、一名后排。',
  143: '部署时带战熊米莎同行。',
  144: '部署时召唤一名冰霜死灵。',
  145: '沿地面突进切入同岸后排，也能攻击飞兵。',
  149: '每次命中附加 3 次灼烧，每次造成攻击力 29% 的伤害。',
  151: '凤凰首次阵亡会落成可攻击的卵。守住 3 秒就能令它满血重生，并灼烧周围敌人。每只仅限一次。',
  152: '生命越少攻速越快，最多提高 60%。首次受到致命伤时锁住 1 点生命，持续 2.5 秒。',
  154: '固定支点，不攻击、不移动，持续损耗生命，最多驻场 14 秒。可吸引攻城火力。',
  254: '固定支点，不攻击、不移动，持续损耗生命，最多驻场 14 秒。可吸引攻城火力。',
  232: '部署时召唤发条卫士。',
  233: '部署时带禁卫同行。',
  238: '部署时召唤树人。',
  244: '部署时召唤水元素，水元素命中使目标减速 24%，持续 1.3 秒。',
  246: '需要 1.4 秒架炮准备。',
  248: '敌方法术攻击无法选中或伤害它。',
  250: `每次攻击穿透沿途地面兵，对次要目标造成攻击力 ${pct(lineScale)} 的伤害。`,
};
function bonus(id: number) {
  const extra: string[] = [];
  const add = (ids: number[], line: string) => {
    if (ids.includes(id)) extra.push(line);
  };
  add([123, 217, 225, 229, 241, 248], '自身减伤 35%，持续 2.4 秒。');
  add([121, 128, 139, 218, 226], '自身攻速提高 17%，持续 2.4 秒。');
  add([237], '自身无敌 1.25 秒。');
  add([243], '恢复自身 15% 最大生命。');
  add([239], '半径 5.5 内的友军额外恢复 9% 最大生命。');
  add([233, 242], '半径 5.5 内的友军攻速提高 12%，持续 3 秒。');
  add([142, 240], '同时刷新至多 3% 最大生命的护盾，受成长上限限制。');
  add([138, 236, 150, 146], '追加 3 段持续伤害，每段为攻击力的 18%。');
  add([120, 147, 246], '使防御塔破甲 2.5 秒。');
  add([127, 134, 232, 241, 243], '击晕命中的敌兵 0.65 秒。');
  add(
    [244],
    `首波击晕敌兵 0.8 秒。每隔 ${stormDelay} 秒在原地追加一波，共两波，每波造成攻击力 ${pct(stormPower)} 的伤害并减速 48%。`,
  );
  add([148], '将正面的敌兵击退 1.35 格并打断 0.5 秒。');
  add([136, 116, 222], `沉默命中的敌兵 ${silenceSeconds} 秒，阻止其施放战技。`);
  add([119, 132, 141, 226, 129], '命中的敌兵受到 3 次灼烧，每次为攻击力的 15%。');
  add([117, 140, 220, 224, 231], '击晕命中的敌兵 0.62 秒。');
  add([223, 227, 125], '敌兵移速降低 32%，持续 2 秒。');
  add([126], '命中的敌兵伤害降低 36%，持续 3 秒。');
  add([238, 239], '命中的敌兵定身 1.65 秒。');
  add([144], `命中减速 48%，持续 2 秒。冰域随身 ${frostDuration} 秒，每 0.5 秒对近身敌兵造成攻击力 13% 的伤害并减速。`);
  add([145], `变身 ${demonDuration} 秒，对敌兵造成伤害时，按穿过护盾的伤害量回复 ${pct(leech)} 生命。`);
  add([234], '主目标再受 25% 攻击伤害，落点 2.8 格内的敌兵减速 48%，持续 2 秒。');
  return extra.join('');
}

function active(id: number, mask: number, command: number) {
  const u = UNITS[id],
    s = SKILLS[id];
  switch (id) {
    case 151:
      return `向敌军密集处降下半径 ${s.radius} 格的火柱，并召唤一只可对空、对地的烈焰凤凰。`;
    case 152:
      return '朝目标掷出穿透敌阵的回旋斧。去程和回程各造成攻击力 85% 的伤害，站在路径上的敌人会被击中两次。';
    case 153:
      return '联结目标和附近一名敌人 4 秒，一方受到伤害时将 30% 传给另一方。周围友军同时获得 10% 生命汲取，持续 4 秒。';
    case 154:
      return `周围 ${postRadius(mask).toFixed(1)} 格内的友军攻速和移速提高 ${s.buffSpd}%。多座图腾的加速取最高值。`;
    case 251:
      return '沿目标方向喷吐龙焰，灼烧沿途敌人，同时治疗沿途友军并赋予龙鳞盾。护盾最多达到各自最大生命的 15%。';
    case 252:
      return `渡鸦弹射最多命中 ${s.count} 个目标。威胁最高的非首领精锐变形 2.2 秒，禁攻禁技，移速减半，承伤提高 25%。结束后 1 秒内免疫再次变形。`;
    case 253:
      return '惩击敌军并为友军恢复 15% 最大生命。唤回 6 秒内阵亡的最高价值队友，在身旁以半血复生。每名队友限一次，召唤物和支点除外。';
    case 254:
      return `周围 ${postRadius(mask).toFixed(1)} 格内的友军承伤降低 16%，每次脉冲净化减速和沉默。多面战旗的减伤取最高值。`;
  }
  if (u.buildingOnly)
    return (
      (
        {
          109: '对建筑重击，不波及守军。',
          114: '投掷炸药攻击建筑，阵亡爆炸单独结算。',
          120: '对建筑发动图腾重击。',
          147: '从空中投弹，只攻击建筑。',
          149: '对塔泼洒液态烈火，刷新灼烧。',
          150: '从远处向建筑投出熔岩巨石。',
          203: '直接冲击建筑，无法击晕守军。',
          219: '近距离轰击建筑，阵亡仍会爆炸。',
          246: '远程炮击建筑。',
        } as Record<number, string>
      )[id] + bonus(id)
    );
  if (s.action === 'heal_wave')
    return (
      `为自身周围 ${s.radius ?? 4} 格内最多 ${s.count ?? 3} 名友军各恢复其最大生命的 ${s.healPct ?? 10}%。${s.buffSpd ? '攻速提高 ' + s.buffSpd + '%，持续 3 秒。' : ''}` +
      bonus(id)
    );
  if (lineSkills.includes(id) || id === 250)
    return (
      `穿透前方直线${id === 136 ? '及落点周围 2.35 格内' : ''}的敌兵，每个次要目标受到攻击力 ${pct(lineScale)} 的伤害，重叠只算一次。` +
      bonus(id)
    );
  if (s.action === 'chain' && s.count === 1)
    return (
      (u.canTargetAir ? '瞄准单个地面或空中目标，伤害与普通攻击相同，不会弹射。' : '贴身锤击单个地面目标，不会弹射。') +
      bonus(id)
    );
  const cleave =
    u.archetype === 'melee' &&
    (mask & 512 || (mask & 2 && !u.assassinDash && !u.chargeTrait) || [121, 128, 135, 137, 144, 148, 245].includes(id));
  const center = s.action === 'stomp' || s.action === 'whirlwind' || cleave ? '自身' : '目标';
  const where = id === 148 ? '前方' : center + '周围';
  const splash = cleave ? 1.55 + (mask & 512 ? 0.55 : 0) : u.splashRadius;
  const radius = Number(
    Math.max(
      s.radius ?? 2,
      u.archetype === 'magic' ? splash * (mask & 2 ? 1.15 : 1) * (command & 16384 ? 1.08 : 1) : splash,
    ).toFixed(2),
  );
  const shape =
    s.action === 'chain'
      ? '连击'
      : s.action === 'whirlwind'
        ? '旋击'
        : s.action === 'bombard'
          ? '轰击'
          : s.action === 'stomp'
            ? '震击'
            : '横扫';
  const hit = `${shape}${where} ${radius} 格内的敌兵${s.count ? '，连同主目标最多命中 ' + s.count + ' 个目标' : ''}。次要目标受到攻击力 ${pct(secondaryScale(s))} 的伤害。`;
  const interrupt = s.action === 'stomp' && ![117, 127, 140, 224, 231, 243].includes(id) ? '打断主目标 0.3 秒。' : '';
  return hit + interrupt + (s.selfHealPct ? '恢复自身 ' + s.selfHealPct + '% 最大生命。' : '') + bonus(id);
}
export function fieldGuide(id: number, mask: number, faction: FactionId, command = 0) {
  const u = UNITS[id],
    spec = SKILLS[id],
    trained = !!(mask & 8);
  const [role, ally, play, caution] = tips[id];
  const partner = ally || (id === 144 ? (faction === 'horde' ? 105 : 206) : faction === 'horde' ? 103 : 216);
  const traits = [passives[id]];
  if (u.chargeTrait) traits.push(`连续助跑 ${mask & 2 ? 1.4 : 1.8} 秒后首击双倍，打断 0.4 秒。`);
  if (u.assassinDash && id !== 145) traits.push('可突进至同岸远程敌人身边。');
  if (u.deathBomb)
    traits.push(
      `阵亡时爆炸，对 ${Number((2.15 + (mask & 512 ? 0.8 : 0) + (command & 32768 ? 0.3 : 0)).toFixed(2))} 格内的地面敌军与建筑造成攻击力 135% 的伤害。`,
    );
  if (u.healerFollow)
    traits.push(
      `随前排推进，进入自身射程才停步攻击。每 ${mask & 512 ? 1.6 : 1.9} 秒为 ${mask & 32 ? 5 : 4} 格内生命比例最低的非治疗友军恢复攻击力的 110%。`,
    );
  if (u.attackType === 'pierce') traits.push('命中轻甲敌兵时使其减速 18%，持续 1.2 秒。');
  if (u.tankTaunt) traits.push('吸引近处守军的注意。');
  if (u.frost) traits.push(`命中附带 28% 冰霜减速，持续 ${mask & 512 ? 1.95 : 1.35} 秒。`);
  if (u.artillery && !u.buildingOnly) traits.push('命中击退敌兵。');
  if (u.zap && id !== 134) traits.push('攻击可打断 0.35 秒。');
  if (u.spawnCount === 2) traits.push('每次部署两名士兵，面板显示单兵数值。');
  return {
    role,
    partner,
    play: id === 144 ? faction === 'horde'
      ? '等地面兵挤上桥，巫妖王贴身开冰域。两名暗矛猎头留在己岸，趁减速集中投矛。'
      : '等地面兵挤上桥，让巫妖王在桥尾拦住前排。暗夜哨兵从塔侧弹射，兼顾飞兵。' : play,
    caution,
    trait: traits.filter(Boolean).join(''),
    name: spec.name,
    enabled: hasSignature(u.rarity, trained),
    cooldown: Number(skillCooldown(spec, u.rarity, trained).toFixed(2)),
    effect: active(id, mask, command),
    range: isPost(id) ? postRadius(mask) : Number(
      (u.attackRange + (u.archetype === 'ranged' ? (mask & 2 ? 0.45 : 0) + (command & 8192 ? 0.25 : 0) : 0)).toFixed(2),
    ),
  };
}

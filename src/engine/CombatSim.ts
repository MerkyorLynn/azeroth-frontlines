import { findArena, ladderArena, stageArena, type Arena, type ArenaId } from '../data/arenas';
import { matchRewards } from '../data/economy';
import { getCounterMultiplier } from '../data/counterMatrix';
import { SKILLS } from '../data/skills';
import { GOLDEN_DECK, RAID_BOSSES, UNITS, opposite } from '../data/units';
import { combatStats, lit } from '../data/talents';
import type { PlayerStore } from '../state/PlayerStore';
import type {
  BattleDamageEntry,
  BattleMode,
  BattleSettlementReport,
  FactionId,
  UnitDefinition,
  WarcraftArmorType,
} from '../types';
import {
  EDGE_X,
  EDGE_Z,
  KING_Z,
  PRINCESS_Z,
  BANK,
  BRIDGE_X,
  clampGroundPositionOutOfRiver,
  clamp,
  distance,
  laneAt,
  displace,
  waypoint,
  type Point,
} from './geometry';

export type Side = 0 | 1;
export interface BattleOptions {
  mode?: BattleMode;
  stage?: number;
  stageNumber?: number;
  faction?: FactionId;
  arenaId?: ArenaId;
  bossId?: number;
  location?: string;
  ai?: boolean;
}
export type Effect = {
  kind: 'ring' | 'shot' | 'flare' | 'heal' | 'hit' | 'banner';
  from: Point;
  to?: Point;
  color: string;
  text?: string;
  size?: number;
};
export const other = (i: Side): Side => (i ? 0 : 1);
export const tint = (f: FactionId) => (f === 'horde' ? '#ff5735' : '#48caff');
export const factionTitle = (f: FactionId) => (f === 'horde' ? '部落远征' : '联盟北伐');
export const names = {
  campaign: '远征',
  arena: '天梯竞技',
  practice: '练习对决',
  boss_raid: '首领竞技场',
  chess: '皇家战棋',
};
const towerNames = ['左守卫塔', '右守卫塔', '国王主堡'];
const vanguards = { horde: [103, 104, 110, 108], alliance: [204, 206, 215, 207] };
const levelMean = (d: number[], store: PlayerStore) =>
  Math.round(d.reduce((n, id) => n + store.level(id), 0) / d.length);
function entry(key: string, unitId: number, name: string): BattleDamageEntry {
  return { key, unitId, name, damageDealt: 0, damageTaken: 0, siegeDamage: 0, healingDone: 0, kills: 0 };
}
export class Actor {
  hp = 0;
  maxHp = 0;
  shield = 0;
  armor: WarcraftArmorType = 'fort';
  unit?: UnitDefinition;
  ledger?: BattleDamageEntry;
  active = true;
  level = 1;
  mask = 0;
  command = 0;
  boss = false;
  reinforcement = false;
  atk = 0;
  speed = 0;
  range = 0;
  interval = 1;
  lane: number;
  crossing = 0;
  cd = 0;
  skillCD = 0;
  stepCD = 0;
  dashCD = 0;
  healCD = 0;
  run = 0;
  stun = 0;
  slow = 0;
  slowTime = 0;
  stealth = 0;
  summonName = '';
  summonScale = 1;
  revived = false;
  invulnerable = 0;
  root = 0;
  silence = 0;
  weaken = 0;
  armorTime = 0;
  burn?: { source: Actor; damage: number; next: number; remaining: number };
  haste = 0;
  buff = 0;
  buffTime = 0;
  shred = 0;
  flash = 0;
  swing = 0;
  moving = false;
  right = true;
  turn = 1;
  age = 0;
  stride = 0;
  vx = 0;
  vz = 0;
  lungeX = 0;
  lungeZ = -1;
  strikes = 0;
  constructor(
    public side: Side,
    public x: number,
    public z: number,
    public type: 'king' | 'guard' | 'unit',
  ) {
    this.right = !side;
    this.lane = laneAt(x);
  }
  get isFlying() {
    return !!this.unit?.isFlying;
  }
  get charged() {
    return !!this.unit?.chargeTrait && this.run >= (this.has(1) ? 1.4 : 1.8);
  }
  has(index: number) {
    return lit(this.mask, index);
  }
  cmd(index: number) {
    return lit(this.command, index);
  }
}

export class CombatSim {
  arena: Arena;
  readonly stage: number;
  readonly mode: BattleMode;
  readonly factions: [FactionId, FactionId];
  readonly towers: Actor[] = [];
  readonly keeps: Actor[] = [];
  readonly units: Actor[] = [];
  readonly ledger = new Map<string, BattleDamageEntry>();
  readonly deck: number[];
  readonly queues: [number[], number[]];
  readonly elixir = [5, 5];
  readonly spent = [0, 0];
  readonly crowns: [number, number] = [0, 0];
  readonly usedArrow = [false, false];
  readonly bossId: number;
  readonly boss: boolean;
  readonly title: string;
  readonly average: number;
  readonly command: number;
  elapsed = 0;
  phase: 'combat' | 'settled' = 'combat';
  overtime = false;
  result?: BattleSettlementReport;
  onFx?: (e: Effect) => void;
  onWeapon?: (u?: UnitDefinition) => void;
  private nextAI = 1.6;
  private pushLane = -BRIDGE_X;
  private follow = false;
  private readonly matchId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  constructor(
    readonly store: PlayerStore,
    readonly opts: BattleOptions = {},
  ) {
    this.mode = opts.mode ?? 'campaign';
    this.stage = clamp(
      Math.trunc(opts.stage ?? opts.stageNumber ?? store.army.stage) || 1,
      1,
      Number.MAX_SAFE_INTEGER - 1,
    );
    const f = store.faction,
      foe = opposite(f);
    this.factions = [f, foe];
    this.arena = opts.arenaId
      ? findArena(opts.arenaId)
      : this.mode === 'arena'
        ? ladderArena(store.army.rating)
        : stageArena(this.stage);
    this.boss = this.stage % 5 === 0 || this.mode === 'boss_raid';
    this.bossId =
      opts.bossId && UNITS[opts.bossId]?.faction === foe
        ? opts.bossId
        : RAID_BOSSES[f][Math.max(0, Math.floor(this.stage / 5) - 1) % 6];
    this.deck = store.deck.slice();
    this.average = levelMean(this.deck, store);
    this.queues = [this.deck.slice(), [...GOLDEN_DECK[foe]]];
    if (this.boss) {
      const q = this.queues[1],
        i = q.indexOf(this.bossId);
      if (i >= 0) [q[i], q[2]] = [q[2], q[i]];
      else {
        q[7] = q[2];
        q[2] = this.bossId;
      }
    }
    this.command = store.army.command;
    this.title =
      this.mode === 'campaign'
        ? factionTitle(f) + ' · 第 ' + this.stage + ' 关'
        : this.mode === 'boss_raid'
          ? '首领 · ' + UNITS[this.bossId].name
          : (opts.location ?? names[this.mode]);
    if (lit(this.command, 6)) this.elixir[0]++;
    for (const side of [0, 1] as const) {
      for (let i = 0; i < 3; i++) {
        const king = i === 2;
        const a = new Actor(
          side,
          king ? 0 : (i ? 1 : -1) * BRIDGE_X,
          (side ? -1 : 1) * (king ? KING_Z : PRINCESS_Z),
          king ? 'king' : 'guard',
        );
        a.command = side ? 0 : this.command;
        a.maxHp = a.hp = king ? (a.cmd(4) ? 3780 : 3600) : a.cmd(0) ? 2184 : 2100;
        a.active = !king;
        a.atk = king ? 104 : 74;
        a.interval = king ? 1.1 : 0.96 / (a.cmd(1) ? 1.05 : 1);
        a.range = king ? 6.4 : 7.15;
        if (!side) a.ledger = this.record('tower' + i, 0, towerNames[i]);
        if (king) this.keeps.push(a);
        this.towers.push(a);
      }
    }
    for (const id of this.deck) this.record('card' + id, id, UNITS[id].name);
  }
  get queue() {
    return this.queues[0];
  }
  get energy() {
    return this.elixir[0];
  }
  get usedSkyArrowThisMatch() {
    return this.usedArrow[0];
  }
  get remaining() {
    return Math.max(0, (this.overtime ? 180 : 120) - this.elapsed);
  }
  private record(key: string, id: number, name: string) {
    if (!this.ledger.has(key)) this.ledger.set(key, entry(key, id, name));
    return this.ledger.get(key)!;
  }
  private banner(text: string, color = '#ffda8a') {
    this.onFx?.({ kind: 'banner', from: this.keeps[0], text, color });
  }
  private ring(from: Point, color: string, size = 1) {
    this.onFx?.({ kind: 'ring', from, color, size });
  }
  spawn(side: Side, id: number, x: number, z: number, reinforcement = false, summonName = '') {
    const u = UNITS[id];
    if (this.result || !u || (!u.isNeutral && !summonName && u.faction !== this.factions[side]) || !Number.isFinite(x + z))
      return;
    const a = new Actor(side, x, z, 'unit');
    a.unit = u;
    a.reinforcement = reinforcement;
    a.summonName = summonName;
    a.boss = !!(this.boss && side && id === this.bossId && !reinforcement);
    a.command = side || reinforcement ? 0 : this.command;
    a.mask = side || reinforcement ? 0 : this.store.data[u.faction].cards[id].mask;
    const enemyLevel = clamp(1 + Math.floor((this.stage - 1) / 2), 1, 30);
    a.level = side ? enemyLevel : reinforcement ? this.average : this.store.level(id);
    const stats = combatStats(u, a.level, a.mask, a.command);
    a.hp = a.maxHp = stats.finalHp;
    a.shield = stats.shield;
    a.armor = u.armorType;
    a.atk = stats.finalAtk;
    a.interval = stats.interval;
    a.range = u.attackRange + (u.archetype === 'ranged' ? (a.has(1) ? 0.45 : 0) + (a.cmd(13) ? 0.25 : 0) : 0);
    a.speed =
      u.moveSpeed *
      (1 + (a.has(6) ? 0.05 : 0) + ((u.isFlying && a.cmd(16)) || (u.archetype === 'melee' && a.cmd(12)) ? 0.06 : 0));
    if (reinforcement || (u.isFlying && a.has(1))) a.haste = 3;
    if (!side) a.ledger = this.record('card' + id, id, u.name);
    a.right = x < 0;
    a.turn = a.right ? 1 : -1;
    a.stride = (this.units.length * 1.37) % 4;
    a.lungeZ = side ? 1 : -1;
    clampGroundPositionOutOfRiver(a);
    this.units.push(a);
    this.ring(a, tint(u.faction), 1.2);
    if (!summonName) {
      if (id === 143) this.summon(a, 121, '米莎');
      if (id === 133) {
        a.stealth = 5;
        this.summon(a, 133, '镜像');
      }
      if (id === 134) this.summon(a, 110, '幽灵狼');
      if (id === 144) this.summon(a, 104, '冰霜死灵');
      if (id === 244) this.summon(a, 210, '水元素');
      if (id === 238) this.summon(a, 213, '树人');
      if (id === 232) this.summon(a, 201, '发条卫士');
      if (id === 233) this.summon(a, 205, '禁卫');
      if (id === 246) a.cd = 1.4;
    }
    return a;
  }
  private summon(owner: Actor, id: number, name: string) {
    // Auxiliaries inherit only their summoner's progression. Never recurse or refund elixir.
    const pet = this.spawn(owner.side, id, owner.x + (owner.x > 0 ? -0.92 : 0.92), owner.z, true, name);
    if (!pet) return;
    pet.level = owner.level;
    pet.haste = 0;
    pet.ledger = owner.ledger;
    pet.maxHp = pet.hp = owner.maxHp * (name === '米莎' ? 0.63 : 0.36);
    pet.atk = owner.atk * 0.45;
    pet.summonScale = pet.atk / combatStats(pet.unit!, pet.level).finalAtk;
    if (name === '树人') pet.range = 1.2;
    this.onFx?.({ kind: 'hit', from: pet, color: '#fff6ab', text: name });
  }
  canDeploy(side: Side, x: number, z: number) {
    if (this.result || !Number.isFinite(x + z) || Math.abs(x) > EDGE_X || Math.abs(z) > EDGE_Z) return false;
    const ownZ = z * (side ? -1 : 1);
    if (ownZ > BANK) return true;
    return ownZ < -BANK && ownZ >= -4.2 && x !== 0 && this.towers[other(side) * 3 + Number(x > 0)].hp <= 0;
  }
  deploy(slot: number, x: number, z: number, side: Side = 0) {
    const q = this.queues[side],
      id = q[slot],
      cost = UNITS[id]?.elixirCost;
    if (
      !Number.isInteger(slot) ||
      slot < 0 ||
      slot > 3 ||
      !cost ||
      this.elixir[side] < cost ||
      !this.canDeploy(side, x, z)
    )
      return false;
    const squad = UNITS[id].spawnCount === 2;
    const center = squad ? clamp(x, -EDGE_X + 0.4, EDGE_X - 0.4) : x;
    if (!this.spawn(side, id, center - (squad ? 0.4 : 0), z)) return false;
    if (squad) this.spawn(side, id, center + 0.4, z);
    this.elixir[side] -= cost;
    this.spent[side] += cost;
    q[slot] = q.splice(4, 1)[0];
    q.push(id);
    return true;
  }
  fireSkyArrow(side: Side = 0) {
    if (this.result || this.usedArrow[side] || (side ? !this.boss : !this.store.consumeArrow())) return false;
    this.usedArrow[side] = true;
    const faction = this.factions[side],
      color = tint(faction);
    const text = faction === 'horde' ? '🏹 一支穿云箭，部落千军万马来相见！' : '🏹 一支穿云箭，联盟雄狮铁骑来相见！';
    this.onFx?.({ kind: 'flare', from: this.keeps[side], text: side ? '敌方援军 · ' + text : text, color });
    vanguards[faction].forEach((id, i) => {
      const sign = i < 2 ? -1 : 1;
      this.spawn(side, id, sign * (i % 2 ? 0.95 : 1.65), (side ? -1 : 1) * (i % 2 ? 11.3 : 10.25), true);
    });
    return true;
  }
  private think() {
    if (this.elapsed < this.nextAI) return;
    this.nextAI = this.elapsed + 0.5;
    const threats = this.units.filter((a) => !a.side && a.hp > 0).sort((a, b) => a.z - b.z);
    if (
      this.boss &&
      !this.usedArrow[1] &&
      (this.crowns[0] > 0 ||
        this.towers.slice(3).some((t) => t.hp < t.maxHp * 0.6) ||
        threats.filter((a) => a.z < 0).length >= 3)
    )
      this.fireSkyArrow(1);
    const threat =
      threats.find((a) => a.z < 3 && a.unit!.buildingOnly) ??
      threats.find((a) => a.isFlying && a.z < 5) ??
      threats.find((a) => a.z < 1);
    const q = this.queues[1];
    const score = (u: UnitDefinition) => {
      if (threat?.isFlying) return u.canTargetAir ? (u.archetype === 'ranged' ? 12 : 10) : 0;
      if (threat?.unit?.buildingOnly) return !u.buildingOnly ? getCounterMultiplier(u.attackType, threat.armor) * 6 : 0;
      if (this.follow) return u.archetype === 'ranged' || u.archetype === 'magic' ? 9 : u.isFlying ? 7 : 1;
      return u.roleClass === 'tank' ? 8 : u.buildingOnly || u.chargeTrait ? 6 : 2;
    };
    const slots = [0, 1, 2, 3].sort((i, j) => score(UNITS[q[j]]) - score(UNITS[q[i]]));
    let slot = slots[0];
    if (UNITS[q[slot]].elixirCost > this.elixir[1]) {
      if (!threat) return;
      slot = slots.find((i) => UNITS[q[i]].elixirCost <= this.elixir[1] && score(UNITS[q[i]]) > 0) ?? -1;
      if (slot < 0) return;
    }
    const u = UNITS[q[slot]],
      lane = threat ? laneAt(threat.x) : this.pushLane;
    const x = threat ? clamp(threat.x + (u.attackRange > 3 ? 0.95 : 0.1), -7, 7) : lane + (this.follow ? 0.65 : 0);
    const z = threat ? clamp(threat.z - (u.attackRange > 3 ? 3 : 1), -10, -2) : this.follow ? -6.4 : -7.5;
    if (this.deploy(slot, x, z, 1)) {
      if (!threat && this.follow) this.pushLane = -lane;
      this.follow = u.roleClass === 'tank' || u.buildingOnly;
      this.nextAI = this.elapsed + (this.follow ? 1.1 : 2.1);
    }
  }
  private eligible(src: Actor, dst: Actor) {
    return (
      dst.hp > 0 &&
      dst.stealth <= 0 &&
      dst.side !== src.side &&
      (!dst.isFlying || !src.unit || src.unit.canTargetAir) &&
      !(dst.unit?.id === 248 && src.unit?.attackType === 'magic')
    );
  }
  private interrupt(a: Actor, t: number) {
    if (!a.unit) return;
    a.run = 0;
    a.stun = Math.max(a.stun, t);
    a.swing = 0;
  }
  private slow(a: Actor, by: number, time: number) {
    a.slow = Math.max(a.slow, by);
    a.slowTime = Math.max(a.slowTime, time);
  }
  private heal(a: Actor, b: Actor, amount: number) {
    if (b.hp <= 0 || a.side !== b.side || b.maxHp <= b.hp) return;
    const restored = Math.min(b.maxHp - b.hp, amount);
    b.hp += restored;
    if (a.ledger) a.ledger.healingDone += restored;
    this.onFx?.({ kind: 'heal', from: a, to: b, color: '#62ffb8', text: '+' + Math.round(restored) });
  }
  damage(a: Actor, b: Actor, raw: number) {
    if (this.result || !this.eligible(a, b) || !(raw > 0)) return;
    if (b.invulnerable > 0) return;
    if (a.weaken > 0) raw *= 0.64;
    if (b.armorTime > 0) raw *= 0.65;
    const counter = a.unit ? getCounterMultiplier(a.unit.attackType, b.armor) : 1;
    const amount = Math.min(b.hp + b.shield, raw * counter);
    const blocked = Math.min(b.shield, amount);
    b.shield -= blocked;
    b.hp = Math.max(0, b.hp - (amount - blocked));
    if (b.type === 'king') b.active = true;
    if (a.ledger) {
      a.ledger.damageDealt += amount;
      if (!b.unit) a.ledger.siegeDamage += amount;
    }
    if (b.ledger) b.ledger.damageTaken += amount;
    b.flash = 0.14;
    this.onFx?.({ kind: 'hit', from: b, text: String(Math.ceil(amount)), color: counter > 1 ? '#ffda65' : '#fff6e4' });
    if (b.hp > 0) return;
    if (!b.revived && !b.summonName && (b.unit?.id === 127 || b.unit?.id === 135)) {
      b.revived = true;
      b.hp = b.unit.id === 127 ? b.maxHp * 0.48 : 1;
      b.invulnerable = b.unit.id === 127 ? 0.65 : 1.8;
      this.ring(b, '#ffcd5b', 2.1);
      this.onFx?.({ kind: 'hit', from: b, color: '#ffce68', text: b.unit.id === 127 ? '先祖复生' : '魔血不灭' });
      return;
    }
    if (a.ledger) a.ledger.kills++;
    if (a.unit?.id === 130) {
      a.cd = a.skillCD = 0;
      this.heal(a, a, a.maxHp * 0.22);
    }
    this.ring(b, '#ffb642', 1.65);
    if (!b.unit) {
      b.active = false;
      if (b.type === 'king') {
        this.crowns[a.side] = 3;
        this.settle(!a.side, '主堡陷落 · 三冠');
        return;
      }
      this.keeps[b.side].active = true;
      this.crowns[a.side]++;
      if (this.overtime) {
        this.settle(!a.side, '加时绝杀');
        return;
      }
      this.banner((a.side ? '敌军' : '我方') + '攻破' + (b.x < 0 ? '左' : '右') + '塔 · 跨河部署解锁');
      return;
    }
    if (b.has(11)) this.elixir[b.side] = Math.min(10, this.elixir[b.side] + 1);
    if (b.unit.deathBomb) {
      const radius = 2.15 + (b.has(9) ? 0.8 : 0) + (b.cmd(15) ? 0.3 : 0);
      this.ring(b, '#ff7935', radius);
      for (const v of [...this.units, ...this.towers])
        if (this.eligible(b, v) && distance(b, v) <= radius) this.damage(b, v, b.atk * 1.35);
    }
  }
  private tickBurn(b: Actor, dt: number) {
    const burn = b.burn;
    if (!burn || b.hp <= 0 || (burn.next -= dt) > 0) return;
    burn.next = 0.75;
    if (--burn.remaining <= 0) b.burn = undefined;
    this.damage(burn.source, b, burn.damage);
  }
  private towerFire(t: Actor, dt: number) {
    t.swing = Math.max(0, t.swing - dt);
    this.tickBurn(t, dt);
    t.flash = Math.max(0, t.flash - dt);
    t.shred = Math.max(0, t.shred - dt);
    t.cd -= dt;
    if (!t.active || t.hp <= 0 || t.cd > 0) return;
    let best = t.range,
      target: Actor | undefined;
    for (const a of this.units) {
      if (!this.eligible(t, a)) continue;
      const d = distance(t, a);
      if (d <= best) {
        best = d;
        target = a;
      }
    }
    if (!target) return;
    const king = t.type === 'king';
    t.cd = t.interval;
    t.swing = 0.2;
    this.onWeapon?.();
    this.onFx?.({ kind: 'shot', from: t, to: target, color: tint(this.factions[t.side]), size: king ? 9 : 5 });
    this.damage(t, target, t.atk);
    if (!king && t.cmd(2)) this.slow(target, 0.12, 1);
    if (king || t.cmd(3)) {
      const radius = king ? 1.35 + (t.cmd(5) ? 0.6 : 0) : 1.3;
      this.ring(target, tint(this.factions[t.side]), radius);
      for (const v of this.units)
        if (v !== target && this.eligible(t, v) && distance(v, target) < radius)
          this.damage(t, v, t.atk * (king ? 0.5 : 0.15));
    }
  }
  private target(a: Actor) {
    const u = a.unit!;
    const enemy = other(a.side),
      first = enemy * 3;
    const guard = this.towers[first + Number(a.x >= 0)];
    let target = guard.hp > 0 ? guard : this.keeps[enemy];
    if (a.z * (a.side ? 1 : -1) > BANK) {
      for (let i = first; i < first + 3; i++) {
        const t = this.towers[i];
        if (t.hp > 0 && distance(a, t) < distance(a, target)) target = t;
      }
    }
    if (u.buildingOnly) return target;
    let best = Math.min(distance(a, target), Math.max(5.6, a.range + 0.45));
    for (const b of this.units) {
      if (!this.eligible(a, b)) continue;
      const d = distance(a, b);
      if (d > Math.max(5.6, a.range + 0.45) + (b.isFlying && u.isFlying && a.has(9) ? 2 : 0)) continue;
      const taunt = b.unit!.tankTaunt || (b.unit!.archetype === 'melee' && b.has(5));
      const backline = u.assassinDash && b.range >= 3 && a.dashCD <= 0;
      const priority =
        u.id === 126 && a.skillCD <= 0
          ? b.maxHp / 125
          : b.isFlying && u.canTargetAir
            ? 15
            : taunt && d < 2.5 + (b.has(5) ? 1 : 0)
              ? 10
              : backline
                ? 7
                : 0;
      if (d - priority < best) {
        best = d - priority;
        target = b;
      }
    }
    return target;
  }
  private push(a: Actor, b: Actor, length: number) {
    if (!b.unit || b.hp <= 0 || (b.reinforcement && b.haste > 0 && b.side === 0 && lit(this.command, 11))) return;
    const scale = (length / Math.max(0.1, distance(a, b))) * (b.unit.archetype === 'siege' && b.has(5) ? 0.5 : 1);
    displace(b, (b.x - a.x) * scale, (b.z - a.z) * scale);
  }
  private strike(a: Actor, b: Actor) {
    const u = a.unit!,
      spec = SKILLS[u.id],
      charge = a.charged;
    const awake = !a.summonName && (u.rarity >= 2 || a.has(3)) && a.skillCD <= 0 && a.silence <= 0;
    const id = u.id;
    const current = combatStats(u, a.level, a.mask, a.command, a.buff, b.shred > 0, a.shield / a.maxHp);
    a.stealth = 0;
    a.swing = 0.45;
    const aimDist = Math.max(0.01, distance(a, b));
    a.lungeX = (b.x - a.x) / aimDist;
    a.lungeZ = (b.z - a.z) / aimDist;
    if (Math.abs(b.x - a.x) > 0.08) a.right = b.x > a.x;
    a.cd = current.interval;
    a.strikes++;
    a.run = 0;
    this.onWeapon?.(u);
    const color = (awake && spec.color) || tint(u.faction);
    if (u.projectileKind || id === 147)
      this.onFx?.({ kind: 'shot', from: a, to: b, color, size: u.artillery ? 10 : u.attackType === 'pierce' ? 4 : 7 });
    const cleave =
      u.archetype === 'melee' &&
      (a.has(9) ||
        (a.has(1) && !u.assassinDash && !u.chargeTrait) ||
        [121, 128, 135, 137, 144, 148, 245].includes(u.id));
    let radius = cleave ? 1.55 + (a.has(9) ? 0.55 : 0) : u.splashRadius;
    if (u.archetype === 'magic') radius *= 1 + (a.has(1) ? 0.15 : 0) + (a.cmd(14) ? 0.08 : 0);
    if (u.archetype === 'siege' && a.cmd(15)) radius += 0.3;
    let center = cleave ? a : b,
      secondary = cleave ? 0.55 : 0.62,
      limit = Infinity;
    if (awake) {
      a.skillCD = spec.cd * (a.has(3) && u.rarity >= 2 ? 0.78 : 1);
      if (id === 237) a.invulnerable = 1.25;
      if ([123, 217, 225, 229, 241, 248].includes(id)) a.armorTime = 2.4;
      if ([121, 128, 139, 218, 226].includes(id)) {
        a.buffTime = 2.4;
        a.buff = 0.17;
      }
      if ([117, 120, 140, 231].includes(id)) this.ring(a, '#ffd569', 2.65);
      if (id === 243) this.heal(a, a, a.maxHp * 0.15);
      if (id === 239 || id === 242 || id === 233) {
        for (const ally of this.units)
          if (ally.side === a.side && ally.hp > 0 && distance(ally, a) < 5.5) {
            if (id === 239) this.heal(a, ally, ally.maxHp * 0.09);
            else {
              ally.buffTime = 3;
              ally.buff = 0.12;
            }
          }
      }
      this.onFx?.({ kind: 'hit', from: a, color: '#ffdf78', text: spec.name });
      if (spec.action === 'heal_wave') {
        let count = spec.count ?? 3;
        for (const v of this.units)
          if (v.side === a.side && v.hp > 0 && distance(v, a) < (spec.radius ?? 4)) {
            this.heal(a, v, (v.maxHp * (spec.healPct ?? 10)) / 100);
            if (id === 142 || id === 240) {
              // Same small shield budget as the entry ward. Refresh, never stack.
              v.shield = Math.max(v.shield, Math.min(0.03 * v.maxHp, Math.max(0, 1.68 * v.unit!.baseHp - v.maxHp)));
            }
            if (spec.buffSpd) {
              v.buffTime = 3;
              v.buff = spec.buffSpd / 100;
            }
            if (!--count) break;
          }
      } else {
        if (spec.action === 'whirlwind' || spec.action === 'stomp') center = a;
        radius = Math.max(radius, spec.radius ?? 2);
        secondary = Math.min(1, (spec.mult ?? 160) / 240);
        limit = (spec.count ?? Infinity) - 1;
        if (spec.action === 'stomp') this.interrupt(b, 0.3);
      }
      if (spec.selfHealPct) this.heal(a, a, (a.maxHp * spec.selfHealPct) / 100);
    }
    const effects = (v: Actor) => {
      if (!v.hp) return;
      if (id === 149 || id === 122 || (awake && [138, 236, 150, 146].includes(id)))
        v.burn = { source: a, damage: a.atk * (id === 149 ? 0.29 : 0.18), next: 0.5, remaining: 3 };
      if (!v.unit) {
        if (awake && [120, 147, 246].includes(id)) v.shred = 2.5;
        return;
      }
      if (awake) {
        if ([127, 134, 232, 241, 243, 244].includes(id)) this.interrupt(v, id === 244 ? 0.8 : 0.65);
        if (id === 148) {
          this.push(a, v, 1.35);
          this.interrupt(v, 0.5);
        }
        if (id === 136 || id === 116 || id === 222) v.silence = 2.7;
        if ([119, 132, 141, 226, 129].includes(id))
          v.burn = { source: a, damage: 0.15 * a.atk, next: 0.65, remaining: 3 };
        if ([117, 140, 220, 224, 231].includes(id)) this.interrupt(v, 0.62);
        if ([223, 227, 125].includes(id)) this.slow(v, 0.32, 2);
        if (id === 126) v.weaken = 3;
        if (id === 238 || id === 239) v.root = 1.65;
        if (id === 144 || id === 234) this.slow(v, 0.48, 2);
      }
      if (u.attackType === 'pierce' && (v.armor === 'light' || (u.archetype === 'ranged' && a.has(10) && !v.isFlying)))
        this.slow(v, 0.18, 1.2);
      if (u.archetype === 'magic') {
        if (u.frost || (!u.healerFollow && a.has(5))) this.slow(v, 0.28, 1.35 + (a.has(9) ? 0.6 : 0));
        if (u.zap || (!u.healerFollow && a.has(10) && a.strikes % 3 === 0)) this.interrupt(v, 0.35);
      }
      if (u.artillery) this.push(a, v, 0.78);
      if (u.isFlying && !u.buildingOnly && a.has(10) && a.strikes % 3 === 0) this.slow(v, 0.18, 1.3);
    };
    if (charge) {
      this.interrupt(b, 0.4);
      this.ring(b, '#ffdd76', 1.6);
    }
    if (u.archetype === 'melee' && a.has(10) && a.strikes === 1) this.interrupt(b, 0.25);
    if (u.archetype === 'siege' && !b.unit && a.has(1)) b.shred = 2;
    if (a.has(10) && (u.archetype === 'siege' || (u.isFlying && u.buildingOnly && a.strikes % 3 === 0))) {
      for (const v of this.units) if (!v.isFlying && this.eligible(a, v) && distance(v, b) < 2) this.slow(v, 0.2, 1.4);
    }
    // Awakening redistributes damage to nearby targets, never multiplies sustained primary DPS.
    const crit = id === 133 && !a.summonName && a.strikes === 1;
    const execute = id === 130 && b.unit && b.hp < b.maxHp * 0.24;
    const primary = current.finalAtk * a.summonScale * (charge || crit ? 2 : 1);
    this.damage(a, b, execute ? b.maxHp * 3 : primary);
    if (id === 250 || (awake && [136, 145, 221, 234, 235].includes(id))) {
      // Line attacks pierce once. Do not also double-hit in the splash pass.
      radius = 0;
      const dist = Math.max(0.01, distance(a, b)),
        dx = (b.x - a.x) / dist,
        dz = (b.z - a.z) / dist;
      for (const v of this.units) {
        if (v === b || !this.eligible(a, v)) continue;
        const x = v.x - a.x,
          z = v.z - a.z,
          dot = x * dx + z * dz;
        if (dot < 0 || dot > Math.max(5, a.range + 1) || Math.abs(dx * z - dz * x) > 0.75) continue;
        this.damage(a, v, a.atk * 0.72);
        effects(v);
      }
      if (awake && id === 234) {
        this.damage(a, b, a.atk * 0.25);
        this.ring(b, '#8ddcff', 2.8);
        for (const v of this.units) if (this.eligible(a, v) && distance(v, b) <= 2.8) this.slow(v, 0.48, 2);
      }
    }
    if (radius > 0) {
      this.ring(center, color, radius);
      if (!u.buildingOnly)
        for (const v of this.units) {
          if (v === b || !this.eligible(a, v) || distance(center, v) > radius) continue;
          if (id === 148 && (v.x - a.x) * (b.x - a.x) + (v.z - a.z) * (b.z - a.z) < 0) continue;
          if (limit-- <= 0) break;
          if (awake && spec.action === 'chain') this.onFx?.({ kind: 'shot', from: b, to: v, color, size: 5 });
          this.damage(a, v, a.atk * secondary);
          effects(v);
        }
    }
    effects(b);
  }
  private companion(a: Actor) {
    const near = this.units
      .filter((v) => v !== a && v.hp > 0 && v.side === a.side && !v.unit!.healerFollow && distance(a, v) < 8)
      .sort((x, y) => distance(a, x) - distance(a, y));
    const hurt = near
      .filter((v) => v.hp < v.maxHp && distance(a, v) < (a.has(5) ? 5 : 4))
      .sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp);
    if (a.healCD <= 0 && hurt.length) {
      a.healCD = a.has(9) ? 1.6 : 1.9;
      this.heal(a, hurt[0], a.atk * 1.1);
      if (a.has(10)) for (const v of hurt.slice(1, 4)) this.heal(a, v, a.atk * 0.45);
    }
    return near[0];
  }
  private advance(a: Actor, dt: number) {
    const u = a.unit!;
    a.age += dt;
    a.stealth -= dt;
    a.invulnerable -= dt;
    a.root -= dt;
    a.silence -= dt;
    a.weaken -= dt;
    a.armorTime -= dt;
    this.tickBurn(a, dt);
    if (a.hp <= 0 || this.result) return;
    a.cd -= dt;
    a.skillCD -= dt;
    a.dashCD -= dt;
    a.stepCD -= dt;
    a.healCD -= dt;
    a.flash = Math.max(0, a.flash - dt);
    a.swing = Math.max(0, a.swing - dt);
    a.haste = Math.max(0, a.haste - dt);
    if ((a.buffTime -= dt) <= 0) a.buff = 0;
    if ((a.slowTime -= dt) <= 0) a.slow = 0;
    const prevX = a.x,
      prevZ = a.z;
    a.moving = false;
    const syncKinematics = () => {
      const targetTurn = a.right ? 1 : -1;
      a.turn += (targetTurn - a.turn) * Math.min(1, dt * 18);
      if (Math.abs(targetTurn - a.turn) < 0.02) a.turn = targetTurn;
      const instVx = dt > 1e-5 ? (a.x - prevX) / dt : 0,
        instVz = dt > 1e-5 ? (a.z - prevZ) / dt : 0;
      a.vx += (instVx - a.vx) * Math.min(1, dt * 14);
      a.vz += (instVz - a.vz) * Math.min(1, dt * 14);
    };
    if ((a.stun -= dt) > 0) {
      a.run = 0;
      syncKinematics();
      return;
    }
    const b = this.target(a),
      d = distance(a, b);
    const companion = u.healerFollow && !a.summonName ? this.companion(a) : undefined;
    if (a.root <= 0 && u.archetype === 'ranged' && a.stepCD <= 0) {
      const threat = this.units.find(
        (v) => this.eligible(a, v) && v.unit!.archetype === 'melee' && distance(a, v) < 1.9,
      );
      if (threat) {
        this.push(threat, a, 1.2 + (a.has(9) ? 0.6 : 0));
        a.stepCD = a.has(5) ? 4 : 6;
        this.ring(a, '#a9e4ff');
        syncKinematics();
        return;
      }
    }
    if (
      a.root <= 0 &&
      u.assassinDash &&
      a.dashCD <= 0 &&
      d > 1.35 &&
      d < 4 + (a.has(1) ? 1.2 : 0) &&
      b.unit &&
      b.range >= 3 &&
      a.z * b.z > 0 &&
      Math.min(Math.abs(a.z), Math.abs(b.z)) >= BANK
    ) {
      this.ring(a, '#bc96ff');
      displace(a, (b.x - a.x) * (1 - 0.7 / d), (b.z - a.z) * (1 - 0.7 / d));
      a.dashCD = 5;
      if (Math.abs(b.x - a.x) > 0.08) a.right = b.x > a.x;
      this.ring(a, '#bc96ff');
      syncKinematics();
      return;
    }
    const range =
      a.range +
      (b.unit
        ? 0
        : 0.55 +
          (((u.archetype === 'siege' && !u.deathBomb) || (u.isFlying && u.buildingOnly)) && a.has(9) ? 0.45 : 0));
    if (d <= range) {
      if (Math.abs(b.x - a.x) > 0.1) a.right = b.x > a.x;
      if (a.cd <= 0) this.strike(a, b);
      syncKinematics();
      return;
    }
    if (a.root > 0) {
      syncKinematics();
      return;
    }
    let goal: Point = b;
    if (companion) {
      if (distance(a, companion) < 2.25 && !a.crossing) {
        syncKinematics();
        return;
      }
      goal = companion;
    }
    const next = waypoint(a, goal);
    const length = distance(a, next);
    if (length < 0.001) {
      syncKinematics();
      return;
    }
    if (Math.abs(next.x - a.x) > 0.18) a.right = next.x > a.x;
    else if (Math.abs(b.x - a.x) > 0.22) a.right = b.x > a.x;
    a.run += dt;
    const step = Math.min(length, a.speed * (a.charged ? 1.55 : 1) * (1 - a.slow) * (a.haste > 0 ? 1.2 : 1) * dt);
    a.moving = true;
    displace(a, ((next.x - a.x) * step) / length, ((next.z - a.z) * step) / length);
    const moved = Math.hypot(a.x - prevX, a.z - prevZ);
    a.stride += moved * (u.roleClass === 'tank' || u.archetype === 'siege' ? 2.55 : 3.35);
    syncKinematics();
  }
  private separate() {
    for (let i = 0; i < this.units.length; i++) {
      const a = this.units[i];
      for (let j = 0; j < i; j++) {
        const b = this.units[j];
        if (a.isFlying !== b.isFlying) continue;
        const d = distance(a, b);
        if (d >= 0.72) continue;
        const n = (0.72 - d) * 0.22;
        let dx = d ? ((a.x - b.x) / d) * n : n,
          dz = d ? ((a.z - b.z) / d) * n : 0;
        if (!a.isFlying && a.side === b.side && Math.abs(a.z) < 2.8 && Math.abs(a.z - b.z) < 0.08) {
          dz += (i % 2 ? 1 : -1) * n * 0.35;
          dx *= 0.82;
        }
        displace(a, dx, dz);
        displace(b, -dx, -dz);
      }
    }
  }
  tick(dt: number) {
    if (!Number.isFinite(dt)) return;
    while (dt > 1e-9 && !this.result) {
      const step = Math.min(dt, 1 / 30);
      this.frame(step);
      dt -= step;
    }
  }
  private frame(dt: number) {
    const double = this.elapsed >= 60;
    for (const side of [0, 1] as const) {
      const rate = 1 + (side ? 0 : (lit(this.command, 7) ? 0.02 : 0) + (double && lit(this.command, 9) ? 0.02 : 0));
      this.elixir[side] = Math.min(10, this.elixir[side] + (dt * (double ? 2 : 1) * rate) / 2.4);
    }
    this.elapsed += dt;
    if (!double && this.elapsed >= 60) this.banner('⚡ 双倍圣水 2×', '#f69bff');
    if (this.opts.ai !== false) this.think();
    for (const t of this.towers) if (!this.result) this.towerFire(t, dt);
    for (const a of this.units) if (a.hp > 0 && !this.result) this.advance(a, dt);
    for (let i = this.units.length - 1; i >= 0; i--) if (this.units[i].hp <= 0) this.units.splice(i, 1);
    this.separate();
    if (this.result || this.remaining > 1e-8) return;
    if (this.crowns[0] !== this.crowns[1]) {
      this.settle(this.crowns[0] > this.crowns[1], '时间到 · 皇冠领先');
      return;
    }
    if (!this.overtime) {
      this.elapsed = 120;
      this.overtime = true;
      this.banner('🔥 01:00 加时绝杀 · 下一冠直接获胜');
      if (lit(this.command, 8)) this.elixir[0] = Math.min(10, this.elixir[0] + 1);
      if (lit(this.command, 10)) for (const t of this.towers) if (!t.side && t.hp > 0) t.shield = t.maxHp * 0.05;
      return;
    }
    const difference = this.towers.reduce((n, t) => n + (t.side ? -t.hp : t.hp), 0);
    this.settle(difference > 0, difference === 0 ? '平局' : '加时结束 · 塔群剩余生命判定');
  }
  settle(victory: boolean, reason = '对战结束') {
    if (this.result) return this.result;
    this.phase = 'settled';
    const stats = [...this.ledger.values()]
      .map((row) => {
        for (const key of ['damageDealt', 'damageTaken', 'siegeDamage', 'healingDone'] as const)
          row[key] = Math.round(row[key]);
        return row;
      })
      .sort((a, b) => b.damageDealt - a.damageDealt);
    const tank = stats.filter((a) => a.unitId && a.damageTaken).sort((a, b) => b.damageTaken - a.damageTaken)[0];
    const mvp = stats.find((a) => a.unitId && a.damageDealt) || stats.find((a) => a.damageDealt);
    const draw = reason === '平局';
    this.result = {
      matchId: this.matchId,
      stageNumber: this.stage,
      deck: this.deck.slice(),
      victory,
      reason,
      mode: this.mode,
      playerFaction: this.factions[0],
      stageTitle: this.title,
      durationSec: Math.round(this.elapsed),
      crowns: [...this.crowns],
      damageStats: stats,
      mvpKey: mvp?.key ?? null,
      topTankKey: tank?.key ?? null,
      rewards: matchRewards(
        this.factions[0],
        this.deck,
        victory,
        this.crowns[0],
        this.mode === 'arena' && !draw ? (victory ? 25 : -12) : 0,
      ),
    };
    this.store.credit(this.result);
    return this.result;
  }
}

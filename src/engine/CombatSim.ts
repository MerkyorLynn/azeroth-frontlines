import { BridgeSigils, SIGILS, sealSeconds, type Sigil } from './Sigils';
import { findArena, ladderArena, stageArena, type Arena, type ArenaId } from '../data/arenas';
import { artId, airbornePose, hasWingBeat, spiritId, isMounted, wingPhase } from './motion';
import { matchRewards } from '../data/economy';
import { getCounterMultiplier } from '../data/counterMatrix';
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
} from '../data/skills';
import { GOLDEN_DECK, RAID_BOSSES, UNITS, opposite } from '../data/units';
import { fromLegacy } from '../data/economy';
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
  WIDTH,
  DEPTH,
  KING_Z,
  PRINCESS_Z,
  BANK,
  POCKET_DEPTH,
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
  rapid?: boolean;
  banners?: boolean;
  sigils?: boolean;
}
export type Effect = {
  kind: 'ring' | 'shot' | 'flare' | 'heal' | 'hit' | 'banner';
  from: Point;
  to?: Point;
  color: string;
  text?: string;
  size?: number;
  signature?: number;
  chain?: boolean;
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
// Each pair marches down one bridge, lead first. The drum is a separate practice reward.
export const ARROW_GUARD = { horde: [133, 138, 135, 142], alliance: [245, 243, 237, 240] } as const;
const drumRider = { horde: 110, alliance: 215 };
const summons: Partial<Record<number, [number, string]>> = {
  143: [121, '米莎'],
  133: [133, '镜像'],
  134: [110, '幽灵狼'],
  144: [104, '冰霜死灵'],
  244: [210, '水元素'],
  238: [213, '树人'],
  232: [201, '发条卫士'],
  233: [205, '禁卫'],
};
const levelMean = (d: number[], store: PlayerStore) =>
  Math.round(d.reduce((n, id) => n + store.level(id), 0) / d.length);
function entry(key: string, unitId: number, name: string): BattleDamageEntry {
  return { key, unitId, name, damageDealt: 0, damageTaken: 0, siegeDamage: 0, healingDone: 0, kills: 0 };
}
export const BANNER = { ready: 8, cooldown: 28, duration: 7, support: 420, radius: 2.6, approach: 5.5 } as const;
const banner = () => ({ lane: 0, until: 0, scored: false, hits: 0, ready: Number(BANNER.ready), used: 0 });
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
  arrowGuard = false;
  atk = 0;
  speed = 0;
  range = 0;
  interval = 1;
  lane: number;
  crossing = 0;
  cd = 0;
  skillCD = 0;
  demonTime = 0;
  tempest = 0;
  frostTick = 0;
  sealedUntil = 0;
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
  casting = false;
  pivot = 0;
  followThrough = 0;
  // Visual-only anticipation and recovery. Never consulted by target, range or damage rules.
  windup = 0;
  recoverTime = 0.35;
  hitX = 0;
  hitZ = 0;
  footRate = 3.35;
  facingHold = 0;
  moving = false;
  right = true;
  turn = 1;
  age = 0;
  stride = 0;
  gait = 0;
  rushUntil = 0;
  gaitSeed = 0;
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
  readonly rapid: boolean;
  readonly elixir = [5, 5];
  readonly spent = [0, 0];
  readonly crowns: [number, number] = [0, 0];
  readonly banners = [banner(), banner()];
  readonly sigils?: BridgeSigils;
  readonly usedArrow = [false, false];
  readonly bossId: number;
  readonly boss: boolean;
  readonly title: string;
  readonly average: number;
  readonly command: number;
  elapsed = 0;
  private readonly storms: { source: Actor; x: number; z: number; next: number; left: number }[] = [];
  phase: 'combat' | 'settled' = 'combat';
  overtime = false;
  result?: BattleSettlementReport;
  onFx?: (e: Effect) => void;
  onMetric?: (event: 'boss_spawn' | 'breach' | 'skill' | 'item' | 'deploy' | 'summon' | 'revive' | 'detonate' | 'charge' | 'dash', id: number | string, side: Side) => void;
  onWeapon?: (u: UnitDefinition | undefined, x: number, signature?: boolean) => void;
  onFoot?: (unit: UnitDefinition, x: number, bridge: boolean) => void;
  onSound?: (
    name: 'land' | 'wing' | 'ward' | 'strike' | 'rally' | 'breach' | 'siege' | 'flare' | 'bridge' | 'legion' | 'surge',
    x: number,
  ) => void;
  // Successful uses persist until settlement, independent of active effect timers.
  get itemUsed() {
    return (
      !!this.sigils?.counts.some(Boolean) ||
      this.usedArrow[0] ||
      this.usedArrow[1] ||
      this.banners[0].used > 0 ||
      this.banners[1].used > 0
    );
  }
  private nextAI = 1.6;
  private pushLane = -BRIDGE_X;
  private readonly partners = new WeakMap<Actor, Actor>();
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
    if (this.hasBanners && opts.sigils) this.sigils = new BridgeSigils();
    this.arena = opts.arenaId
      ? findArena(opts.arenaId)
      : this.mode === 'arena'
        ? ladderArena(store.army.rating)
        : stageArena(this.stage);
    this.boss = this.stage % 5 === 0 || this.mode === 'boss_raid';
    this.rapid = !!opts.rapid && store.unlockAll && this.mode === 'campaign' && !this.boss;
    if (this.rapid) this.elixir.fill(6.5);
    this.bossId =
      opts.bossId && UNITS[opts.bossId]?.faction === foe
        ? opts.bossId
        : RAID_BOSSES[f][Math.max(0, Math.floor(this.stage / 5) - 1) % 6];
    this.deck = store.deck.slice();
    this.average = levelMean(this.deck, store);
    this.advanced = (this.mode === 'campaign' && this.stage >= 21) ||
      (this.mode === 'arena' && store.army.rating >= 750) || (this.mode === 'boss_raid' && this.stage >= 21);
    const formation = foe === 'horde' ? [127, 104, 101, 115, 122, 128, 118, 109] : [225, 206, 201, 207, 220, 215, 214, 203];
    this.queues = [this.deck.slice(), this.advanced ? formation : [...GOLDEN_DECK[foe]]];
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
          : (opts.location ?? (this.sigils ? '双桥夺印' : this.hasBanners ? '冲锋旗试炼' : names[this.mode]));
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
        // Only the enemy flank towers in the first three campaign missions are weakened.
        if (side && !king && this.mode === 'campaign' && this.stage <= 3)
          a.maxHp = a.hp = [1155, 1470, 1785][this.stage - 1];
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
  get openingSiege() {
    return this.mode === 'campaign' && this.stage === 1 ? (this.factions[0] === 'horde' ? 150 : 246) : 0;
  }
  get motionRoster() {
    const ids = new Set([...this.queues.flat(), ...ARROW_GUARD[this.factions[0]]]);
    if (this.openingSiege) ids.add(this.openingSiege);
    if (this.boss) for (const id of ARROW_GUARD[this.factions[1]]) ids.add(id);
    if (this.sigils) for (const id of Object.values(drumRider)) ids.add(id);
    for (const id of ids) {
      const pet = summons[id];
      if (spiritId(id)) ids.add(spiritId(id));
      else if (pet) ids.add(pet[0]);
    }
    for (const a of this.units) ids.add(artId(a));
    return ids;
  }
  get motionLayers() {
    return this.motionRoster.size;
  }
  get queue() {
    return this.queues[0];
  }
  private incomeRate(side: Side, double: boolean) {
    const bonus = side ? 0 : (lit(this.command, 7) ? 0.02 : 0) + (double && lit(this.command, 9) ? 0.02 : 0);
    return (double ? 2 : 1) * (1 + bonus) / (this.rapid ? 2 : 2.4);
  }
  secondsToAfford(cost: number) {
    const missing = Math.max(0, cost - this.energy);
    const untilDouble = Math.max(0, 60 - this.elapsed);
    const normal = this.incomeRate(0, false);
    return missing <= untilDouble * normal ? missing / normal :
      untilDouble + (missing - untilDouble * normal) / this.incomeRate(0, true);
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
    if (
      this.result ||
      !u ||
      (!u.isNeutral && !summonName && u.faction !== this.factions[side]) ||
      !Number.isFinite(x + z)
    )
      return;
    const a = new Actor(side, x, z, 'unit');
    a.unit = u;
    a.reinforcement = reinforcement;
    a.summonName = summonName;
    a.boss = !!(this.boss && side && id === this.bossId && !reinforcement);
    a.command = side || reinforcement ? 0 : this.command;
    a.mask = side || reinforcement ? 0 : this.store.data[u.faction].cards[id].mask;
    const enemyLevel = fromLegacy(1 + Math.floor((this.stage - 1) / 2));
    a.level = side ? enemyLevel : reinforcement ? this.average : this.store.powerLevel(id);
    const stats = combatStats(u, a.level, a.mask, a.command);
    a.hp = a.maxHp = stats.finalHp;
    a.shield = stats.shield;
    a.armor = u.armorType;
    a.atk = stats.finalAtk;
    a.interval = stats.interval;
    a.recoverTime = Math.min(
      stats.interval * 0.55,
      u.artillery
        ? 0.46
        : u.roleClass === 'tank'
          ? 0.39
          : u.archetype === 'magic'
            ? 0.37
            : u.assassinDash
              ? 0.25
              : u.projectileKind
                ? 0.31
                : 0.3,
    );
    a.footRate = isMounted(u.id)
      ? 2.62
      : u.roleClass === 'tank' || u.archetype === 'siege'
        ? 3.05
        : u.assassinDash
          ? 3.7
          : 3.4;
    a.range = u.attackRange + (u.archetype === 'ranged' ? (a.has(1) ? 0.45 : 0) + (a.cmd(13) ? 0.25 : 0) : 0);
    a.speed =
      u.moveSpeed *
      (1 + (a.has(6) ? 0.05 : 0) + ((u.isFlying && a.cmd(16)) || (u.archetype === 'melee' && a.cmd(12)) ? 0.06 : 0));
    if (reinforcement || (u.isFlying && a.has(1))) a.haste = 3;
    if (!side && !summonName) a.ledger = this.record('card' + id, id, u.name);
    a.right = x < 0;
    a.turn = a.right ? 1 : -1;
    a.stride = a.gaitSeed = (this.units.length * 1.37) % 4;
    a.lungeZ = side ? 1 : -1;
    clampGroundPositionOutOfRiver(a);
    this.units.push(a);
    this.ring(a, tint(u.faction), 1.2);
    if (!summonName) {
      if (id === 133) a.stealth = 5;
      const pet = summons[id];
      const beforeSummons = this.units.length;
      if (pet) this.summon(a, ...pet);
      if (id === 136) {
        const front = side ? 1 : -1;
        // Keep the entire detachment on its own bank on deployment.
        const pocket = front * z > BANK && this.canDeploy(side, x, z);
        const room = pocket ? Math.min(1.14, POCKET_DEPTH - Math.abs(z))
          : Math.min(1.14, Math.max(0, Math.abs(z) - BANK - 0.08));
        const center = this.formationCenter(side, x, z, 1.08);
        for (const lane of [-1, 1]) this.summon(a, 101, '亡灵军团', center - x + lane * 1.06, front * room);
        const rear = pocket ? Math.min(1.15, Math.max(0, Math.abs(z) - BANK - 0.04)) : 1.15;
        this.summon(a, 104, '亡灵军团', 0, -front * rear);
      }
      if (this.units.length > beforeSummons) this.onMetric?.('summon', id, side);
      if (id === 246) a.cd = 1.4;
    }
    return a;
  }
  private summon(owner: Actor, id: number, name: string, dx = owner.x > 0 ? -0.92 : 0.92, dz = 0) {
    // Auxiliaries inherit only their summoner's progression. Never recurse or refund elixir.
    // A companion near the centre line must not spawn in the still locked lane.
    if (owner.z * (owner.side ? 1 : -1) > BANK && this.canDeploy(owner.side, owner.x, owner.z)
        && !this.canDeploy(owner.side, owner.x + dx, owner.z)) dx = -dx;
    const pet = this.spawn(owner.side, id, owner.x + dx, owner.z + dz, true, name);
    if (!pet) return;
    pet.level = owner.level;
    pet.haste = 0;
    pet.ledger = owner.ledger;
    pet.maxHp = pet.hp =
      owner.maxHp * (name === '米莎' ? 0.63 : name === '水元素' ? 0.72 : name === '亡灵军团' ? 0.235 : 0.36);
    pet.atk = owner.atk * (name === '亡灵军团' ? 0.26 : name === '水元素' ? 0.54 : 0.45);
    if (name === '水元素') pet.range = 3.4;
    pet.summonScale = pet.atk / combatStats(pet.unit!, pet.level).finalAtk;
    if (name === '树人') pet.range = 1.2;
    if (name === '水元素') this.onSound?.('surge', pet.x);
    if (name === '亡灵军团' && !dx) this.onSound?.('legion', pet.x);
    if (name !== '亡灵军团' || !dx)
      this.onFx?.({
        kind: 'hit',
        from: pet,
        color: name === '水元素' ? '#7ff8ff' : name === '亡灵军团' ? '#e6adff' : '#fff6ab',
        text: name,
      });
  }
  // Project board input only. Simulation commands still require legal coordinates.
  deploymentPoint(raw: Point): Point {
    const { x, z } = raw;
    if (!Number.isFinite(x + z) || Math.abs(x) > WIDTH / 2 || Math.abs(z) > DEPTH / 2) return raw;
    const file = clamp(x, -EDGE_X, EDGE_X);
    const shore = BANK + 0.04;
    if (z >= 0) return { x: file, z: clamp(z, shore, EDGE_Z) };

    // Never move a touch from a closed enemy lane into the other lane.
    if (z < -POCKET_DEPTH - 0.6) return raw;
    const lane = file || (this.canDeploy(0, -BRIDGE_X, -POCKET_DEPTH) ? -0.04 : 0.04);
    if (!this.canDeploy(0, lane, -POCKET_DEPTH)) return raw;
    return { x: lane, z: clamp(z, -POCKET_DEPTH, -shore) };
  }

  canDeploy(side: Side, x: number, z: number) {
    if (this.result || !Number.isFinite(x + z) || Math.abs(x) > EDGE_X || Math.abs(z) > EDGE_Z) return false;
    const ownZ = z * (side ? -1 : 1);
    if (ownZ > BANK) return true;
    return ownZ < -BANK && ownZ >= -POCKET_DEPTH && x !== 0 && this.towers[other(side) * 3 + Number(x > 0)].hp <= 0;
  }
  private formationCenter(side: Side, x: number, z: number, radius: number) {
    const center = clamp(x, -EDGE_X + radius, EDGE_X - radius);
    if (z * (side ? 1 : -1) > BANK && this.canDeploy(side, x, z) && !this.canDeploy(side, -x, z))
      return Math.sign(x) * Math.max(Math.abs(center), radius + 0.04);
    return center;
  }
  private landingFiles(id: number, x: number, z: number, side: Side) {
    if (UNITS[id].spawnCount !== 2) return [x];
    const center = this.formationCenter(side, x, z, 0.4);
    return [center - 0.4, center + 0.4];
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
    const [first, second] = this.landingFiles(id, x, z, side);
    const left = this.spawn(side, id, first, z);
    if (!left) return false;
    if (second !== undefined) {
      const right = this.spawn(side, id, second, z)!;
      this.partners.set(left, right);
      this.partners.set(right, left);
    }
    this.elixir[side] -= cost;
    this.spent[side] += cost;
    q[slot] = q.splice(4, 1)[0];
    q.push(id);
    this.onMetric?.('deploy', id, side);
    if (side === 1 && left.boss && !left.reinforcement && this.bossSpawnAt === undefined) {
      this.bossSpawnAt = this.elapsed;
      this.onMetric?.('boss_spawn', id, side);
    }
    return true;
  }
  fireSkyArrow(side: Side = 0) {
    if (this.result || this.usedArrow[side] || (side ? !this.boss : !this.store.consumeArrow())) return false;
    this.usedArrow[side] = true;
    this.onMetric?.('item', 'arrow', side);
    this.onSound?.('flare', 0);
    const faction = this.factions[side],
      color = tint(faction);
    const text = faction === 'horde' ? '🏹 部落四将 · 传说驰援' : '🏹 联盟四将 · 传说驰援';
    this.onFx?.({ kind: 'flare', from: this.keeps[side], text: side ? '敌方援军 · ' + text : text, color });
    ARROW_GUARD[faction].forEach((id, i) => {
      const sign = i < 2 ? -1 : 1;
      const first = this.units.length;
      this.spawn(side, id, sign * (i % 2 ? 0.95 : 1.65), (side ? -1 : 1) * (i % 2 ? 11.3 : 10.25), true);
      const ledger = side ? undefined : this.record('arrow' + id, id, '穿云箭 · ' + UNITS[id].name);
      for (let k = first; k < this.units.length; k++) {
        this.units[k].arrowGuard = true;
        this.units[k].ledger = ledger;
      }
    });
    return true;
  }
  get hasBanners() {
    return this.mode === 'practice' && this.store.unlockAll && this.opts.banners !== false;
  }
  rallyable(a: Actor, side: Side, lane: number) {
    const fromBank = a.z * (side ? -1 : 1);
    return (
      a.side === side &&
      a.hp > 0 &&
      !a.isFlying &&
      Math.abs(a.x - lane * BRIDGE_X) <= BANNER.radius &&
      fromBank <= BANNER.approach &&
      fromBank >= -BANK
    );
  }
  useBanner(side: Side, lane: number) {
    const b = this.banners[side];
    if (
      !this.hasBanners ||
      this.result ||
      !b ||
      (lane !== -1 && lane !== 1) ||
      b.ready > this.elapsed ||
      !this.units.some((a) => this.rallyable(a, side, lane))
    )
      return false;
    b.lane = lane;
    b.scored = false;
    b.until = this.elapsed + BANNER.duration;
    b.ready = this.elapsed + BANNER.cooldown;
    b.used++;
    this.onMetric?.('item', lane < 0 ? 'left' : 'right', side);
    this.onSound?.('rally', lane * BRIDGE_X);
    const origin = { x: lane * BRIDGE_X, z: side ? -BANK : BANK };
    this.ring(origin, side ? '#ff8664' : '#59fff0', 2.55);
    for (const a of this.units) if (this.rallyable(a, side, lane)) a.rushUntil = b.until;
    return true;
  }
  private readonly grantSigil = (side: Side, x: number, type: Sigil) => {
    const { color, label, effect } = SIGILS[type];
    this.onMetric?.('item', type, side);
    const guard = this.towers[other(side) * 3 + Number(x > 0)];
    if (guard.hp > 0) {
      guard.sealedUntil = this.elapsed + sealSeconds;
      guard.cd = Math.max(guard.cd, sealSeconds);
      this.ring(guard, color, 2.84);
      this.onFx?.({ kind: 'shot', from: { x, z: 0 }, to: guard, color, size: 9 });
    }
    if (type === 'spring') this.elixir[side] = Math.min(10, this.elixir[side] + 2);
    if (type === 'rider') this.spawn(side, drumRider[this.factions[side]], x, side ? -2.4 : 2.4, true);
    if (type === 'frost')
      for (const target of this.units) {
        if (target.hp > 0 && target.side !== side && laneAt(target.x) === x && target.unit?.id !== 248) {
          this.interrupt(target, 1.6);
          this.ring(target, color, 1.6);
        }
      }
    this.ring({ x, z: 0 }, color, 3.2);
    this.onSound?.('rally', x);
    this.banner((side ? '敌方' : '我方') + '夺得' + label + ' · ' + effect + (guard.hp > 0 ? ' · 封塔 7s' : ''), color);
  };
  private checkBreakthrough(a: Actor) {
    const b = this.banners[a.side];
    if (
      a.rushUntil <= this.elapsed ||
      b.scored ||
      b.until !== a.rushUntil ||
      (a.side ? a.z : -a.z) <= BANK ||
      laneAt(a.x) !== BRIDGE_X * b.lane
    )
      return;
    b.scored = true;
    const tower = this.towers[other(a.side) * 3 + Number(b.lane > 0)];
    if (tower.hp <= 0) return;
    b.hits++;
    this.onSound?.('siege', tower.x);
    const support = new Actor(a.side, BRIDGE_X * b.lane, 0, 'guard');
    if (!a.side) support.ledger = this.record('banner', 0, '冲锋旗支援');
    this.onFx?.({ kind: 'shot', from: support, to: tower, color: '#ffcf66', size: 13 });
    this.damage(support, tower, BANNER.support, '破阵 ');
  }
  // Count only visible plays. Hold a reserve at high ranks and never give the AI free energy.
  private advanced = false;
  private committed?: { lead: Actor; lane: number; until: number };
  private tacticalPlay(threats: Actor[]) {
    if (!this.advanced) return false;
    const own = this.elixir[1], hand = this.queues[1].slice(0, 4).map((id, slot) => ({ slot, u: UNITS[id] }));
    const usable = hand.filter(({ u }) => u.elixirCost <= own);
    const charge = threats.find(a => !a.isFlying && a.unit!.chargeTrait && !a.unit!.buildingOnly &&
      a.z < 1.65 && a.z > -5.6 && a.run >= 0.75 && a.stealth <= 0);
    if (charge) {
      const bait = usable.find(({u}) => u.spawnCount === 2 && !u.isFlying);
      if (bait && !this.units.some(a => a.side === 1 && a.hp > 0 && distance(a,charge)<1.9 && !a.isFlying)) {
        const x = Math.sign(charge.x) * 1.85;
        if (this.deploy(bait.slot,x,clamp(charge.z - 2.6,-6.7,-2.15),1)) {
          this.nextAI = this.elapsed + 1.25;
          return true;
        }
      }
    }
    if (threats.some(a => a.z < -1.7 || (a.z < 2 && (a.unit!.buildingOnly || a.isFlying)))) return false;
    const plan=this.committed;
    if(plan){
      if(plan.lead.hp<=0 || plan.until<this.elapsed || plan.lead.z>1.4) this.committed=undefined;
      else{
        if(plan.lead.z < -4.5 && own<9.95)return true;
        const support = usable.filter(({u})=>u.canTargetAir && u.attackRange>=3)
          .sort((a,b)=>b.u.elixirCost-a.u.elixirCost)[0];
        if(!support)return own<6;
        const z=clamp(plan.lead.z-2.8,-8,-2.15);
        if(this.deploy(support.slot,plan.lane+Math.sign(plan.lane)*0.72,z,1)){
          this.committed=undefined; this.follow=false; this.pushLane=-plan.lane;this.nextAI=this.elapsed+1.85;
          return true;
        }
      }
    }
    const tank=usable.filter(({u})=>u.roleClass==='tank' && u.elixirCost>=4).sort((a,b)=>b.u.baseHp-a.u.baseHp)[0];
    if(!tank||threats.some(a=>a.z<2.3))return false;
    if(own<8 || (own-this.elixir[0]<1.5 && own<9.95))return true;
    const [left,right]=this.towers;
    const lane=left.hp===right.hp?this.pushLane:(left.hp<right.hp?-BRIDGE_X:BRIDGE_X);
    const first=this.units.length;
    if(!this.deploy(tank.slot,lane,-10.65,1))return false;
    this.committed={lead:this.units[first],lane,until:this.elapsed+13};
    this.nextAI=this.elapsed+0.85;
    return true;
  }
  bossSpawnAt?: number;
  bossRescueUsed = false;
  // A boss starts in slot two and cannot rotate out until it is paid for.
  // The gate runs after item checks and before either AI can spend the reserve.
  private reserveBoss(threats: Actor[]) {
    if (!this.boss || this.elapsed < 18 || this.bossSpawnAt !== undefined) return false;
    const hand=this.queues[1].slice(0,4), slot=hand.indexOf(this.bossId);
    if (slot < 0) return false;
    const own=this.elixir[1], boss=UNITS[this.bossId];
    if(own >= boss.elixirCost){
      const target=threats.find(a=>a.stealth<=0 && a.z<1.5);
      const lane=target?laneAt(target.x):this.pushLane, back=boss.attackRange>=3;
      const z=target?clamp(target.z-(back?3:1),-10,-2.3):back?-6.4:-7.5;
      if(this.deploy(slot,lane,z,1)){
        this.follow=boss.roleClass==='tank'||boss.buildingOnly;
        this.nextAI=this.elapsed+(this.follow?1.1:2.1);
      }
    } else if(!this.bossRescueUsed && own>=2){
      const danger=threats.find(a=>a.stealth<=0 && this.towers.some(t=>t.side===1 && t.hp>0 &&
        t.hp<t.maxHp*.3 && distance(a,t)<a.range+1.5));
      if(danger){
        const help=hand.findIndex(id=>{
          const u=UNITS[id];
          return !u.buildingOnly && (!danger.isFlying||u.canTargetAir) && u.elixirCost<=Math.min(3,own);
        });
        if(help>=0 && this.deploy(help,clamp(danger.x,-7,7),clamp(danger.z-1,-10,-2.3),1)){
          this.bossRescueUsed=true;
          this.nextAI=this.elapsed+1.1;
        }
      }
    }
    return true;
  }
  private think() {
    if (this.elapsed < this.nextAI) return;
    this.nextAI = this.elapsed + 0.5;
    if (this.hasBanners && this.elapsed >= this.banners[1].ready) {
      const lanes = [-1, 1]
        .map((lane) => ({
          lane,
          troops: this.units.filter((a) => this.rallyable(a, 1, lane) && a.z >= -4.7),
        }))
        .sort((a, b) => b.troops.length - a.troops.length);
      if (lanes[0].troops.length) this.useBanner(1, lanes[0].lane);
    }
    const threats = this.units.filter((a) => !a.side && a.hp > 0).sort((a, b) => a.z - b.z);
    if (
      this.boss &&
      !this.usedArrow[1] &&
      (this.crowns[0] > 0 ||
        this.towers.slice(3).some((t) => t.hp < t.maxHp * 0.6) ||
        threats.filter((a) => a.z < 0).length >= 3)
    )
      this.fireSkyArrow(1);
    if (this.reserveBoss(threats)) return;
    if (this.advanced && this.tacticalPlay(threats.filter(a => a.stealth <= 0))) return;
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
    a.windup = 0;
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
  damage(a: Actor, b: Actor, raw: number, label = '') {
    if (this.result || !this.eligible(a, b) || !(raw > 0)) return;
    if (b.invulnerable > 0) return;
    // Legendary relief is for clearing the lane. Player-deployed heroes retain full siege damage.
    if (a.arrowGuard && !b.unit) raw *= 0.35;
    if (a.weaken > 0) raw *= 0.64;
    if (b.armorTime > 0) raw *= 0.65;
    const counter = a.unit ? getCounterMultiplier(a.unit.attackType, b.armor) : 1;
    const amount = Math.min(b.hp + b.shield, raw * counter);
    const blocked = Math.min(b.shield, amount);
    b.shield -= blocked;
    b.hp = Math.max(0, b.hp - (amount - blocked));
    if (a.demonTime > 0 && b.unit && amount > blocked) this.heal(a, a, (amount - blocked) * leech);
    if (b.type === 'king') b.active = true;
    if (a.ledger) {
      a.ledger.damageDealt += amount;
      if (!b.unit) a.ledger.siegeDamage += amount;
    }
    if (b.ledger) b.ledger.damageTaken += amount;
    if (blocked > 0) this.onSound?.('ward', b.x);
    else if (a.unit?.projectileKind || !a.unit) this.onSound?.('strike', b.x);
    const impulseDistance = Math.max(0.01, distance(a, b));
    b.hitX = (b.x - a.x) / impulseDistance;
    b.hitZ = (b.z - a.z) / impulseDistance;
    b.flash = 0.14;
    this.onFx?.({
      kind: 'hit',
      from: b,
      text: label + Math.ceil(amount),
      color: label || counter > 1 ? '#ffda65' : '#fff6e4',
    });
    if (b.hp > 0) return;
    if (!b.revived && !b.summonName && (b.unit?.id === 127 || b.unit?.id === 135)) {
      b.revived = true;
      this.onMetric?.('revive', b.unit.id, b.side);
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
      this.onSound?.('breach', b.x);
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
      this.onMetric?.('breach', this.crowns[a.side], a.side);
      if (!a.side && this.crowns[0] === 1 && this.openingSiege) {
        for (const offset of [-0.6, 0.6]) {
          const ally = this.spawn(0, this.openingSiege, b.x + offset, 4.6, true)!;
          ally.ledger = this.record('relief', this.openingSiege, '援军 · ' + UNITS[this.openingSiege].name);
        }
        this.banner('首塔攻破 · 护送攻城援军，直取主堡');
        return;
      }
      this.banner((a.side ? '敌军' : '我方') + '攻破' + (b.x < 0 ? '左' : '右') + '塔 · 跨河部署解锁');
      return;
    }
    if (b.has(11)) this.elixir[b.side] = Math.min(10, this.elixir[b.side] + 1);
    if (b.unit.deathBomb) {
      this.onMetric?.('detonate', b.unit.id, b.side);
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
    this.onWeapon?.(undefined, t.x);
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
  // Evaluate the same target ordering against a temporary candidate. No unit
  // is added to the live list, and selection never consumes resources.
  preview(slot: number, p: Point) {
    const u = UNITS[this.queue[slot]];
    const hp = this.store.stats(u.id).finalHp;
    const probes = this.landingFiles(u.id, p.x, p.z, 0).map((x) => {
      const probe = new Actor(0, x, p.z, 'unit');
      probe.unit = u;
      probe.hp = probe.maxHp = hp;
      probe.mask = this.store.data[u.faction].cards[u.id].mask;
      probe.command = this.command;
      probe.range =
        u.attackRange + (u.archetype === 'ranged' ? (probe.has(1) ? 0.45 : 0) + (probe.cmd(13) ? 0.25 : 0) : 0);
      if (u.id === 133) probe.stealth = 5;
      return probe;
    });
    const valid = this.canDeploy(0, p.x, p.z) && u.elixirCost <= this.energy;
    const pulled: Actor[] = [], bypass: { actor: Actor; reason: string }[] = [];
    if (valid) {
      const candidates = [...this.units, ...probes];
      for (const a of this.units) {
        if (a.side !== 1 || a.hp <= 0 || a.stealth > 0) continue;
        if (probes.includes(this.target(a, candidates))) pulled.push(a);
        else if (probes.some((b) => distance(a, b) <= 4.2)) {
          const reason = this.towerOrder(a);
          if (reason) bypass.push({ actor: a, reason });
        }
      }
    }
    return { valid, range: probes[0].range, pulled, bypass };
  }
  towerOrder(a: Actor) {
    if (a.unit?.buildingOnly) return '只攻塔';
    return a.rushUntil > this.elapsed ? '冲锋中' : '';
  }
  private target(a: Actor, candidates = this.units) {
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
    if (this.towerOrder(a)) return target;
    let best = Math.min(distance(a, target), Math.max(5.6, a.range + 0.45));
    for (const b of candidates) {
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
    const awake = !a.summonName && hasSignature(u.rarity, a.has(3)) && a.skillCD <= 0 && a.silence <= 0;
    const id = u.id;
    const current = combatStats(u, a.level, a.mask, a.command, a.buff, b.shred > 0, a.shield / a.maxHp);
    a.stealth = 0;
    a.windup = 0;
    a.swing = a.recoverTime;
    a.casting = awake;
    a.followThrough = u.rarity >= 4 ? a.recoverTime + 0.22 : 0;
    const aimDist = Math.max(0.01, distance(a, b));
    a.lungeX = (b.x - a.x) / aimDist;
    a.lungeZ = (b.z - a.z) / aimDist;
    if (Math.abs(b.x - a.x) > 0.08) a.right = b.x > a.x;
    a.cd = current.interval;
    a.strikes++;
    a.run = 0;
    this.onWeapon?.(u, a.x, awake);
    const color = id === 240 ? '#ffda77' : (awake && spec.color) || tint(u.faction);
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
      a.skillCD = skillCooldown(spec, u.rarity, a.has(3));
      if (a.ledger?.key !== 'relief') this.onMetric?.('skill', id, a.side);
      if (id === 244) this.storms.push({ source: a, x: b.x, z: b.z, next: this.elapsed + stormDelay, left: 2 });
      if (id === 144) {
        a.tempest = frostDuration;
        a.frostTick = 0.5;
      }
      if (id === 145) a.demonTime = demonDuration;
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
      this.onFx?.({ kind: 'hit', from: a, to: b, color: '#ffdf78', text: spec.name, signature: id });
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
        secondary = secondaryScale(spec);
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
        if (id === 136 || id === 116 || id === 222) v.silence = silenceSeconds;
        if ([119, 132, 141, 226, 129].includes(id))
          v.burn = { source: a, damage: 0.15 * a.atk, next: 0.65, remaining: 3 };
        if ([117, 140, 220, 224, 231].includes(id)) this.interrupt(v, 0.62);
        if ([223, 227, 125].includes(id)) this.slow(v, 0.32, 2);
        if (id === 126) v.weaken = 3;
        if (id === 238 || id === 239) v.root = 1.65;
        if (id === 144 || id === 234) this.slow(v, 0.48, 2);
      }
      if (a.summonName === '水元素') this.slow(v, 0.24, 1.3);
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
      this.onMetric?.('charge', id, a.side);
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
    if (id === 250 || (awake && lineSkills.includes(id))) {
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
        const inLine = dot >= 0 && dot <= Math.max(5, a.range + 1) && Math.abs(dx * z - dz * x) <= 0.75;
        if (!inLine && !(id === 136 && distance(v, b) <= 2.35)) continue;
        this.damage(a, v, a.atk * lineScale);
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
          if (awake && spec.action === 'chain')
            this.onFx?.({ kind: 'shot', from: b, to: v, color, size: 5, chain: true });
          this.damage(a, v, a.atk * secondary);
          effects(v);
        }
    }
    effects(b);
  }
  private companion(a: Actor, target: Actor, range: number) {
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
    // Healing is independent of movement. Only follow a lead that is actually
    // closing on our target. Parked archers and trailing friends cannot veto an attack.
    const d = distance(a, target);
    if (a.crossing || d <= range + 1 || a.z * target.z <= 0 || Math.abs(a.z) <= BANK) return;
    return near.find(v => !v.isFlying && v.z * a.z > 0 && Math.abs(v.z) > BANK &&
      distance(a, v) > 2.25 && distance(v, target) < d - 1 && Math.abs(v.x - a.x) < 3.5);
  }
  private supportNeighbor(a: Actor) {
    let near: Actor | undefined;
    let best = 2.35;
    for (const v of this.units) {
      if (v === a || v.side !== a.side || v.hp <= 0 || !v.unit!.healerFollow || v.summonName || v.lane !== a.lane) continue;
      const gap = distance(a, v);
      if (gap < best) { best = gap; near = v; }
    }
    return near;
  }
  private frostField(a: Actor, point: { x: number; z: number }, radius: number, scale: number) {
    for (const v of this.units) {
      if (!this.eligible(a, v) || v.invulnerable > 0 || v.unit?.id === 248 || distance(v, point) > radius) continue;
      this.damage(a, v, a.atk * scale);
      if (v.hp > 0) this.slow(v, 0.48, 1.05);
    }
  }
  private advance(a: Actor, dt: number) {
    if (a.demonTime > 0) a.demonTime = Math.max(0, a.demonTime - dt);
    if (a.tempest > 0) {
      a.tempest = Math.max(0, a.tempest - dt);
      if ((a.frostTick -= dt) <= 1e-8) {
        a.frostTick += 0.5;
        this.frostField(a, a, 2.72, 0.13);
      }
    }
    const u = a.unit!;
    if (a.age < 0.14 && a.age + dt >= 0.14) this.onSound?.('land', a.x);
    const wing = this.onSound && hasWingBeat(u.id);
    const beat = wing ? Math.floor(wingPhase(a) / (Math.PI * 2)) : 0;
    a.age += dt;
    if (wing && a.age > 0.26 && a.stun <= 0 && beat !== Math.floor(wingPhase(a) / (Math.PI * 2)))
      this.onSound?.('wing', a.x);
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
    a.pivot = Math.max(0, a.pivot - dt);
    a.followThrough = Math.max(0, a.followThrough - dt);
    a.haste = Math.max(0, a.haste - dt);
    if ((a.buffTime -= dt) <= 0) a.buff = 0;
    if ((a.slowTime -= dt) <= 0) a.slow = 0;
    const prevX = a.x,
      prevZ = a.z;
    a.moving = false;
    a.windup = 0;
    a.facingHold = Math.max(0, a.facingHold - dt);
    const previousFacing = a.right;
    const syncKinematics = () => {
      if (a.right !== previousFacing && a.moving && !a.windup && !a.swing) {
        if (a.facingHold > 0) a.right = previousFacing;
        else {
          a.facingHold = 0.105;
          a.pivot = 0.14;
        }
      }
      const targetTurn = a.right ? 1 : -1;
      a.turn += (targetTurn - a.turn) * (1 - Math.exp(-dt * 20));
      a.gait += (Number(a.moving) - a.gait) * (1 - Math.exp(-dt * (a.moving ? 20 : 14)));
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
    const rushing = a.rushUntil > this.elapsed;
    const companion = !rushing && u.healerFollow && !a.summonName ? this.companion(a, b, a.range) : undefined;
    if (!rushing && a.root <= 0 && u.archetype === 'ranged' && a.stepCD <= 0) {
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
      this.onMetric?.('dash', u.id, a.side);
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
    // Start the pose before the existing hit tick, including the first hit on approach.
    // A target closing on us shortens the expected time until contact.
    const approach = Math.max(0, ((a.x - b.x) * b.vx + (a.z - b.z) * b.vz) / Math.max(0.01, d));
    const speed = a.speed * (1 - a.slow) * (a.charged ? 1.55 : 1) * (rushing ? 1.48 : a.haste > 0 ? 1.2 : 1);
    const lead = u.artillery
      ? 0.245
      : u.archetype === 'magic'
        ? 0.21
        : u.assassinDash
          ? 0.112
          : u.roleClass === 'tank'
            ? 0.195
            : 0.16;
    const eta = Math.max(a.cd, (d - range) / Math.max(0.1, speed + approach));
    if ((a.root <= 0 || d <= range) && eta < lead && a.swing <= 0) a.windup = clamp(1 - eta / lead, 0, 1);
    if (a.windup > 0) {
      a.lungeX = (b.x - a.x) / Math.max(0.01, d);
      a.lungeZ = (b.z - a.z) / Math.max(0.01, d);
    }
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
    const mate = u.spawnCount === 2 ? this.partners.get(a) :
      u.healerFollow && !a.summonName ? this.supportNeighbor(a) : undefined;
    const together = mate && mate.hp > 0 && Math.abs(mate.z - a.z) < 2.5 &&
      Math.abs(mate.x - a.x) < 3.1 && a.lane === mate.lane;
    const file = together ? (a.x < mate.x || (a.x === mate.x && a.gaitSeed < mate.gaitSeed) ? -1 : 1) : 0;
    // Aim either side of a shared building. Always check attacks against the actual target.
    if (file && !b.unit && a.z * b.z > 0 && Math.abs(a.z) > BANK)
      goal = { x: b.x + file * 0.91, z: b.z };
    const next = waypoint(a, goal, file);
    const length = distance(a, next);
    if (length < 0.001) {
      syncKinematics();
      return;
    }
    let dx = (next.x - a.x) / length, dz = (next.z - a.z) / length;
    if (companion && next === goal) {
      // Bias the route toward the front line without replacing the destination.
      const gap = distance(a, companion);
      dx += 0.36 * (companion.x - a.x) / gap;
      dz += 0.36 * (companion.z - a.z) / gap;
      const norm = Math.hypot(dx, dz);
      dx /= norm;
      dz /= norm;
    }
    if (together && next === goal && Math.abs(a.z) > BANK + 0.16 && Math.abs(dz) > 0.35) {
      // Close ranks along the direction of travel only. Open a lateral gap at walking speed.
      const clearance = clamp((d - range) / 0.85, 0, 1);
      const spread = clamp((1.65 - Math.abs(mate.x - a.x)) * 1.75, 0, 1.45);
      dx += file * spread * clearance;
      const norm = Math.hypot(dx, dz);
      dx /= norm;
      dz /= norm;
    }
    if (Math.abs(dx * length) > 0.18) a.right = dx > 0;
    else if (Math.abs(b.x - a.x) > 0.22) a.right = b.x > a.x;
    a.run += dt;
    const step = Math.min(
      length,
      a.speed * (a.charged ? 1.55 : 1) * (1 - a.slow) * (rushing ? 1.48 : a.haste > 0 ? 1.2 : 1) * dt,
    );
    a.moving = true;
    displace(a, dx * step, dz * step);
    const moved = Math.hypot(a.x - prevX, a.z - prevZ);
    const lastFoot = Math.floor(a.stride / 2);
    a.stride += moved * a.footRate;
    if (!airbornePose(a) && Math.floor(a.stride / 2) !== lastFoot) {
      this.onFoot?.(u, a.x, Math.abs(a.z) <= BANK);
      if (Math.abs(a.z) <= BANK) this.onSound?.('bridge', a.x);
    }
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
      this.elixir[side] = Math.min(10, this.elixir[side] + dt * this.incomeRate(side, double));
    }
    this.elapsed += dt;
    if (!double && this.elapsed >= 60) this.banner('⚡ 双倍圣水 2×', '#f69bff');
    // Blizzards persist at the original impact position, including after a kill.
    for (let i = this.storms.length - 1; i >= 0; i--) {
      const storm = this.storms[i];
      if (this.elapsed + 1e-8 < storm.next) continue;
      this.frostField(storm.source, storm, 3, stormPower);
      this.ring(storm, '#8adfff', 3);
      storm.next += stormDelay;
      if (!--storm.left) this.storms.splice(i, 1);
    }
    if (this.opts.ai !== false) this.think();
    for (const t of this.towers) if (!this.result) this.towerFire(t, dt);
    for (const a of this.units) if (a.hp > 0 && !this.result) this.advance(a, dt);
    for (let i = this.units.length - 1; i >= 0; i--) if (this.units[i].hp <= 0) this.units.splice(i, 1);
    this.separate();
    if (this.hasBanners)
      for (const a of this.units) {
        if (this.result) return;
        this.checkBreakthrough(a);
      }
    if (!this.result && this.sigils) {
      if (this.sigils.next !== undefined && this.elapsed >= this.sigils.next)
        this.banner('双桥夺印 · 派地面部队抵达桥心');
      this.sigils.update(this.elapsed, this.units, this.grantSigil);
    }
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
      rapid: this.rapid,
      deck: this.deck.slice(),
      victory,
      reason,
      mode: this.mode,
      playerFaction: this.factions[0],
      stageTitle: this.title,
      durationSec: Math.round(this.elapsed),
      crowns: [...this.crowns],
      sigils: this.sigils ? [...this.sigils.counts] : undefined,
      rallies: this.hasBanners ? [this.banners[0].hits, this.banners[1].hits] : undefined,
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

import { campaignLaw, firstAllianceDuel, type Law } from '../data/rivals';
import { FIRST_BOND_WINDOW, BONDS, formation, type HeroBond } from '../data/bonds';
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
import { RAID_BOSSES, UNITS, opposite, isPost } from '../data/units';
import { FrontlineMagic } from './FrontlineMagic';
import { alliedStronghold, playerTalents, siegeColumn, opponent, DOCTRINES, dailyBounty, TIERS, type ArmyPlan, type BountyResult } from '../data/rivals';
import { combatStats, countLit, FULL_CARD, lit, postRadius, strongholdStats } from '../data/talents';
import { dutyLoanStore, type PlayerStore } from '../state/PlayerStore';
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
export interface PvpArmy {
  name: string;
  faction: FactionId;
  deck: number[];
  levels: number[];
  masks: number[];
  command: number;
}
export interface BattleOptions {
  pvp?: { players:[PvpArmy,PvpArmy]; rule:'fair'|'free'; arenaId:ArenaId; seed:number };
  seed?: number;
  mode?: BattleMode;
  tier?: number;
  dutyId?: number;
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
  sourceId?: number;
  tier?: 'counter' | 'resist';
  playerAttack?: UnitDefinition['attackType'];
};
export const other = (i: Side): Side => (i ? 0 : 1);
export const tint = (f: FactionId) => (f === 'horde' ? '#ff5735' : '#48caff');
export const factionTitle = (f: FactionId) => (f === 'horde' ? '部落远征' : '联盟北伐');
export const names = {
  campaign: '远征',
  bounty: '每日宿敌',
  arena: '天梯竞技',
  practice: '练习对决',
  boss_raid: '首领竞技场',
} satisfies Record<BattleMode, string>;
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
  bond?: HeroBond;
  bondFull = false;
  bondActive = false;
  bondWard = false;
  bondRegen = 0;
  bonded(index: number) { return this.bondActive && this.bond === BONDS[index]; }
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
  onBridge = false;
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
  post = false;
  recalled = false;
  fallenAt = -Infinity;
  hatchAt = 0;
  guardUntil = 0;
  linked?: Actor;
  linkUntil = 0;
  drainUntil = 0;
  drainRate = 0;
  morph = 0;
  morphImmuneUntil = 0;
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
  charging = false;
  // Count actual strikes, not time spent approaching a bridge.
  opener = 0;
  tailTime = 0;
  swingTime = 0;
  canCast(eta = 0) {
    return !!this.unit && !this.summonName && !this.post && !this.morph && this.strikes >= this.opener &&
      hasSignature(this.unit.rarity, this.has(3)) && this.skillCD <= eta && this.silence <= eta;
  }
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
    return !!this.unit?.isFlying || this.summonName === '烈焰凤凰';
  }
  get egg() {
    return this.hatchAt > 0;
  }
  get fixed() {
    return this.post || this.egg;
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

const SIDES = [0, 1] as const;
const LANES = [-1, 1] as const;
const SIEGE_OFFSETS = [-0.6, 0.6];
const IGNITE = [138, 236, 150, 146];
const SHRED = [120, 147, 246];
const STUN = [127, 134, 232, 241, 243, 244];
const BURN = [119, 132, 141, 226, 129];
const DAZE = [117, 140, 220, 224, 231];
const SLOW = [223, 227, 125];
const CLEAVE = [121, 128, 135, 137, 144, 148, 245];
const ARMOR = [123, 217, 225, 229, 241, 248];
const ATTACK_BUFF = [121, 128, 139, 218, 226];
const RALLY = [117, 120, 140, 231];

type HandTest = (unit: UnitDefinition) => boolean;
const handTest = {
  magic: u => u.attackType === 'magic' && !u.buildingOnly,
  antiAirMagic: u => u.attackType === 'magic' && !u.buildingOnly && u.canTargetAir,
  guard: u => u.roleClass === 'tank' && !u.buildingOnly,
  siege: u => u.buildingOnly,
  forwardSiege: u => u.buildingOnly && !u.artillery,
  flank: u => u.buildingOnly || u.chargeTrait || u.isFlying,
  dive: u => u.assassinDash,
  counter: u => u.chargeTrait || u.id === 136,
  screen: u => u.elixirCost <= 2 && !u.buildingOnly,
  raider: u => u.buildingOnly || u.chargeTrait || u.assassinDash || u.isFlying,
  rush: u => u.chargeTrait || u.buildingOnly,
  tank: u => u.roleClass === 'tank',
  artillery: u => u.artillery,
  squad: u => u.buildingOnly || u.chargeTrait || u.assassinDash || u.spawnCount > 1,
  air: u => u.rarity === 5 || u.canTargetAir,
  bait: u => u.spawnCount === 2 && !u.isFlying,
  heavy: u => u.roleClass === 'tank' && u.elixirCost >= 4,
} satisfies Record<string, HandTest>;

const fastRivals = [3, 5, 6];
const hasArrowGuard = (a: Actor) => a.arrowGuard;
const groundColumn = (a: Actor) => a.z < 4 && !a.isFlying;
const exposedBack = (a: Actor) => !a.isFlying && !a.summonName && a.range >= 3 && a.z < -.7 &&
  (a.unit!.rarity >= 4 || a.skillCD > 1.8 && a.strikes > 0);
const heavyThreat = (a: Actor) => a.armor === 'heavy' && a.z < 2 && !a.summonName && a.unit!.id !== 248;
const artilleryCrew = (a: Actor) => a.side === 1 && a.hp > 0 && a.unit?.artillery;
const guardingTank = (a: Actor) => a.side === 1 && a.hp > 0 && a.unit?.roleClass === 'tank' && a.z > -5;
const leadingEnemy = (a: Actor) => a.side === 1 && a.hp > 0 && a.z >= -4;
const chargingThreat = (a: Actor) => !a.isFlying && a.unit!.chargeTrait && !a.unit!.buildingOnly &&
  a.z < 1.65 && a.z > -5.6 && a.run >= .75 && a.stealth <= 0;
const advancedThreat = (a: Actor) => a.z < -1.7 || (a.z < 2 && (a.unit!.buildingOnly || a.isFlying));
const bossTarget = (a: Actor) => a.stealth <= 0 && a.z < 1.5;
const siegeThreat = (a: Actor) => a.z < 3 && a.unit!.buildingOnly;
const airThreat = (a: Actor) => a.isFlying && a.z < 5;
// Threats arrive in stable z order, so a depth threshold only needs the front actor.
function before(threats: Actor[], depth: number) {
  return threats.length && threats[0].z < depth ? threats[0] : undefined;
}

export class CombatSim {
  arena: Arena;
  readonly stage: number;
  private readonly openingDrill: boolean;
  private readonly entranceGap: number;
  readonly mode: BattleMode;
  readonly factions: [FactionId, FactionId];
  readonly towers: Actor[] = [];
  readonly keeps: Actor[] = [];
  readonly units: Actor[] = [];
  private readonly magic = new FrontlineMagic(this);
  // Demonstration replays discard their actors but reuse this simulation.
  resetStageMagic() { this.magic.reset(); this.storms.length = 0; }
  readonly ledger = new Map<string, BattleDamageEntry>();
  readonly awayLedger?: Map<string, BattleDamageEntry>;
  readonly deck: number[];
  readonly queues: [number[], number[]];
  readonly rapid: boolean;
  readonly enemy: ArmyPlan;
  readonly bounty?: BountyResult;
  readonly rule?: Law;
  readonly doubleAt: number;
  readonly tactics = { flank:0, dive:0, breaker:0, screen:0, escort:0, rush:0 };
  readonly elixir = [5, 5];
  readonly spent = [0, 0];
  readonly crowns: [number, number] = [0, 0];
  readonly banners = [banner(), banner()];
  readonly sigils?: BridgeSigils;
  readonly usedArrow = [false, false];
  private readonly arrowReadyAt: number;
  private emergencyUnlocked = false;
  private opposingEmergency = false;
  readonly matchVariant: number;
  readonly bossId: number;
  readonly boss: boolean;
  readonly title: string;
  readonly average: number;
  private readonly advanceScale: number;
  readonly command: number;
  elapsed = 0;
  private readonly storms: { source: Actor; x: number; z: number; next: number; left: number }[] = [];
  phase: 'combat' | 'settled' = 'combat';
  overtime = false;
  result?: BattleSettlementReport;
  onFx?: (e: Effect) => void;
  onMetric?: (event: 'boss_spawn' | 'breach' | 'skill' | 'item' | 'deploy' | 'summon' | 'revive' | 'detonate' | 'charge' | 'dash', id: number | string, side: Side) => void;
  onWeapon?: (u: UnitDefinition | undefined, x: number, signature?: boolean) => void;
  onRiverImpact?: (kind: 'heavy' | 'arrow', source: Point) => void;
  onFoot?: (unit: UnitDefinition, x: number, bridge: boolean) => void;
  onSound?: (
    name: 'land' | 'wing' | 'ward' | 'strike' | 'rally' | 'breach' | 'siege' | 'flare' | 'bridge' | 'legion' | 'surge',
    x: number,
  ) => void;
  // Successful uses persist until settlement, independent of active effect timers.
  // PvpView has already rotated factions into local order. Health bars still use side.
  bannerFaction(side:Side):FactionId {
    return this.factions[side];
  }
  get itemUsed() {
    return (
      !!this.sigils?.counts.some(Boolean) ||
      this.usedArrow[0] ||
      this.usedArrow[1] ||
      this.banners[0].used > 0 ||
      this.banners[1].used > 0
    );
  }
  protected nextAI = 1.6;
  private pushLane = -BRIDGE_X;
  private readonly formations: ReturnType<typeof formation>[];
  private readonly partners = new WeakMap<Actor, Actor>();
  private follow = false;
  private readonly matchId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  constructor(
    readonly store: PlayerStore,
    readonly opts: BattleOptions = {},
  ) {
    this.mode = opts.pvp ? 'practice' : opts.mode ?? 'campaign';
    this.stage = clamp(
      Math.trunc(opts.stage ?? opts.stageNumber ?? store.army.stage) || 1,
      1,
      Number.MAX_SAFE_INTEGER - 1,
    );
    // Teaching the button writes arrowTaught during the match. Keep this lesson playable.
    this.arrowReadyAt = opts.pvp ? 28 : !store.data.arrowTaught || (this.mode === 'campaign' && this.stage <= 2) ? 0 : 28;
    const daily=this.mode==='bounty'?dailyBounty(store):undefined;
    if (opts.pvp) this.awayLedger = new Map();
    const f = store.faction, foe = opts.pvp?.players[1].faction ?? daily?.faction ?? opposite(f);
    const tier=Number.isInteger(opts.tier) && daily && opts.tier!>=0 && opts.tier!<=Math.min(2,daily.stars) ? opts.tier! : 0;
    if (daily) this.bounty={date:daily.date, tier, rule:daily.rule, stars:daily.stars};
    this.rule = daily?.rule ?? (!opts.pvp && this.mode === 'campaign' ? campaignLaw(this.stage) : undefined);
    this.doubleAt=this.rule?.id==='arcane'?30:60;

    this.factions = [f, foe];
    if ((this.hasBanners && opts.sigils) || this.rule?.id === 'bridges') this.sigils = new BridgeSigils();
    this.arena = opts.arenaId
      ? findArena(opts.arenaId)
      : this.mode === 'arena'
        ? ladderArena(store.army.rating)
        : stageArena(this.mode === 'campaign' ? this.stage : Math.min(this.stage, 60));
    this.boss = (this.mode === "campaign" && this.stage % 5 === 0) || this.mode === 'boss_raid';
    this.rapid = !!opts.rapid && store.unlockAll && this.mode === 'campaign' && !this.boss;
    this.openingDrill = this.mode === 'campaign' && this.stage === 1;
    if (this.rapid) this.elixir.fill(6.5);
    else if (this.openingDrill) this.elixir[0] = 5.5;
    this.bossId =
      this.mode==='boss_raid' && opts.bossId && (UNITS[opts.bossId]?.faction === foe || UNITS[opts.bossId]?.isNeutral)
        ? opts.bossId
        : RAID_BOSSES[f][Math.max(0, Math.floor(this.stage / 5) - 1) % 6];
    const guest = opts.pvp?.players[1];
    const plan = guest ? {
      deck: guest.deck.slice(), command: guest.command, counter:false,
      level: Math.round(guest.levels.reduce((sum,x)=>sum+x,0)/8),
      mask:guest.masks[0], variant:opts.pvp!.seed
    } : opponent(store,this.mode,this.stage,foe,tier,daily,opts.seed,this.bossId);
    this.enemy=plan;
    // The first arena tile covers many matches. Only the first actual visit
    // gets a response window between the first two paid orders.
    const entry = firstAllianceDuel(store,this.mode,this.stage);
    this.entranceGap = entry ? 5 : 0;
    this.supportGap=this.supportInterval();
    this.matchVariant=plan.variant;
    if(!opts.pvp && opts.seed==null && opts.ai!==false)store.takeVariant(this.enemy.deck);
    this.deck = store.deck.slice();
    this.formations = [formation(this.deck), formation(this.enemy.deck)];
    this.average = levelMean(this.deck, store);
    // A single battlefield tier for both armies. No advantage from faction, seed or score.
    this.advanceScale = clamp(((guest ? (this.average + this.enemy.level)/2 : this.average) - 10) / 4, 0, 1);
    this.advanced = !!this.enemy.rival;
    this.queues = [this.deck.slice(), this.enemy.deck.slice()];
    if(this.mode==='campaign' && this.stage<=2) this.nextAI=4.5;
    if(daily || this.mode==='arena') this.nextAI=DOCTRINES[this.enemy.rival!.id].delay;
    if(entry) this.nextAI=Math.max(4.5,this.nextAI);
    if(this.mode==='campaign' && this.stage===5) this.nextAI=1;
    if(this.mode==='campaign' && this.stage===6) this.nextAI=2.6;
    this.command = store.army.command;
    const trial = this.stage === 100 ? '百关诸神试炼' : this.stage % 25 === 0 ? '诸神里程试炼' : this.rule?.name;
    this.title = this.bounty ? TIERS[tier].name+' · '+this.bounty.rule.name :
      this.mode==='arena' ? '天梯 · '+this.enemy.rival!.name :
      this.mode === 'campaign'
        ? factionTitle(f) + ' · 第 ' + this.stage + ' 关' + (this.rule ? ' · ' + trial : '')
        : this.mode === 'boss_raid'
          ? '首领 · ' + UNITS[this.bossId].name
          : (opts.location ?? (this.sigils ? '双桥夺印' : this.hasBanners ? '冲锋旗试炼' : names[this.mode]));
    if (lit(this.command, 6)) this.elixir[0]++;
    if (lit(this.enemy.command,6)) this.elixir[1]++;
    for (const side of SIDES) {
      const army=opts.pvp?.players[side];
      const nodes=army?.masks.map(countLit).sort((a,b)=>b-a);
      const forts = army && nodes ? strongholdStats(side ? this.enemy.level : this.average,
        nodes.reduce((a,b)=>a+b,0)/16 + (nodes[0]+nodes[1])/4, army.command) : side ? strongholdStats(this.enemy.level, countLit(this.enemy.mask & FULL_CARD), this.enemy.command, {
        bastion: this.boss || (this.mode === 'campaign' && this.stage >= 11),
        fortifiedGuards: this.stage >= 10 && (this.mode === 'campaign' || this.boss),
      }) : alliedStronghold(store);
      for (let i = 0; i < 3; i++) {
        const king = i === 2;
        const a = new Actor(
          side,
          king ? 0 : (i ? 1 : -1) * BRIDGE_X,
          (side ? -1 : 1) * (king ? KING_Z : PRINCESS_Z),
          king ? 'king' : 'guard',
        );
        a.command = side ? this.enemy.command : this.command;
        const stats = king ? forts.king : forts.guard;
        a.maxHp = a.hp = stats.hp;
        // Only the enemy flank towers in the first two campaign missions are weakened.
        if (side && !king && this.mode === 'campaign' && this.stage <= 2)
          a.maxHp = a.hp = [980, 1470][this.stage - 1];
        a.active = !king;
        a.atk = stats.atk;
        a.interval = stats.interval;
        a.range = king ? 6.4 : 7.15;
        a.ledger = this.record('tower' + i, 0, towerNames[side && i < 2 ? 1-i : i], side);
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
    if (this.opts.pvp || this.boss || this.sixGodTrial) for (const id of ARROW_GUARD[this.factions[1]]) ids.add(id);
    if (this.sigils) for (const id of Object.values(drumRider)) ids.add(id);
    for (const id of ids) {
      const pet = summons[id];
      if (id === 151) { ids.add(903); ids.add(904); }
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
  // Called only after a successful hand placement. The persisted graduation
  // edge is the receipt: retries, summons and reloading cannot grant it twice.
  finishPlacementLesson() {
    if (!this.store.recordDeployment()) return;
    const { id, elixirCost } = this.store.commander;
    const at = this.queue.indexOf(id);
    if (at < 0 || at > 4) return;
    if (at === 4) [this.queue[3], this.queue[4]] = [id, this.queue[3]];
    this.elixir[0] = Math.min(10, Math.max(this.energy, elixirCost));
    return id;
  }
  private incomeRate(side: Side, double: boolean) {
    const command=side?this.enemy.command:this.command;
    const bonus = (lit(command, 7) ? 0.02 : 0) + (double && lit(command, 9) ? 0.02 : 0);
    return (double ? 2 : 1) * (1 + bonus) / (this.rapid ? 2 : 2.4);
  }
  private drillRate(normal: number) {
    return normal * (this.rapid ? 2 / 1.50 : 2.4 / 1.85);
  }
  secondsToAfford(cost: number) {
    const missing = Math.max(0, cost - this.energy);
    const untilDouble = Math.max(0, this.doubleAt - this.elapsed);
    const normal = this.incomeRate(0, false);
    if (this.openingDrill && this.elapsed < 45) {
      const seconds = 45 - this.elapsed;
      const boosted = this.drillRate(normal);
      if (missing <= seconds * boosted) return missing / boosted;
      return seconds + (missing - seconds * boosted) / normal;
    }
    return missing <= untilDouble * normal ? missing / normal :
      untilDouble + (missing - untilDouble * normal) / this.incomeRate(0, true);
  }
  get energy() {
    return this.elixir[0];
  }
  get skyArrowEmergency() {
    return this.emergencyFor(0);
  }
  emergencyFor(side:Side) {
    if (side ? this.opposingEmergency : this.emergencyUnlocked) return true;
    if (this.elapsed >= this.arrowReadyAt) return false;
    for (let i = 0; i < 3; i++) {
      const t = this.towers[side*3+i];
      if (t.hp < t.maxHp * .72) return true;
    }
    let deep = 0;
    for (const a of this.units) if (a.side !== side && a.hp > 0 && a.z * (side ? -1 : 1) > 2.2 && ++deep >= 3) return true;
    return false;
  }
  get skyArrowWait() {
    return this.skyArrowEmergency ? 0 : Math.max(0, Math.ceil(this.arrowReadyAt - this.elapsed - 1e-8));
  }
  get usedSkyArrowThisMatch() {
    return this.usedArrow[0];
  }
  get remaining() {
    return Math.max(0, (this.overtime ? 180 : 120) - this.elapsed);
  }
  private record(key: string, id: number, name: string, side: Side = 0) {
    const book = side ? this.awayLedger : this.ledger;
    if (!book) return;
    if (!book.has(key)) book.set(key, entry(key, id, name));
    return book.get(key)!;
  }
  private banner(text: string, color = '#ffda8a') {
    this.onFx?.({ kind: 'banner', from: this.keeps[0], text, color });
  }
  ring(from: Point, color: string, size = 1) {
    this.onFx?.({ kind: 'ring', from, color, size });
  }
  spawn(side: Side, id: number, x: number, z: number, reinforcement = false, summonName = '', recalled = false) {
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
    a.post = isPost(id);
    a.recalled = recalled;
    a.reinforcement = reinforcement;
    a.summonName = summonName;
    a.boss = !!(this.boss && side && id === this.bossId && !reinforcement);
    a.command = reinforcement ? 0 : side ? this.enemy.command : this.command;
    a.mask = reinforcement ? 0 : side ? this.enemy.mask : this.store.data[this.factions[0]].cards[id].mask;
    a.level = side ? this.enemy.level : reinforcement ? this.average : this.store.powerLevel(id);
    const army = this.opts.pvp?.players[side];
    if (army && !reinforcement) {
      const index=army.deck.indexOf(id);
      a.mask=army.masks[index] ?? 0;
      a.level=army.levels[index] ?? (side ? this.enemy.level : this.average);
    }
    const stats = combatStats(u, a.level, a.mask, a.command, 0, false, 0, this.computedStats);
    a.hp = a.maxHp = stats.finalHp;
    a.shield = stats.shield;
    a.armor = u.armorType;
    a.atk = stats.finalAtk;
    a.interval = stats.interval;
    a.opener = u.rarity === 5 || u.roleClass === 'tank' || u.artillery || u.atkInterval >= 1.2 ? 1 : 2;
    // Usually expires in transit. At contact a true attack is still required.
    a.skillCD = Math.min(u.rarity === 5 ? 1.32 : a.opener === 2 ? 2.12 : 1.8, a.interval * a.opener + .26);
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
    const law=this.rule?.id;
    if (law==='shadow' && (u.assassinDash || u.archetype==='ranged')) a.speed*=1.15;
    if (law==='wings' && u.isFlying) a.speed*=1.2;
    if (law==='aegis' && u.archetype==='melee' && !u.isFlying) a.shield+=.1*a.maxHp;
    if (reinforcement || (u.isFlying && a.has(1))) a.haste = 3;
    if (!summonName) a.ledger = this.record('card' + id, id, u.name, side);
    a.right = x < 0;
    a.turn = a.right ? 1 : -1;
    a.stride = a.gaitSeed = (this.units.length * 1.37) % 4;
    a.lungeZ = side ? 1 : -1;
    clampGroundPositionOutOfRiver(a);
    this.units.push(a);
    if (a.post) this.magic.deployPost(a);
    const team = !reinforcement && !summonName && this.formations[side].get(id);
    if (team) {
      a.bond = team.bond;
      a.bondFull = team.full;
      this.refreshBond(a);
    }
    this.ring(a, tint(u.faction), 1.2);
    if (!summonName && !recalled) {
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
        for (const lane of LANES) this.summon(a, 101, '亡灵军团', center - x + lane * 1.06, front * room);
        const rear = pocket ? Math.min(1.15, Math.max(0, Math.abs(z) - BANK - 0.04)) : 1.15;
        this.summon(a, 104, '亡灵军团', 0, -front * rear);
      }
      if (this.units.length > beforeSummons) this.onMetric?.('summon', id, side);
      if (id === 246) a.cd = 1.4;
    }
    return a;
  }
  summon(owner: Actor, id: number, name: string, dx = owner.x > 0 ? -0.92 : 0.92, dz = 0) {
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
    if (name === '烈焰凤凰') {
      pet.range = 3.8;
      pet.maxHp = pet.hp = owner.maxHp * .4;
    }
    pet.summonScale = pet.atk / combatStats(pet.unit!, pet.level, 0, 0, 0, false, 0, this.computedStats).finalAtk;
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
    return pet;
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
    // Buy early escorts only out of guaranteed income. A two-lane rush
    // can finish before a completely empty reserve refills. Never borrow
    // prospective Echo refunds, even when the commander is still in hand.
    if (side && this.boss && this.bossSpawnAt===undefined && id!==this.bossId &&
        this.elapsed<18) {
      const deadline=lit(this.enemy.mask,11)?18:26;
      const guaranteed=this.elixir[1]+(deadline-this.elapsed)*this.incomeRate(1,false);
      if (guaranteed-cost < UNITS[this.bossId].elixirCost) return false;
    }
    if (side && this.boss && id === this.bossId && this.bossSpawnAt === undefined &&
        this.elapsed < Math.max(this.bossEarliest, this.chapterRecovery)) return false;
    const pair = UNITS[id].spawnCount === 2;
    const center = pair ? this.formationCenter(side, x, z, .4) : x;
    const first = pair ? center - .4 : x, second = pair ? center + .4 : undefined;
    const left = this.spawn(side, id, first, z);
    if (!left) return false;
    if (second !== undefined) {
      const right = this.spawn(side, id, second, z)!;
      this.partners.set(left, right);
      this.partners.set(right, left);
    }
    this.elixir[side] -= cost;
    if (side && this.entranceGap && this.elapsed < 18 && !left.boss)
      this.nextSupport = this.elapsed + this.entranceGap;
    this.spent[side] += cost;
    if (side && this.sixGodTrial && !this.trialLane && id === this.enemy.rival?.leader)
      this.trialLane = laneAt(x);
    if (side && !left.boss && this.supportGap && (!this.boss || this.bossSpawnAt !== undefined))
      this.nextSupport = this.elapsed + this.supportGap;
    q[slot] = q[4];
    for (let i = 5; i < q.length; i++) q[i - 1] = q[i];
    q[q.length - 1] = id;
    this.onMetric?.('deploy', id, side);
    if (side === 1 && left.boss && !left.reinforcement && this.bossSpawnAt === undefined) {
      this.bossSpawnAt = this.elapsed;
      if (this.mode === 'campaign' && this.stage === 10 && this.factions[0] === 'alliance' && countLit(this.command)<3)
        this.nextSupport = this.elapsed + 5;
      this.enemyFlareLockUntil = Math.max(this.enemyFlareLockUntil, this.elapsed +
        Math.max(this.bossGap, this.mode === 'campaign' && this.stage <= 8 ? 8 : 5));
      this.onMetric?.('boss_spawn', id, side);
    }
    if (side === 1 && this.mode === 'campaign' && this.stage === 5 && this.bossSpawnAt !== undefined) {
      // Once the first boss joins, let players answer each paid wave.
      const pause = this.waveRecovery(this.elapsed === this.bossSpawnAt);
      this.chapterRecovery = Math.max(this.chapterRecovery, this.elapsed + pause);
    }
    return true;
  }
  private arrowDay?:string;
  /** Only the accepted seat handoff can release a spent, unsettled solo arrow. */
  releaseForMatch(){
    const day=this.arrowDay;
    this.arrowDay=undefined;
    if(day&&!this.result)this.store.returnInterruptedArrow(day);
  }
  fireSkyArrow(side: Side = 0) {
    if (this.result || this.usedArrow[side]) return false;
    if (this.opts.pvp) {
      if (this.elapsed + 1e-8 < this.arrowReadyAt && !this.emergencyFor(side)) return false;
    } else if (!side && (this.skyArrowWait > 0 || !this.store.consumeArrow())) return false;
    if (!this.opts.pvp && side && !this.boss && !(this.sixGodTrial && this.counterFlareReady())) return false;
    if (!this.opts.pvp && side) {
      if (this.elapsed < this.enemyFlareLockUntil ||
          (this.mode === 'campaign' && (this.stage === 5 || this.stage >= 20) && !this.bossFlareReady())) return false;
      // nextAI alone is bypassed by reserveBoss when fully funded.
      const rest = this.mode === 'campaign' && this.stage <= 8 ? 6.5 :
        this.supportGap && (!this.boss || this.bossSpawnAt !== undefined) ? 8 : 4.5;
      const pause = this.bossSpawnAt === undefined ? Math.max(rest, this.bossGap) : rest;
      this.chapterRecovery = Math.max(this.chapterRecovery, this.elapsed + pause);
      this.nextAI = Math.max(this.nextAI, this.chapterRecovery);
    }
    if(!side&&!this.opts.pvp)this.arrowDay=this.store.day.date;
    this.usedArrow[side] = true;
    this.onMetric?.('item', 'arrow', side);
    this.onSound?.('flare', 0);
    const faction = this.factions[side],
      color = tint(faction);
    const text = faction === 'horde' ? '🏹 部落四将 · 传说驰援' : '🏹 联盟四将 · 传说驰援';
    this.onFx?.({ kind: 'flare', from: this.keeps[side], text: side ? '敌方援军 · ' + text : text, color });
    const guards = ARROW_GUARD[faction];
    for (let i = 0; i < guards.length; i++) {
      const id = guards[i];
      const sign = i < 2 ? -1 : 1;
      const first = this.units.length;
      this.spawn(side, id, sign * (i % 2 ? 0.95 : 1.65), (side ? -1 : 1) * (i % 2 ? 11.3 : 10.25), true);
      const ledger = this.record('arrow' + id, id, '穿云箭 · ' + UNITS[id].name, side);
      for (let k = first; k < this.units.length; k++) {
        this.units[k].arrowGuard = true;
        this.units[k].ledger = ledger;
      }
    }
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
      !a.fixed &&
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
      b.ready > this.elapsed
    ) return false;
    let found = false;
    for (const a of this.units) {
      if (this.rallyable(a, side, lane)) { found = true; break; }
    }
    if (!found) return false;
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
    support.ledger = this.record('banner', 0, '冲锋旗支援', a.side);
    this.onFx?.({ kind: 'shot', from: support, to: tower, color: '#ffcf66', size: 13 });
    this.damage(support, tower, BANNER.support, '破阵 ');
  }
  // Count only visible plays. Hold a reserve at high ranks and never give the AI free energy.
  private advanced = false;
  private committed?: { lead: Actor; lane: number; until: number };
  private nextFlank = 0;
  protected get bossEarliest() { return 18; }
  protected waveRecovery(first: boolean) { return first ? 6.5 : Math.min(4, this.supportGap); }
  protected countersFirstBoss(bond: HeroBond) { return bond.stage === 5; }
  private chapterRecovery = 0;
  private readonly supportGap: number;
  private nextSupport = 0;
  protected enemyFlareLockUntil = 0;
  private openingBondAnswered = false;
  // Space follow-ups to the paid boss or opening pair. In particular the
  // Alliance relief squad fields multiple tanks alongside a healer.
  private supportInterval() {
    const echo = lit(this.enemy.mask, 11);
    if (this.boss && this.stage >= 20 && !echo) return 3.5;
    if (this.mode !== 'campaign') return 0;
    const alliance = this.factions[1] === 'alliance';
    // Let the player answer the first tank/escort before the next paid wave.
    if (this.stage === 3 || this.stage === 4) return 5;
    if (this.stage === 5) {
      if (echo) return 1.5;
      if (countLit(this.enemy.mask) <= 1) return 4;
      return alliance ? 8 : Math.max(4, 8 - this.enemy.level);
    }
    // Give the opening column one response window between paid orders.
    // The Alliance siege line has an extra tank and healer (as in stage ten).
    if (this.stage === 9 && !echo) return alliance ? (this.rapid ? 8.5 : 9.5) : (this.rapid ? 5.5 : 7.5);
    if (this.stage === 10) {
      if (echo) return 2;
      const player = playerTalents(this.store);
      if (!alliance && player.playerCmdNodes < 3) return 8;
      if (player.echo) return alliance ? 8.5 : 7;
      return alliance ? 10 : Math.max(6, 7.5 - player.playerCoreNodes);
    }
    if (this.sixGodTrial) return echo ? 4 : alliance ? (this.stage === 11 ? 8.5 : 10) : 6;
    // The first master boss already has all 18 command nodes. Spread its
    // paid escorts out until the player's mirrored card tree catches up.
    if (this.stage === 15 && !echo)
      return clamp((alliance ? 20 : 17) - 1.75 * countLit(this.enemy.mask), 0, 17);
    return 0;
  }
  // Stage 10 also guarantees a 6.5 s gap in either order, even at full elixir.
  private get bossGap() {
    return this.mode === 'campaign' && this.stage <= 10 ? 6.5 : 0;
  }
  private pick(test: HandTest, budget = this.elixir[1]) {
    const q = this.queues[1];
    for (let i = 0; i < 4; i++) {
      const u = UNITS[q[i]];
      if (u.elixirCost <= budget && test(u)) return i;
    }
    return -1;
  }
  // Apply the opening setback to every paid AI order, including scripted lesson waves.
  private deployAI(threats: Actor[], slot: number, x: number, z: number) {
    const outpost = this.mode === 'campaign' && this.stage === 9;
    const setback = outpost ? -8 : -5.8;
    if (this.elapsed < (outpost ? 14 : 12) && z > setback) {
      // A push on one bridge does not justify an early drop on the other.
      let defended = false;
      for (const a of threats) {
        if (a.z >= -1.5) break;
        if (laneAt(a.x) === laneAt(x)) { defended = true; break; }
      }
      if (!defended) z = setback;
    }
    return this.deploy(slot, x, z, 1);
  }
  private play(threats: Actor[], slot: number, x: number, z: number, kind: keyof CombatSim['tactics']) {
    if (slot < 0 || !this.deployAI(threats, slot, clamp(x, -7, 7), clamp(z, -11.4, -1.85))) return false;
    this.tactics[kind]++;
    this.nextAI = this.elapsed + DOCTRINES[this.enemy.rival!.id].interval;
    return true;
  }
  private covered(lane: number, z: number) {
    for (const t of this.units) if (t.side === 1 && t.hp > 0 && t.z > z && lane * t.x > 0) return true;
    return false;
  }
  private supportSlot(lane: number, danger?: Actor) {
    const cover = this.covered(lane, -4.5);
    let slot = -1, best = -Infinity;
    for (let i = 0; i < 4; i++) {
      const u = UNITS[this.queues[1][i]];
      if (u.elixirCost > this.elixir[1]) continue;
      const score = (u.spawnCount > 1 ? 3 : 0) + (cover && u.buildingOnly ? 6 : 0) +
        (cover && u.attackRange > 3 ? 2 : 0) + (danger?.isFlying && u.canTargetAir ? 5 : 0) +
        (!cover && u.roleClass === 'tank' ? 1 : 0);
      if (score > best) { slot = i; best = score; }
    }
    return slot;
  }
  private hasProtector(target: Actor, dive: boolean) {
    for (const t of this.units) {
      if (t.side !== 1 || t.hp <= 0) continue;
      if (dive ? t.unit!.assassinDash && distance(t, target) < 4 : !t.isFlying && distance(t, target) < 1.9)
        return true;
    }
    return false;
  }
  private counterPlay(threats: Actor[]) {
    const rival = this.enemy.rival;
    if (!rival) return false;
    const style=DOCTRINES[rival.id], own=this.elixir[1], q=this.queues[1];
    if(this.mode==='campaign' && !this.enemy.counter)return false;
    const duel = this.mode==='bounty'||this.mode==='arena';
    if(duel && !this.spent[1] && !before(threats, 0)){
      const slot=style.open, u=UNITS[q[slot]];
      if(own<u.elixirCost)return true;
      const fast=fastRivals.includes(rival.id);
      const lane=fast&&threats.length?-laneAt(threats[0].x):this.pushLane;
      this.pushLane=-lane;
      const n=this.units.length;
      if(this.play(threats, slot,lane,fast?-2.1:u.roleClass==='tank'?-10.65:-6.5,'rush')){
        if(u.roleClass==='tank')this.committed={lead:this.units[n],lane,until:this.elapsed+14};
        return true;
      }
    }
    if(!this.enemy.counter)return false;
    // Punish a massed push on the open bridge, but never sacrifice a threatened tower.
    const chapter=this.mode==='campaign' && this.stage>=9 && this.stage<=12;
    const siege=chapter && siegeColumn(this.stage,this.matchVariant);
    const echo=lit(this.enemy.mask,11), horde=this.factions[1]==='horde';
    // A siege crew without attack-speed training cannot race four guards.
    // Bank only against visible reinforcements, draw the vanguard towards
    // the middle with a screen, and keep the caster behind that screen.
    if(siege && !echo && !lit(this.enemy.mask,2) && threats.some(hasArrowGuard)){
      const column=threats.find(groundColumn);
      if(!column && own<9.9)return true;
      if(column){
        const lane=laneAt(column.x);
        if(this.play(threats, this.pick(handTest.magic),lane*.57,Math.min(-5,column.z-4.5),'breaker'))return true;
        if(this.play(threats, this.pick(handTest.guard),lane*.4,Math.min(-2.15,column.z-.7),'screen'))return true;
        if(this.play(threats, this.pick(handTest.siege),-lane,-1.9,'flank'))return true;
      }
    }
    if(chapter && horde && this.stage>=9 && this.elapsed>=25 && !echo && this.elapsed>=this.nextFlank && !before(threats, -2.4)){
      const lane=threats.length?-laneAt(threats[0].x):this.pushLane;
      const front=this.pick(handTest.forwardSiege);
      const slot=front>=0?front:this.pick(handTest.flank);
      if(this.play(threats, slot,lane,-1.96,'flank')){
        this.pushLane=-lane;
        this.nextFlank=this.elapsed+11;
        return true;
      }
    }
    // An exposed back line is vulnerable after casting. Do not read the next card.
    const back = threats.find(exposedBack);
    if (back && !this.hasProtector(back, true)) {
      const slot=this.pick(handTest.dive) ;
      const response=slot>=0?slot:this.pick(handTest.counter);
      if(this.play(threats, response,back.x+Math.sign(back.x||1)*1.8,back.z-1.4,'dive'))return true;
    }
    const pincer = siege && !echo;
    const flankReady = this.elapsed >= this.nextFlank && (!pincer || this.elapsed >= (this.rapid ? 18 : 12));
    let front: Actor | undefined, left = -1, right = -1, stacked: Actor | undefined;
    let leftCount = 0, rightCount = 0, leftDanger = false, rightDanger = false;
    let leftFront = false, rightFront = false;
    for (let i = 0; i < threats.length; i++) {
      const t = threats[i];
      if (t.z < 0) { if (t.x < 0) leftDanger = true; if (t.x > 0) rightDanger = true; }
      if (t.summonName || t.z >= 6.5) continue;
      front ??= t;
      if (t.x < 0) leftFront = true;
      if (t.x > 0) rightFront = true;
      if (!pincer && t.unit!.rarity !== 5) continue;
      if (t.x < 0) { if (leftCount === 0) left = i; leftCount++; }
      if (t.x > 0) { if (rightCount === 0) right = i; rightCount++; }
    }
    // The first qualifying actor wins, even if the other lane got its second unit first.
    if (leftCount > 1 && (rightCount < 2 || left < right)) stacked = threats[left];
    else if (rightCount > 1) stacked = threats[right];
    if (flankReady && stacked && !(stacked.x < 0 ? rightDanger : leftDanger)) {
      const lane = laneAt(stacked.x);
      const screen = this.covered(lane, -7);
      if(!screen && own>=4 && this.play(threats, this.pick(handTest.screen),lane,-3.1,'screen'))return true;
      if((screen||stacked.z>1) && this.play(threats, this.pick(handTest.raider),-lane,-2,'flank')){
        this.nextFlank=this.elapsed+(pincer && !this.rapid ? 7 : 9);
        return true;
      }
    }
    const heavy=threats.find(heavyThreat);
    if(heavy){
      const slot=this.pick(heavy.isFlying ? handTest.antiAirMagic : handTest.magic);
      if(slot>=0 && this.play(threats, slot,heavy.x-1.25*Math.sign(heavy.x),heavy.z-UNITS[q[slot]].attackRange+.35,'breaker'))return true;
    }
    // With Echo available, cycle a low-cost screen and protect the siege line.
    if(siege && echo){
      const danger=before(threats, -3.2);
      const lane=danger?laneAt(danger.x):this.towers[0].hp>this.towers[1].hp?BRIDGE_X:-BRIDGE_X;
      const choice = this.supportSlot(lane, danger);
      if (choice < 0) return true;
      const u = UNITS[q[choice]];
      const ranged = u.attackRange > 3 && !u.artillery;
      const z=danger?danger.z-(ranged?3:1):ranged?-4.25:-2.05;
      if(this.play(threats, choice,lane+(ranged?.45:0),z,'rush'))return true;
    }
    const punish=duel? fastRivals.includes(rival.id):this.stage>=13;
    // The siege column reacts only to a visible, one-sided push and its own budget.
    // The empty lane tracks player units, so a successful probe must close
    // the lane for our own follow-ups, including the forward siege branch.
    const canRush=pincer
      ? flankReady && own >= (this.rapid ? 5 : 3.5)
      : punish && own>=4 && this.elixir[0]<1.5;
    if(canRush && front && !before(threats, -3.2)){
      const lane=-laneAt(front.x);
      if(!(lane < 0 ? leftFront : rightFront) && this.play(threats, this.pick(handTest.rush),lane,-2.15,'rush')){
        if(pincer) this.nextFlank=this.elapsed+(this.rapid ? 12 : 9);
        return true;
      }
    }
    return false;
  }
  // Teach the formation in the first paid wave. Never inspect the player's
  // bench, spend on credit or reorder either hand. After this, defend normally.
  private lessonWave(threats: Actor[]) {
    if (this.mode !== 'campaign' || this.stage < 5 || this.stage > 8) return false;
    const order=this.lessonStep;
    if(order>=(this.stage===7?3:2))return false;
    const slot=order===2 ? 3 : order, id=this.queues[1][slot];
    if(this.elixir[1]<UNITS[id].elixirCost)return true;
    const lane=this.stage===7 && order===1 ? -this.pushLane : this.pushLane;
    const depth=this.stage===5 ? (order ? 4.3 : 3.5)
      : this.stage===6 ? (order ? 3 : 10.5) : this.stage===7 ? 2.2 : order ? 3.45 : 3.5;
    if(!this.deployAI(threats, slot,lane,-depth))return false;
    this.lessonStep++;
    this.nextAI=this.elapsed+1.6;
    return true;
  }
  private lessonStep=0;
  private bestEscortOrTank(escort: boolean) {
    let slot = -1, best = -Infinity;
    for (let i = 0; i < 4; i++) {
      const u = UNITS[this.queues[1][i]];
      if (u.elixirCost > this.elixir[1] || (escort ? !u.canTargetAir || u.attackRange < 3 : !handTest.heavy(u))) continue;
      const score = escort ? u.elixirCost : u.baseHp;
      if (score > best) { best = score; slot = i; }
    }
    return slot;
  }
  private tacticalPlay(threats: Actor[]) {
    if (this.lessonWave(threats))return true;
    if (this.mode==='campaign' && this.stage===6 && !before(threats, -4)) {
      // Keep the second tank between the artillery and the advancing heroes.
      const crew = this.units.find(artilleryCrew);
      const guard = this.units.find(guardingTank);
      const slot = crew && !guard ? this.pick(handTest.tank, Infinity)
        : guard ? this.pick(handTest.artillery, Infinity) : -1;
      if(slot>=0 && this.deployAI(threats, slot,laneAt((crew ?? guard)!.x),crew?-1.95:-3.2)){
        this.nextAI=this.elapsed+1.6;
        return true;
      }
    }
    if (this.mode==='campaign' && this.stage===7) {
      const raider = this.pick(handTest.squad, Infinity);
      const cover = this.pick(handTest.air, Infinity);
      const left = this.units.find(leadingEnemy);
      if(left && cover>=0 && this.deployAI(threats, cover,laneAt(left.x),-3.85)) {
        this.nextAI=this.elapsed+1.5;
        return true;
      }
      if(raider>=0 && !before(threats, -6)) {
        const lane=threats.length ? -laneAt(threats[0].x) : this.pushLane;
        if(this.deployAI(threats, raider,lane,-2.1)){
          this.pushLane=-lane;
          this.nextAI=this.elapsed+1.7;
        }
        return true;
      }
    }
    if (!this.advanced) return false;
    const own = this.elixir[1];
    const charge = threats.find(chargingThreat);
    if (charge) {
      const bait = this.pick(handTest.bait);
      if (bait >= 0 && !this.hasProtector(charge, false)) {
        const x = Math.sign(charge.x) * 1.85;
        if (this.deployAI(threats, bait,x,clamp(charge.z - 2.6,-6.7,-2.15))) {
          this.nextAI = this.elapsed + 1.25;
          return true;
        }
      }
    }
    if(this.counterPlay(threats))return true;
    // Demonstrate the first tank / escort combination before falling back to reactive play.
    if(this.mode==='campaign' && this.stage<=4 && !this.spent[1] && !before(threats, 0)) {
      const heavy = this.pick(handTest.heavy, Infinity);
      if (heavy >= 0) {
        if (own < UNITS[this.queues[1][heavy]].elixirCost) return true;
        const lane=this.pushLane, first=this.units.length;
        if(this.deployAI(threats, heavy,lane,-9.8)) {
          this.committed={lead:this.units[first],lane,until:this.elapsed+13};
          this.nextAI=this.elapsed+.85;
          return true;
        }
      }
    }
    // The introductory column teaches combined arms before counter-deck play.
    if(this.mode==='campaign' && this.stage<=4 && this.spent[1] && !this.committed) {
      const danger=before(threats, -3);
      const [left,right]=this.towers;
      const focus=left.hp>right.hp ? BRIDGE_X : -BRIDGE_X;
      const lane=danger?laneAt(danger.x):focus;
      const pick = this.supportSlot(lane, danger);
      if (pick < 0) return true;
      const ranged = UNITS[this.queues[1][pick]].attackRange > 3;
      if(this.deployAI(threats, pick,lane+(ranged?.45:0),danger?Math.max(-11,danger.z-(ranged?3:1)):ranged?-4.25:-2.05))
        this.nextAI=this.elapsed+1.1;
      return true;
    }
    if (!(this.mode==='campaign' && this.stage<=4 && this.committed && !before(threats, -5)) && threats.some(advancedThreat)) return false;
    const plan=this.committed;
    if(plan){
      if(plan.lead.hp<=0 || plan.until<this.elapsed || plan.lead.z>1.4) this.committed=undefined;
      else{
        if(plan.lead.z < -4.5 && own<9.95)return true;
        const support = this.bestEscortOrTank(true);
        if (support < 0) return own < 6;
        const z=clamp(plan.lead.z-2.8,-8,-2.15);
        if(this.deployAI(threats, support,plan.lane+Math.sign(plan.lane)*0.72,z)){
          this.tactics.escort++;
          this.committed=undefined; this.follow=false; this.pushLane=-plan.lane;this.nextAI=this.elapsed+1.85;
          return true;
        }
      }
    }
    const tank = this.bestEscortOrTank(false);
    if (tank < 0 || before(threats, 2.3))return false;
    if(own<8 || (own-this.elixir[0]<1.5 && own<9.95))return true;
    const [left,right]=this.towers;
    const lane=left.hp===right.hp?this.pushLane:(left.hp<right.hp?-BRIDGE_X:BRIDGE_X);
    const first=this.units.length;
    if(!this.deployAI(threats, tank,lane,-10.65))return false;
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
    const hand=this.queues[1], slot=hand.indexOf(this.bossId);
    if (slot < 0 || slot >= 4) return false;
    const own=this.elixir[1], boss=UNITS[this.bossId];
    if(own >= boss.elixirCost){
      const target=threats.find(bossTarget);
      const lane=target?laneAt(target.x):this.pushLane, back=boss.attackRange>=3;
      const z=target?clamp(target.z-(back?3:1),-10,-2.3):back?-6.4:-7.5;
      if(this.deployAI(threats, slot,lane,z)){
        this.follow=boss.roleClass==='tank'||boss.buildingOnly;
        this.nextAI=this.elapsed+(this.follow?1.1:2.1);
      }
    } else if(!this.bossRescueUsed && own>=2){
      const overrun = threats.length >= 3 && threats[2].z < -.8;
      const danger = overrun ? threats[0] : threats.find(a => this.towers.some(t =>
        t.side && t.hp > 0 && t.hp < t.maxHp * .68 && distance(a, t) < a.range + 1.5));
      if (danger) {
        let help = -1;
        for (let i = 0; i < 4; i++) {
          const u = UNITS[hand[i]];
          if (!u.buildingOnly && (!danger.isFlying || u.canTargetAir) && u.elixirCost <= Math.min(3, own) &&
              this.elapsed + Math.max(0, boss.elixirCost - own + u.elixirCost) / this.incomeRate(1, false) <= 33) {
            help = i;
            break;
          }
        }
        if(help>=0 && this.deployAI(threats, help,clamp(danger.x,-7,7),clamp(danger.z-1,-10,-2.3))){
          this.bossRescueUsed=true;
          this.nextAI=this.elapsed+1.1;
        }
      }
    }
    return true;
  }
  // Both sides have one flare. The first boss reserves it for the counterpush.
  protected bossFlareReady() {
    if (this.elapsed < this.enemyFlareLockUntil) return false;
    if (this.mode !== 'campaign') return true;
    const keep = this.keeps[1];
    if (this.stage >= 20) {
      return this.bossSpawnAt !== undefined && this.elapsed >= this.bossSpawnAt + 12 &&
        (keep.hp <= keep.maxHp * .55 || this.enemyTowerLow(.55, 5) ||
          this.elapsed >= (lit(this.enemy.mask, 11) ? 48 : 64));
    }
    if (this.stage <= 8) {
      return this.bossSpawnAt !== undefined && this.elapsed >= this.bossSpawnAt + 14 &&
        (keep.hp <= keep.maxHp * .6 || this.enemyTowerLow(.55, 5) ||
          this.elapsed >= 52);
    }
    // A paid boss always gets a separate response window in the exam.
    if (this.stage <= 12 && this.boss &&
        (this.bossSpawnAt === undefined || this.elapsed < this.bossSpawnAt + 14)) return false;
    if (lit(this.enemy.mask, 11)) {
      if (this.stage >= 13) return this.elapsed >= 18;
      return keep.hp <= keep.maxHp * .55 || this.enemyTowerLow(.5, 5) || this.elapsed >= 68;
    }
    if (keep.hp <= keep.maxHp * (this.stage===10 ? .34 : this.stage===15 ? .45 : .6)) return true;
    return this.stage === 10 && this.elapsed >= 105;
  }
  protected enemyTowerLow(fraction: number, end: number) {
    for (let i = 3; i < end; i++) if (this.towers[i].hp < this.towers[i].maxHp * fraction) return true;
    return false;
  }
  // Observer callbacks may re-enter tick(). Never overwrite a caller's threat order.
  private readonly threatPool: Actor[][] = [[]];
  private think() {
    if (this.elapsed < this.chapterRecovery) return;
    const funded=this.boss && this.bossSpawnAt===undefined && this.elapsed>=this.bossEarliest &&
      this.elixir[1]>=UNITS[this.bossId].elixirCost;
    if (!funded && this.elapsed < this.nextAI) return;
    this.nextAI = this.elapsed + 0.5;
    if (this.hasBanners && this.elapsed >= this.banners[1].ready) {
      let left = 0, right = 0;
      for (const a of this.units) {
        if (a.z < -4.7) continue;
        if (this.rallyable(a, 1, -1)) left++;
        if (this.rallyable(a, 1, 1)) right++;
      }
      if (left || right) this.useBanner(1, left >= right ? -1 : 1);
    }
    const threats = this.threatPool.pop() ?? [];
    try {
      for (const a of this.units) {
        if (a.side || a.hp <= 0 || a.stealth > 0) continue;
        let i = threats.length;
        while (i > 0 && threats[i - 1].z > a.z) {
          threats[i] = threats[i - 1];
          i--;
        }
        threats[i] = a;
      }
      this.respond(threats);
    } finally {
      threats.length = 0;
      this.threatPool.push(threats);
    }
  }
  private responseScore(u: UnitDefinition, threat?: Actor) {
    if (threat?.isFlying) return u.canTargetAir ? (u.archetype === 'ranged' ? 12 : 10) : 0;
    if (threat?.unit?.buildingOnly) return !u.buildingOnly ? getCounterMultiplier(u.attackType, threat.armor) * 6 : 0;
    if (this.follow) return u.archetype === 'ranged' || u.archetype === 'magic' ? 9 : u.isFlying ? 7 : 1;
    return u.roleClass === 'tank' ? 8 : u.buildingOnly || u.chargeTrait ? 6 : 2;
  }
  private get sixGodTrial() {
    return this.mode === 'campaign' && (this.stage === 11 || this.stage === 12);
  }
  private counterFlareReady() {
    if (!(this.sixGodTrial || (this.boss && this.stage >= 10)) ||
        this.elapsed < 24 || !this.usedArrow[0] || this.usedArrow[1]) return false;
    for (const t of this.towers) if (t.side && t.hp > 0 && t.hp < t.maxHp * .55) return true;
    return this.crowns[0] > 0 && this.units.some(a => !a.side && a.hp > 0 && a.stealth <= 0);
  }
  private trialLane = 0;
  // These two trial hands place both core heroes in the first four. Reserve real
  // income for the pair once, then hand control back to the normal counter AI.
  private trialOpening(threats: Actor[]) {
    if (!this.sixGodTrial) return false;
    // One emergency defender may go first. Reserve the commander's real cost
    // after that order, even if attackers keep crossing the river.
    const pressure = before(threats, 1.5);
    if (pressure && (!this.spent[1] || this.trialLane)) return false;
    const lead = this.enemy.rival?.leader;
    if (lead !== 151 && lead !== 251) return false;
    const partner = this.trialLane !== 0 && this.spent[1] === UNITS[lead].elixirCost;
    if (this.trialLane && !partner) return false;
    const id = partner ? lead + 2 : lead;
    const slot = this.queues[1].indexOf(id);
    if (slot < 0 || slot > 3) return false;
    if (this.elixir[1] < UNITS[id].elixirCost) return true;
    const lane = partner ? this.trialLane : threats.length ? laneAt(threats[0].x) : this.pushLane;
    if (!this.play(threats, slot, lane, partner ? -3.3 : -11.4, 'escort')) return false;
    this.pushLane = -lane;
    return true;
  }
  private respond(threats: Actor[]) {
    // Respect the paid boss reserve and its existing no-simultaneous-flare lock.
    if ((!this.boss || this.bossSpawnAt !== undefined) && this.counterFlareReady() && this.fireSkyArrow(1)) return;
    if (this.trialOpening(threats)) return;
    if (
      this.boss &&
      // A pending paid boss must not miss the 18 s reserve window because
      // a flare just won priority. Earlier flares must recover by then.
      (this.bossSpawnAt !== undefined || this.elapsed + Math.max(this.bossGap,4.5) <= 18) &&
      !this.usedArrow[1] && this.bossFlareReady() &&
      (this.crowns[0] > 0 ||
        this.enemyTowerLow(.6, this.towers.length) ||
        (threats.length >= 3 && threats[2].z < 0))
    ) {
      if (this.fireSkyArrow(1)) return;
    }
    if (this.reserveBoss(threats)) return;
    const incursion = this.sixGodTrial && this.spent[1] <= 6 ? before(threats, 1.5) : undefined;
    if (!incursion && this.elapsed < this.nextSupport) return;
    if (!incursion && this.advanced && this.tacticalPlay(threats)) return;
    const threat = incursion ?? threats.find(siegeThreat) ?? threats.find(airThreat) ?? before(threats, 1);
    const q = this.queues[1];
    let slot = 0, best = -Infinity, backup = -1, affordable = 0;
    for (let i = 0; i < 4; i++) {
      // Master defenses must not retry a reserved boss after a tactical
      // order failed. Leave the first twelve scripted openings untouched.
      if (this.boss && this.stage >= 13 && this.elapsed < 18 && q[i] === this.bossId) continue;
      const u = UNITS[q[i]], score = this.responseScore(u, threat);
      if (score > best) { slot = i; best = score; }
      if (u.elixirCost <= this.elixir[1] && score > affordable) { backup = i; affordable = score; }
    }
    if (UNITS[q[slot]].elixirCost > this.elixir[1]) {
      if (!threat || backup < 0) return;
      slot = backup;
    }
    // Do not bypass the flank rules via an unescorted artillery opener.
    if (this.mode==='campaign' && this.stage===9 && this.elapsed<10 && !threat && UNITS[q[slot]].buildingOnly) return;
    const u = UNITS[q[slot]],
      lane = threat ? laneAt(threat.x) : this.pushLane;
    const advance=this.mode==='campaign' && this.stage>=5 && this.stage<=12 &&
      (this.stage>=11 || this.matchVariant%5 < (this.stage === 5 ? 2 : 3)) &&
      (this.stage<9 || this.stage>=11) && !lit(this.enemy.mask,11) && !threat &&
      (u.buildingOnly || u.chargeTrait || u.assassinDash || u.isFlying);
    const x = threat ? clamp(threat.x + (u.attackRange > 3 ? 0.95 : 0.1), -7, 7)
      : advance && this.stage>=9 && threats.length ? -laneAt(threats[0].x) : lane + (this.follow ? 0.65 : 0);
    const z = threat ? clamp(threat.z - (u.attackRange > 3 ? 3 : 1), -10, -2)
      : advance ? -2.05 : this.follow ? -6.4 : -7.5;
    if (this.deployAI(threats, slot, x, z)) {
      if (!threat && this.follow) this.pushLane = -lane;
      this.follow = u.roleClass === 'tank' || u.buildingOnly;
      this.nextAI = this.elapsed + ((this.mode==='arena'||this.mode==='bounty') ?
        DOCTRINES[this.enemy.rival!.id].interval : this.follow ? 1.1 : 2.1);
    }
  }
  eligible(src: Actor, dst: Actor) {
    return (
      dst.hp > 0 &&
      dst.stealth <= 0 &&
      dst.side !== src.side &&
      (!dst.isFlying || !src.unit || src.unit.canTargetAir) &&
      !(dst.unit?.id === 248 && src.unit?.attackType === 'magic')
    );
  }
  // Recompute on membership changes only. Copies of the same hero count once.
  private refreshBond(event: Actor) {
    const bond = event.bond!;
    let first: Actor | undefined, active = false, hadActive = false;
    let pair = 0;
    for (const a of this.units) {
      if (a.side !== event.side || a.bond !== bond || a.hp <= 0) continue;
      first ??= a;
      if (a.unit !== first.unit) active = true;
      if (a.unit!.id === bond.ids[0]) pair |= 1;
      if (a.unit!.id === bond.ids[1]) pair |= 2;
      if (a.bondActive) hadActive = true;
    }
    if (bond === BONDS[8] || bond === BONDS[9]) active = pair === 3;
    const newlyActive = active && !hadActive;
    for (const a of this.units) {
      if (a.side !== event.side || a.bond !== bond || a.hp <= 0) continue;
      if (a.bondActive === active) continue;
      a.bondActive = active;
      a.bondRegen = 0;
      const hpScale = bond === BONDS[4] ? 1.18
        : a.bondFull && bond === BONDS[3] ? 1.14
        : a.bondFull && bond === BONDS[7] ? 1.12 : 1;
      if (hpScale !== 1) {
        // Keep damage proportional. No free heal on repeated activation.
        const ratio = active ? hpScale : 1 / hpScale;
        a.maxHp *= ratio;
        a.hp *= ratio;
      }
      if (a.bondFull && (bond === BONDS[0] || bond === BONDS[6])) a.speed *= active ? 1.12 : 1 / 1.12;
      if (a.bondFull && bond === BONDS[1]) a.range += active ? .45 : -.45;
      if (active && !a.bondWard) {
        if (bond === BONDS[2]) a.shield += a.maxHp * .15;
        if (bond === BONDS[4]) a.shield += a.maxHp * .08;
        if (bond === BONDS[0]) a.shield *= 1.15;
        if (bond === BONDS[6] && a.bondFull) a.shield += a.maxHp * .10;
        a.bondWard = true;
      }
    }
    if (newlyActive) {
      // Only a real on-field pairing earns the one-time first-boss counter.
      if (event.side === 0 && this.mode === 'campaign' && this.stage === 5 && this.countersFirstBoss(bond) &&
          !this.openingBondAnswered && !this.usedArrow[1]) {
        this.openingBondAnswered = true;
        this.enemyFlareLockUntil = Math.max(this.enemyFlareLockUntil, this.elapsed + FIRST_BOND_WINDOW);
      }
      this.ring(event, '#7affe0', 1.55);
      this.onFx?.({kind: 'hit', from: event, color: '#ffe999', text: '✦ 羁绊 · ' + bond.name});
    }
  }
  private interrupt(a: Actor, t: number) {
    if (!a.unit) return;
    a.run = 0;
    a.stun = Math.max(a.stun, t * (a.bonded(4) ? .75 : 1));
    a.swing = a.followThrough = a.windup = 0;
    a.charging = a.casting = false;
  }
  private slow(a: Actor, by: number, time: number) {
    a.slow = Math.max(a.slow, by);
    a.slowTime = Math.max(a.slowTime, time * (a.bonded(4) ? .75 : 1));
  }
  heal(a: Actor, b: Actor, amount: number) {
    if (b.hp <= 0 || a.side !== b.side || b.maxHp <= b.hp || b.fixed) return;
    if (a.bonded(0)) amount *= 1.15;
    if (a.bonded(9)) amount *= 1.16;
    const restored = Math.min(b.maxHp - b.hp, amount * (this.rule?.id==='spring'?1.35:1));
    b.hp += restored;
    if (a.ledger) a.ledger.healingDone += restored;
    this.onFx?.({ kind: 'heal', from: a, to: b, color: '#62ffb8', text: '+' + Math.round(restored) });
  }
  damage(a: Actor, b: Actor, raw: number, label = '', strike?: 'basic' | 'skill' | 'crit') {
    if (this.result || !this.eligible(a, b) || !(raw > 0)) return;
    if (b.invulnerable > 0) return;
    // Veteran lines otherwise stall at the bridge against fully upgraded garrisons.
    // Only paid commanders' troops beyond the far end of a bridge qualify.
    if (this.advanceScale && this.elapsed > 60) {
      const surge = Math.min(1, (this.elapsed - 60) / 16) * this.advanceScale;
      if (a.unit && a.cmd(17) && (a.side ? a.z > 1.8 : a.z < -1.8)) raw *= 1 + surge;
      if (b.unit && b.cmd(17) && (b.side ? b.z > 1.8 : b.z < -1.8)) raw *= 1 - .66 * surge;
    }
    // Legendary relief is for clearing the lane. Player-deployed heroes retain full siege damage.
    if (a.arrowGuard && !b.unit) raw *= 0.25;
    if (this.rule?.id==='breaker' && (a.unit?.attackType==='magic'||a.unit?.attackType==='siege')) raw*=1.25;
    if (a.bonded(0) || a.bonded(1)) raw *= 1.15;
    if (a.bonded(2)) raw *= 1.14;
    if (a.bonded(3)) raw *= 1.16;
    if (a.bonded(5)) {
      if (strike === 'skill') raw *= 1.15;
      if (a.bondFull && (strike === 'crit' || strike === 'skill')) raw *= 1.18;
    }
    // Overlapping conditions (e.g. a ranged spell against a flier) count once.
    if (a.bonded(6) && (b.isFlying || a.unit!.attackRange >= 3)) raw *= 1.16;
    if (a.bonded(7) && (b.isFlying || strike === 'skill' ||
        (a.unit!.attackType === 'magic' && a.unit!.attackRange >= 3))) raw *= 1.16;
    if ((a.bonded(8) && (a.unit!.attackType === 'magic' || a.unit!.attackType === 'pierce')) ||
        (a.bonded(9) && a.unit!.attackType === 'magic')) raw *= 1.16;
    if (a.weaken > 0) raw *= 0.64;
    const peer = b.linked;
    // Split once, before target armor. receive() cannot relay this hit back through the mirror.
    if (peer && peer.linked === b && peer.hp > 0 && b.linkUntil > this.elapsed + 1e-8) {
      this.receive(a, b, raw * .7, label, strike);
      if (!this.result && peer.hp > 0 && peer.invulnerable <= 0) this.receive(a, peer, raw * .3, '镜', strike);
    } else this.receive(a, b, raw, label, strike);
  }
  private wardAt = 0;
  private wardCapacity = 120;
  private receive(a: Actor, b: Actor, raw: number, label: string, strike?: 'basic' | 'skill' | 'crit') {
    if (b.bonded(2) && b.bondFull) raw *= .9;
    if (b.morph > 0) raw *= 1.25;
    if (this.magic.aura(b, 254)) raw *= .84;
    if (b.armorTime > 0) raw *= 0.65;
    const counter = a.unit ? getCounterMultiplier(a.unit.attackType, b.armor) : 1;
    // The introductory keep shares one burst budget across all attackers.
    // Low DPS goes through unchanged. No HP floor or immunity at low health.
    if (b.side && b.type === 'king' && this.mode === 'campaign' && this.stage <= 4 && this.elapsed < 52) {
      const budget = Math.min(120, this.wardCapacity + (this.elapsed - this.wardAt) * 95);
      if (!this.wardAt) this.onFx?.({kind:'hit',from:b,color:'#ffdb86',text:'主堡护甲 · 52 秒消退'});
      this.wardAt = this.elapsed;
      raw = Math.min(raw,budget / counter);
      this.wardCapacity = Math.max(0, budget - raw * counter);
    }
    const pool = b.hp + b.shield;
    if (b.unit?.id === 152 && !b.guardUntil && raw * counter >= pool) {
      b.guardUntil = this.elapsed + 2.5;
      this.onFx?.({ kind: 'hit', from: b, color: '#ff6241', text: '不屈狂暴' });
      this.ring(b, '#ff633d', 1.5);
    }
    const guarded = b.guardUntil > this.elapsed + 1e-8;
    const amount = Math.min(Math.max(0, pool - (guarded ? 1 : 0)), raw * counter);
    if (amount <= 0) return;
    const blocked = Math.min(b.shield, amount);
    b.shield -= blocked;
    b.hp = Math.max(guarded ? 1 : 0, b.hp - (amount - blocked));
    if (a.drainUntil > this.elapsed + 1e-8 && b.unit && amount > blocked)
      this.heal(a, a, (amount - blocked) * a.drainRate);
    if (a.demonTime > 0 && b.unit && amount > blocked) this.heal(a, a, (amount - blocked) * leech);
    if (a.bonded(3) && strike === 'basic' && amount > blocked) this.heal(a, a, (amount - blocked) * .1);
    if (b.type === 'king') b.active = true;
    if (b.type === 'guard' && b.cmd(4) && b.hp < b.maxHp * .65) this.keeps[b.side].active = true;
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
    const tier = label ? undefined : counter >= 1.35 ? 'counter' : b.unit && counter <= .75 ? 'resist' : undefined;
    this.onFx?.({
      kind: 'hit',
      from: b,
      sourceId: strike === 'skill' ? a.unit?.id : undefined,
      text: label + Math.ceil(amount),
      tier,
      playerAttack: !a.side && b.side && !label ? a.unit?.attackType : undefined,
      color: tier === 'counter' ? '#ffd84d' : tier === 'resist' ? '#9db0c8' : label || counter > 1 ? '#ffda65' : '#fff6e4',
    });
    if (b.hp > 0) return;
    if (b.summonName === '烈焰凤凰' && !b.hatchAt) {
      this.magic.incubate(b);
      return;
    }
    if (!b.revived && !b.summonName && (b.unit?.id === 127 || b.unit?.id === 135)) {
      b.revived = true;
      this.onMetric?.('revive', b.unit.id, b.side);
      b.hp = b.unit.id === 127 ? b.maxHp * 0.48 : 1;
      b.invulnerable = b.unit.id === 127 ? 0.65 : 1.8;
      this.ring(b, '#ffcd5b', 2.1);
      this.onFx?.({ kind: 'hit', from: b, color: '#ffce68', text: b.unit.id === 127 ? '先祖复生' : '魔血不灭' });
      return;
    }
    if (b.bond) this.refreshBond(b);
    if (a.ledger) a.ledger.kills++;
    if (b.unit && a.bonded(7) && a.bondFull) this.heal(a, a, .10 * a.maxHp);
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
        for (const offset of SIEGE_OFFSETS) {
          const ally = this.spawn(0, this.openingSiege, b.x + offset, 4.6, true)!;
          ally.ledger = this.record('relief', this.openingSiege, '援军 · ' + UNITS[this.openingSiege].name);
        }
        this.banner('首塔攻破 · 护送攻城援军，直取主堡');
        return;
      }
      this.banner((a.side ? '敌军' : '我方') + '攻破' + (b.x < 0 ? '左' : '右') + '塔 · 跨河部署解锁');
      return;
    }
    if (!b.summonName && !b.post && !b.recalled) {
      if (b.has(11)) this.elixir[b.side] = Math.min(10, this.elixir[b.side] + 1);
      if (!b.revived && !b.reinforcement) this.magic.remember(b);
    }
    if (b.unit.deathBomb) {
      this.onMetric?.('detonate', b.unit.id, b.side);
      const radius = 2.15 + (b.has(9) ? 0.8 : 0) + (b.cmd(15) ? 0.3 : 0);
      this.ring(b, '#ff7935', radius);
      // Death chains may spawn actors. Freeze the extent, as the old snapshot did;
      // only frame() compacts the list, after damage resolution.
      for (let i = 0, end = this.units.length; i < end; i++) {
        const v = this.units[i];
        if (this.eligible(b, v) && distance(b, v) <= radius) this.damage(b, v, b.atk * 1.35);
      }
      for (const v of this.towers)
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
    if (!king && t.cmd(2)) this.slow(target, 0.16, 1.3);
    if (king || t.cmd(3)) {
      const radius = king ? 1.35 + (t.cmd(5) ? 0.6 : 0) : 1.3;
      this.ring(target, tint(this.factions[t.side]), radius);
      for (const v of this.units)
        if (v !== target && this.eligible(t, v) && distance(v, target) < radius)
          this.damage(t, v, t.atk * (king ? 0.5 : 0.22));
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
      probe.post = isPost(u.id);
      probe.hp = probe.maxHp = hp;
      probe.mask = this.store.data[u.faction].cards[u.id].mask;
      probe.command = this.command;
      probe.range = probe.post ? postRadius(probe.mask) :
        u.attackRange + (u.archetype === 'ranged' ? (probe.has(1) ? 0.45 : 0) + (probe.cmd(13) ? 0.25 : 0) : 0);
      if (u.id === 133) probe.stealth = 5;
      return probe;
    });
    const valid = this.canDeploy(0, p.x, p.z) && u.elixirCost <= this.energy;
    const pulled: Actor[] = [], bypass: { actor: Actor; reason: string }[] = [];
    if (valid) {
      const candidates = [...this.units, ...probes];
      for (const a of this.units) {
        if (a.side !== 1 || a.fixed || a.hp <= 0 || a.stealth > 0) continue;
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
    let best = Math.min(distance(a, target), Math.max(5.6, a.range + 0.45));
    if (u.buildingOnly) {
      if (this.magic.posts.length || candidates !== this.units) {
        for (const b of candidates) {
          if (!b.post || !this.eligible(a, b)) continue;
          const d = distance(a, b);
          if (d <= best) { best = d; target = b; }
        }
      }
      return target;
    }
    if (this.towerOrder(a)) return target;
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
    if (!b.unit || b.fixed || b.hp <= 0 || (b.reinforcement && b.haste > 0 && lit(b.side ? this.enemy.command : this.command, 11))) return;
    const scale = (length / Math.max(0.1, distance(a, b))) * (b.unit.archetype === 'siege' && b.has(5) ? 0.5 : 1);
    displace(b, (b.x - a.x) * scale, (b.z - a.z) * scale);
  }
  private applyStrikeEffect(a: Actor, v: Actor, awake: boolean) {
    const u = a.unit!, id = u.id;
    if (!v.hp) return;
    if (id === 149 || id === 122 || (awake && IGNITE.includes(id)))
      v.burn = { source: a, damage: a.atk * (id === 149 ? 0.29 : 0.18), next: 0.5, remaining: 3 };
    if (!v.unit) {
      if (awake && SHRED.includes(id)) v.shred = 2.5;
      return;
    }
    if (awake) {
      if (STUN.includes(id)) this.interrupt(v, id === 244 ? 0.8 : 0.65);
      if (id === 148) {
        this.push(a, v, 1.35);
        this.interrupt(v, 0.5);
      }
      if (id === 136 || id === 116 || id === 222) v.silence = silenceSeconds;
      if (BURN.includes(id))
        v.burn = { source: a, damage: 0.15 * a.atk, next: 0.65, remaining: 3 };
      if (DAZE.includes(id)) this.interrupt(v, 0.62);
      if (SLOW.includes(id)) this.slow(v, 0.32, 2);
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
  }
  private readonly computedStats = {} as ReturnType<typeof combatStats>;
  private strike(a: Actor, b: Actor) {
    const u = a.unit!,
      spec = SKILLS[u.id],
      charge = a.charged;
    const awake = a.canCast();
    const id = u.id;
    if (awake && id === 151) b = this.magic.cluster(a, b);
    const { interval, finalAtk } = combatStats(u, a.level, a.mask, a.command, a.buff, b.shred > 0,
      a.shield / a.maxHp, this.computedStats);
    a.stealth = 0;
    a.windup = 0;
    a.charging = false;
    a.casting = awake;
    a.swing = a.swingTime = awake ? (u.rarity === 5 ? .40 : .30) : a.recoverTime;
    a.tailTime = awake ? (u.rarity === 5 ? .22 : .18) : u.artillery ? .21 : .15;
    a.followThrough = a.swing + a.tailTime;
    const aimDist = Math.max(0.01, distance(a, b));
    a.lungeX = (b.x - a.x) / aimDist;
    a.lungeZ = (b.z - a.z) / aimDist;
    if (Math.abs(b.x - a.x) > 0.08) a.right = b.x > a.x;
    a.cd = interval / (a.bonded(5) ? 1.15 : a.bondFull && (a.bonded(0) || a.bonded(6)) ? 1.12 : 1);
    a.strikes++;
    a.run = 0;
    this.onWeapon?.(u, a.x, awake);
    const color = id === 240 ? '#ffda77' : (awake && spec.color) || tint(u.faction);
    if ((u.projectileKind || id === 147) && !(awake && id === 152))
      this.onFx?.({ kind: 'shot', from: a, to: b, color, size: u.artillery ? 10 : u.attackType === 'pierce' ? 4 : 7 });
    const cleave =
      u.archetype === 'melee' &&
      (a.has(9) ||
        (a.has(1) && !u.assassinDash && !u.chargeTrait) ||
        CLEAVE.includes(u.id));
    let radius = cleave ? 1.55 + (a.has(9) ? 0.55 : 0) : u.splashRadius;
    if (u.archetype === 'magic') radius *= 1 + (a.has(1) ? 0.15 : 0) + (a.cmd(14) ? 0.08 : 0);
    if (u.archetype === 'siege' && a.cmd(15)) radius += 0.3;
    let center = cleave ? a : b,
      secondary = cleave ? 0.55 : 0.62,
      limit = Infinity;
    if (awake) {
      a.skillCD = skillCooldown(spec, u.rarity, a.has(3)) * (a.bondFull ? .85 : 1) * (this.rule?.id==='arcane'?.8:1);
      if (a.ledger?.key !== 'relief') this.onMetric?.('skill', id, a.side);
      if (id === 244) this.storms.push({ source: a, x: b.x, z: b.z, next: this.elapsed + stormDelay, left: 2 });
      if (id === 144) {
        a.tempest = frostDuration;
        a.frostTick = 0.5;
      }
      if (id === 145) a.demonTime = demonDuration;
      if (id === 237) a.invulnerable = 1.25;
      if (ARMOR.includes(id)) a.armorTime = 2.4;
      if (ATTACK_BUFF.includes(id)) {
        a.buffTime = 2.4;
        a.buff = 0.17;
      }
      if (RALLY.includes(id)) this.ring(a, '#ffd569', 2.65);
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
      if (a.bondFull && a.bonded(9)) a.skillCD *= .9;
      if (this.magic.cast(a, b, finalAtk)) return;
      if (spec.action === 'heal_wave') {
        let count = spec.count ?? 3;
        for (const v of this.units)
          if (v.side === a.side && v.hp > 0 && distance(v, a) < (spec.radius ?? 4)) {
            this.heal(a, v, (v.maxHp * (spec.healPct ?? 10)) / 100);
            if ((id === 142 || id === 240) && !v.fixed) {
              // Same small shield budget as the entry ward. Refresh, never stack.
              v.shield = Math.max(v.shield, Math.min(0.03 * v.maxHp * (a.bonded(0) ? 1.15 : 1), Math.max(0, 1.68 * v.unit!.baseHp - v.maxHp)));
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
    const primary = finalAtk * a.summonScale * (charge || crit ? 2 : 1);
    const kind = awake ? 'skill' : crit ? 'crit' : 'basic';
    this.damage(a, b, execute ? b.maxHp * 3 : primary, '', kind);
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
        this.damage(a, v, a.atk * lineScale, '', kind);
        this.applyStrikeEffect(a, v, awake);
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
            this.onFx?.({ kind: 'shot', from: b, to: v, color, size: 5, sourceId: id, chain: true });
          this.damage(a, v, a.atk * secondary, '', kind);
          this.applyStrikeEffect(a, v, awake);
        }
    }
    this.applyStrikeEffect(a, b, awake);
  }
  private companion(a: Actor, target: Actor, range: number) {
    // Stable top four by lowest HP fraction, then distance, then unit order.
    // Copy references to the stack before heal() can call an observer recursively.
    const list = this.healTargets, gaps = this.healGaps;
    if (a.healCD <= 0) {
      const radius = a.has(5) ? 5 : 4;
      let count = 0;
      for (const v of this.units) {
        if (v === a || v.side !== a.side || v.hp <= 0 || v.fixed || v.hp >= v.maxHp || v.unit!.healerFollow) continue;
        const gap = distance(a, v);
        if (gap >= radius) continue;
        const ratio = v.hp / v.maxHp;
        let i = count;
        while (i > 0) {
          const prev = list[i - 1], prior = prev.hp / prev.maxHp;
          if (ratio > prior || (ratio === prior && gap >= gaps[i - 1])) break;
          if (i < 4) { list[i] = prev; gaps[i] = gaps[i - 1]; }
          i--;
        }
        if (i < 4) { list[i] = v; gaps[i] = gap; count = Math.min(4, count + 1); }
      }
      if (count) {
        const first = list[0], second = list[1], third = list[2], fourth = list[3];
        list.length = 0;
        a.healCD = a.has(9) ? 1.6 : 1.9;
        this.heal(a, first, a.atk * 1.1);
        if (a.has(10)) {
          if (second) this.heal(a, second, a.atk * .45);
          if (third) this.heal(a, third, a.atk * .45);
          if (fourth) this.heal(a, fourth, a.atk * .45);
        }
      }
    }
    const d = distance(a, target);
    if (a.crossing || d <= range + 1 || a.z * target.z <= 0 || Math.abs(a.z) <= BANK) return;
    let lead: Actor | undefined, nearest = 8;
    for (const v of this.units) {
      if (v === a || v.side !== a.side || v.hp <= 0 || v.fixed || v.unit!.healerFollow || v.isFlying ||
          v.z * a.z <= 0 || Math.abs(v.z) <= BANK || Math.abs(v.x - a.x) >= 3.5) continue;
      const gap = distance(a, v);
      if (gap > 2.25 && gap < nearest && distance(v, target) < d - 1) {
        nearest = gap;
        lead = v;
      }
    }
    return lead;
  }
  private readonly healTargets: Actor[] = [];
  private readonly healGaps = new Float64Array(4);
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
  private syncKinematics(a: Actor, dt: number, prevX: number, prevZ: number, previousFacing: boolean) {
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
  }
  private readonly fileGoal: Point = { x: 0, z: 0 };
  private readonly bridgeGoal: Point = { x: 0, z: 0 };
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
    if (a.age < 0.14 && a.age + dt >= 0.14) {
      this.onSound?.('land', a.x);
      if (a.arrowGuard && !a.summonName) this.onRiverImpact?.('arrow', a);
    }
    const wing = this.onSound && hasWingBeat(u.id);
    const beat = wing ? Math.floor(wingPhase(a) / (Math.PI * 2)) : 0;
    a.age += dt;
    if (wing && a.age > 0.26 && a.stun <= 0 && beat !== Math.floor(wingPhase(a) / (Math.PI * 2)))
      this.onSound?.('wing', a.x);
    a.stealth -= dt;
    a.invulnerable -= dt;
    const controlDt = a.bonded(4) ? dt / .75 : dt;
    a.root -= controlDt;
    a.silence -= controlDt;
    if ((a.bonded(1) || (a.bonded(4) && a.bondFull)) && (a.bondRegen += dt) >= 1 - 1e-8) {
      a.bondRegen -= 1;
      this.heal(a, a, a.maxHp * .018);
    }
    a.weaken -= dt;
    a.armorTime -= dt;
    if (a.linked && (!a.linked.hp || a.linkUntil <= this.elapsed + 1e-8)) {
      a.linked = undefined;
      a.linkUntil = 0;
    }
    this.tickBurn(a, dt);
    if (a.hp <= 0 || this.result) return;
    const pace = this.magic.aura(a, 154) ? 1.22 : 1;
    const fury = u.id === 152 ? 1 + .6 * (1 - a.hp / a.maxHp) : 1;
    a.cd -= dt * pace * fury;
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
    a.charging = false;
    a.facingHold = Math.max(0, a.facingHold - dt);
    const previousFacing = a.right;
    if ((a.stun -= dt) > 0 || a.fixed) {
      a.run = 0;
      this.syncKinematics(a, dt, prevX, prevZ, previousFacing);
      return;
    }
    const b = this.target(a),
      d = distance(a, b);
    if (a.morph > 0) {
      // Stay on the original navigation layer. A transformed flier can be over open water.
      if (a.root <= 0 && d > .75) {
        const next = waypoint(a, b, 0, this.bridgeGoal), gap = distance(a, next);
        if (gap > .001) {
          const scale = Math.min(1, a.speed * (1 - a.slow) * pace * .5 * dt / gap);
          displace(a, (next.x - a.x) * scale, (next.z - a.z) * scale);
          a.moving = true;
        }
      }
      this.syncKinematics(a, dt, prevX, prevZ, previousFacing);
      return;
    }
    const rushing = a.rushUntil > this.elapsed;
    const companion = !rushing && u.healerFollow && !a.summonName ? this.companion(a, b, a.range) : undefined;
    if (!rushing && a.root <= 0 && u.archetype === 'ranged' && a.stepCD <= 0) {
      for (const threat of this.units) {
        if (!this.eligible(a, threat) || threat.unit!.archetype !== 'melee' || distance(a, threat) >= 1.9) continue;
        this.push(threat, a, 1.2 + (a.has(9) ? 0.6 : 0));
        a.stepCD = a.has(5) ? 4 : 6;
        this.ring(a, '#a9e4ff');
        this.syncKinematics(a, dt, prevX, prevZ, previousFacing);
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
      this.syncKinematics(a, dt, prevX, prevZ, previousFacing);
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
    const speed = a.speed * (1 - a.slow) * (a.charged ? 1.55 : 1) * (rushing ? 1.48 : a.haste > 0 ? 1.2 : 1) * pace;
    const eta = Math.max(0, a.cd / (pace * fury), (d - range) / Math.max(0.1, speed + approach));
    const primed = a.canCast(eta);
    const lead = primed ? (u.rarity === 5 ? .30 : .24) : u.artillery
      ? 0.245
      : u.archetype === 'magic'
        ? 0.21
        : u.assassinDash
          ? 0.112
          : u.roleClass === 'tank'
            ? 0.195
            : 0.16;
    if ((a.root <= 0 || d <= range) && eta < lead && a.swing <= 0) {
      a.followThrough = 0; // hand the pose to the next anticipation, even under haste
      a.charging = primed;
      a.windup = clamp(1 - eta / lead, 0, 1);
    }
    if (a.windup > 0) {
      a.lungeX = (b.x - a.x) / Math.max(0.01, d);
      a.lungeZ = (b.z - a.z) / Math.max(0.01, d);
    }
    if (d <= range) {
      if (Math.abs(b.x - a.x) > 0.1) a.right = b.x > a.x;
      if (a.cd <= 0) this.strike(a, b);
      this.syncKinematics(a, dt, prevX, prevZ, previousFacing);
      return;
    }
    if (a.root > 0) {
      this.syncKinematics(a, dt, prevX, prevZ, previousFacing);
      return;
    }
    let goal: Point = b;
    const mate = u.spawnCount === 2 ? this.partners.get(a) :
      u.healerFollow && !a.summonName ? this.supportNeighbor(a) : undefined;
    const together = mate && mate.hp > 0 && Math.abs(mate.z - a.z) < 2.5 &&
      Math.abs(mate.x - a.x) < 3.1 && a.lane === mate.lane;
    const file = together ? (a.x < mate.x || (a.x === mate.x && a.gaitSeed < mate.gaitSeed) ? -1 : 1) : 0;
    // Aim either side of a shared building. Always check attacks against the actual target.
    if (file && !b.unit && a.z * b.z > 0 && Math.abs(a.z) > BANK) {
      goal = this.fileGoal;
      goal.x = b.x + file * 0.91;
      goal.z = b.z;
    }
    const next = waypoint(a, goal, file, this.bridgeGoal);
    const length = distance(a, next);
    if (length < 0.001) {
      this.syncKinematics(a, dt, prevX, prevZ, previousFacing);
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
      a.speed * (a.charged ? 1.55 : 1) * (1 - a.slow) * (rushing ? 1.48 : a.haste > 0 ? 1.2 : 1) * pace * dt,
    );
    a.moving = true;
    displace(a, dx * step, dz * step);
    const moved = Math.hypot(a.x - prevX, a.z - prevZ);
    // Separation can move a soldier across the threshold between ticks.
    // Latch until the soldier clears the bridge lip to avoid chattering.
    if (this.onRiverImpact && !airbornePose(a) && (u.armorType === 'heavy' || u.elixirCost >= 5 || u.rarity >= 4)) {
      if (Math.abs(a.z) > BANK+.12) a.onBridge=false;
      else if (!a.onBridge && Math.abs(a.z)<=BANK && Math.abs(Math.abs(a.x)-BRIDGE_X)<=1.21) {
        a.onBridge=true;
        this.onRiverImpact('heavy',a);
      }
    }
    const lastFoot = Math.floor(a.stride / 2);
    a.stride += moved * a.footRate;
    if (!airbornePose(a) && Math.floor(a.stride / 2) !== lastFoot) {
      this.onFoot?.(u, a.x, Math.abs(a.z) <= BANK);
      if (Math.abs(a.z) <= BANK) this.onSound?.('bridge', a.x);
    }
    this.syncKinematics(a, dt, prevX, prevZ, previousFacing);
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
        if (!a.fixed) displace(a, dx, dz);
        if (!b.fixed) displace(b, -dx, -dz);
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
    const double = this.elapsed >= this.doubleAt;
    for (const side of SIDES) {
      const rate = this.incomeRate(side, double);
      const opening = this.openingDrill && !side && this.elapsed < 45 ? Math.min(dt,45-this.elapsed) : 0;
      const income = opening ? opening * this.drillRate(rate) + (dt - opening) * rate : dt * rate;
      this.elixir[side] = Math.min(10, this.elixir[side] + income);
    }
    this.elapsed += dt;
    this.magic.tick(dt);
    if (this.result) return;
    if (!double && this.elapsed >= this.doubleAt) this.banner('⚡ 双倍圣水 2×', '#f69bff');
    // Blizzards persist at the original impact position, including after a kill.
    for (let i = this.storms.length - 1; i >= 0; i--) {
      const storm = this.storms[i];
      if (this.elapsed + 1e-8 < storm.next) continue;
      this.frostField(storm.source, storm, 3, stormPower);
      this.ring(storm, '#8adfff', 3);
      storm.next += stormDelay;
      if (!--storm.left) {
        for (let j = i + 1; j < this.storms.length; j++) this.storms[j - 1] = this.storms[j];
        this.storms.pop();
      }
    }
    if (!this.opts.pvp && this.opts.ai !== false) this.think();
    for (const t of this.towers) if (!this.result) this.towerFire(t, dt);
    for (const a of this.units) if (a.hp > 0 && !this.result) this.advance(a, dt);
    let live = 0;
    for (let i = 0; i < this.units.length; i++) {
      if (this.units[i].hp <= 0) continue;
      if (live !== i) this.units[live] = this.units[i];
      live++;
    }
    if (live !== this.units.length) this.units.length = live;
    this.separate();
    // A wave retreating or dying after crossing must not close the rescue window.
    if (!this.emergencyUnlocked && this.elapsed < this.arrowReadyAt) this.emergencyUnlocked = this.skyArrowEmergency;
    if (this.opts.pvp && !this.opposingEmergency && this.elapsed < this.arrowReadyAt) this.opposingEmergency = this.emergencyFor(1);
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
      for (const side of SIDES){
        const command=side?this.enemy.command:this.command;
        if(lit(command,8))this.elixir[side]=Math.min(10,this.elixir[side]+1);
        if(lit(command,10))for(const t of this.towers)if(t.side===side && t.hp>0)t.shield=t.maxHp*.05;
      }
      return;
    }
    this.settleOvertimeTie();
  }
  protected settleOvertimeTie() {
    let difference = 0;
    for (const t of this.towers) difference += t.side ? -t.hp : t.hp;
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
      matchId: this.opts.pvp ? 'pvp-' + this.opts.pvp.seed.toString(36) : this.matchId,
      rival: this.enemy.rival,
      bounty: this.bounty,
      stageNumber: this.stage,
      usedSkyArrow: this.usedArrow[0],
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
      rewards: this.opts.pvp ? {
        arenaPoints:0, talentPoints:0, heroShards:0, drops:{}, trophyDelta:0, doubled:false, welcomeBonus:0
      } : matchRewards(
        this.factions[0],
        this.deck,
        victory,
        this.crowns[0],
        this.mode === 'arena' && !draw ? (victory ? 25 : -12) : 0,
        this.mode === 'campaign' && this.stage <= 4,
      ),
    };
    if (!this.opts.pvp) this.store.credit(this.result);
    return this.result;
  }
}

// Single-player initialization stays out of the shared lockstep bundle.
export class SoloCombatSim extends CombatSim {
  readonly dutyLoan: boolean;
  private readonly firstAllianceBoss: boolean;

  constructor(store: PlayerStore, opts: BattleOptions = {}) {
    const loan = opts.mode === 'bounty' && opts.dutyId ? dutyLoanStore(store, opts.dutyId) : undefined;
    super(loan ?? store, opts);
    this.dutyLoan = !!loan;
    this.firstAllianceBoss = this.mode === 'campaign' && this.stage === 5 &&
      store.faction === 'alliance' && this.average < 4.5;
    if (this.firstAllianceBoss) {
      this.elixir[1] = 3;
      this.nextAI = 3.2;
    }
    if (this.mode !== 'campaign' || this.stage !== 1) return;
    const hp = this.rapid ? 525 : store.faction === 'horde' ? 900 : 600;
    for (const tower of this.towers) {
      if (tower.side === 1 && tower.type === 'guard') tower.maxHp = tower.hp = hp;
    }
  }

  protected override settleOvertimeTie() {
    const weakest = [1, 1], overall = [1, 1];
    for (const side of SIDES) {
      let hp = 0, max = 0;
      for (const t of this.towers) {
        if (t.side !== side || t.hp <= 0 || t.maxHp <= 0) continue;
        weakest[side] = Math.min(weakest[side], t.hp / t.maxHp);
        hp += t.hp;
        max += t.maxHp;
      }
      if (max) overall[side] = hp / max;
    }
    // First compare progress toward the next crown, then the whole surviving line.
    let diff = weakest[0] - weakest[1];
    if (Math.abs(diff) <= 1e-6) diff = overall[0] - overall[1];
    if (Math.abs(diff) <= 1e-6) this.settle(false, '平局');
    else this.settle(diff > 0, '加时结束 · 塔防完好率判定');
  }

  protected override countersFirstBoss() { return true; }

  // Keep reserving elixir from 18s. Only the actual deployment waits until 26s.
  protected override get bossEarliest() { return this.firstAllianceBoss ? 26 : super.bossEarliest; }
  protected override waveRecovery(first: boolean) {
    return this.firstAllianceBoss ? (first ? 8.5 : 4.6) : super.waveRecovery(first);
  }
  protected override bossFlareReady() {
    if (!this.firstAllianceBoss) return super.bossFlareReady();
    return this.bossSpawnAt !== undefined && this.elapsed >= this.enemyFlareLockUntil &&
      this.elapsed >= Math.max(44, this.bossSpawnAt + 14) &&
      (this.elapsed >= 84 || this.enemyTowerLow(.55, 6));
  }
}

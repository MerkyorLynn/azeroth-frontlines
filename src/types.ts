export type FactionId = 'horde' | 'alliance';
export type RarityTier = 1 | 2 | 3 | 4 | 5;
export type Archetype = 'melee' | 'ranged' | 'magic' | 'siege' | 'flying';
export type WarcraftAttackType = 'normal' | 'pierce' | 'magic' | 'siege';
export type WarcraftArmorType = 'light' | 'medium' | 'heavy' | 'fort';
export type BattleMode = 'campaign' | 'arena' | 'practice' | 'boss_raid' | 'bounty';

export interface Signature {
  name: string;
  action: 'cleave_wave' | 'stomp' | 'whirlwind' | 'chain' | 'bombard' | 'heal_wave';
  cd: number;
  mult?: number;
  radius?: number;
  count?: number;
  healPct?: number;
  selfHealPct?: number;
  buffSpd?: number;
  color?: string;
}

export interface UnitDefinition {
  id: number;
  faction: FactionId;
  kit: string;
  name: string;
  race: string;
  rarity: RarityTier;
  elixirCost: number;
  roleClass: 'tank' | 'support' | 'dps';
  archetype: Archetype;
  attackType: WarcraftAttackType;
  armorType: Exclude<WarcraftArmorType, 'fort'>;
  baseHp: number;
  baseAtk: number;
  atkInterval: number;
  attackRange: number;
  moveSpeed: number;
  projectileKind?: 'shadow' | 'arrow' | 'siege' | 'magic';
  isNeutral?: boolean;
  isApex: boolean;
  spawnCount: 1 | 2;
  isFlying: boolean;
  canTargetAir: boolean;
  splashRadius: number;
  buildingOnly: boolean;
  deathBomb: boolean;
  artillery: boolean;
  chargeTrait: boolean;
  assassinDash: boolean;
  tankTaunt: boolean;
  healerFollow: boolean;
  frost: boolean;
  zap: boolean;
}

export interface BattleDamageEntry {
  key: string;
  unitId: number;
  name: string;
  damageDealt: number;
  siegeDamage: number;
  damageTaken: number;
  healingDone: number;
  kills: number;
}

export interface BattleSettlementReport {
  usedSkyArrow?: boolean;
  rival?: import('./data/rivals').Rival;
  bounty?: import('./data/rivals').BountyResult;
  milestone?: { stage: number; redId: number; red: number; talents: number; arena: number; grand: boolean };
  rapid?: boolean;
  bountyInvite?: boolean;
  victory: boolean;
  mode: BattleMode;
  playerFaction: FactionId;
  stageTitle: string;
  durationSec: number;
  reason: string;
  crowns: [number, number];
  rallies?: [number, number];
  sigils?: [number, number];
  matchId: string;
  stageNumber: number;
  deck: number[];
  rewards: MatchRewards;
  damageStats: BattleDamageEntry[];
  mvpKey: string | null;
  topTankKey: string | null;
}

export interface MatchRewards {
  arenaPoints: number;
  talentPoints: number;
  heroShards: number;
  drops: Record<number, number>;
  trophyDelta: number;
  doubled: boolean;
  welcomeBonus: number;
  skyArrow?: number;
}

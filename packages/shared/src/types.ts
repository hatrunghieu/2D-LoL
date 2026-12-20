import type { HeroId, SlotId, Team, Vec2 } from './constants.js';

export type TideStrip = 'north' | 'south';
export type MatchResult = 'ongoing' | 'west_win' | 'east_win' | 'draw';
export type StructureKind = 'tower' | 'engine';
export type MinionKind = 'melee' | 'ranged';

export type CommandIntent = 'move' | 'attack' | 'attack_move' | 'stop' | 'cast_q' | 'cast_w';

export interface PlayerCommand {
  slot: SlotId;
  seq: number;
  intent: CommandIntent;
  x?: number;
  y?: number;
  targetId?: number;
}

export interface ScheduledCommand extends PlayerCommand {
  tick: number;
}

export interface SlotConfig {
  team: Team;
  hero: HeroId;
  isBot: boolean;
}

export interface PendingAttack {
  targetId: number;
  startTick: number;
  releaseTick: number;
}

export interface PendingCast {
  ability: 'q' | 'w';
  startTick: number;
  releaseTick: number;
  dirX: number;
  dirY: number;
  targetX: number;
  targetY: number;
}

export interface ActiveSlide {
  startX: number;
  startY: number;
  dirX: number;
  dirY: number;
  stepDist: number;
  ticksLeft: number;
  crossedActiveTide: boolean;
  hitWall: boolean;
}

export interface HeroEntity {
  id: number;
  kind: 'hero';
  slot: SlotId;
  team: Team;
  hero: HeroId;
  isBot: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingX: number;
  facingY: number;
  radius: number;
  hp: number;
  maxHp: number;
  armor: number;
  shield: number;
  alive: boolean;
  respawnTick: number;
  kills: number;
  deaths: number;
  lastHits: number;
  scrap: number;
  upgrades: number;
  damageDealt: number;
  qCooldown: number;
  wCooldown: number;
  nextAttackReadyTick: number;
  slowPct: number;
  slowTicksLeft: number;
  healAccum: number;
  revealTicksLeft: number;
  // Orders (internal simulation state)
  order: 'idle' | 'move' | 'attack' | 'attack_move';
  waypoints: Vec2[];
  targetId: number | null;
  moveGoalX: number;
  moveGoalY: number;
  queuedMove: { x: number; y: number } | null;
  pendingAttack: PendingAttack | null;
  pendingCast: PendingCast | null;
  activeSlide: ActiveSlide | null;
  dryDockZoneId: number | null;
  inActiveTide: boolean;
}

export interface MinionEntity {
  id: number;
  kind: 'minion';
  minionKind: MinionKind;
  team: Team;
  x: number;
  y: number;
  facingX: number;
  facingY: number;
  radius: number;
  hp: number;
  maxHp: number;
  damage: number;
  reach: number;
  alive: boolean;
  targetId: number | null;
  nextAttackReadyTick: number;
  pendingAttack: PendingAttack | null;
  slowPct: number;
  slowTicksLeft: number;
  revealTicksLeft: number;
}

export interface StructureEntity {
  id: number;
  kind: 'structure';
  structureKind: StructureKind;
  team: Team;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  locked: boolean;
  range: number;
  nextShotTick: number;
  targetId: number | null;
  aggroHeroId: number | null;
  aggroExpiresTick: number;
  backdoorProtected: boolean;
}

export interface ProjectileEntity {
  id: number;
  kind: 'homing' | 'probe';
  team: Team;
  sourceId: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  speedPerTick: number;
  radius: number;
  damage: number;
  targetId: number | null;
  distanceTraveled: number;
  maxRange: number;
  isHeroBasic: boolean;
  isTowerShot: boolean;
  isAbility: boolean;
  alive: boolean;
}

export interface ZoneEntity {
  id: number;
  kind: 'dry_dock';
  team: Team;
  ownerId: number;
  x: number;
  y: number;
  radius: number;
  shieldAmount: number;
  expiresTick: number;
}

export type SimEvent =
  | {
      type: 'damage';
      tick: number;
      sourceId: number;
      sourceTeam: Team;
      targetId: number;
      targetTeam: Team;
      amount: number;
      absorbed: number;
      x: number;
      y: number;
      isAbility: boolean;
      isTower: boolean;
    }
  | {
      type: 'kill';
      tick: number;
      killerId: number;
      killerTeam: Team;
      victimId: number;
      victimKind: 'hero' | 'minion' | 'structure';
      victimTeam: Team;
      scrapAwarded: number;
      x: number;
      y: number;
    }
  | {
      type: 'scrap_upgrade';
      tick: number;
      heroId: number;
      team: Team;
      upgrades: number;
      bonusDamage: number;
    }
  | {
      type: 'tower_aggro';
      tick: number;
      towerId: number;
      towerTeam: Team;
      targetHeroId: number;
    }
  | {
      type: 'tower_destroyed';
      tick: number;
      team: Team;
      x: number;
      y: number;
    }
  | {
      type: 'ability_cast';
      tick: number;
      heroId: number;
      team: Team;
      ability: 'q' | 'w';
      x: number;
      y: number;
      dirX: number;
      dirY: number;
    }
  | {
      type: 'reef_refund';
      tick: number;
      heroId: number;
      team: Team;
      x: number;
      y: number;
      refundTicks: number;
    }
  | {
      type: 'tide_refund';
      tick: number;
      heroId: number;
      team: Team;
      x: number;
      y: number;
      refundTicks: number;
    }
  | {
      type: 'respawn';
      tick: number;
      heroId: number;
      team: Team;
      x: number;
      y: number;
    }
  | {
      type: 'basic_hit';
      tick: number;
      sourceId: number;
      team: Team;
      targetId: number;
      x: number;
      y: number;
      ranged: boolean;
    }
  | {
      type: 'match_end';
      tick: number;
      result: MatchResult;
    };

/** Wire-safe hero view exposed in TeamSnapshot (never includes concealed enemy data). */
export interface HeroView {
  id: number;
  slot: SlotId;
  team: Team;
  hero: HeroId;
  isBot: boolean;
  x: number;
  y: number;
  facingX: number;
  facingY: number;
  radius: number;
  hp: number;
  maxHp: number;
  armor: number;
  shield: number;
  alive: boolean;
  respawnTick: number;
  kills: number;
  deaths: number;
  lastHits: number;
  scrap: number;
  upgrades: number;
  qCooldown: number;
  wCooldown: number;
  slowTicksLeft: number;
  inActiveTide: boolean;
  concealed: boolean;
  pendingCast: PendingCast | null;
  pendingAttack: PendingAttack | null;
  sliding: boolean;
  targetId: number | null;
}

export interface MinionView {
  id: number;
  minionKind: MinionKind;
  team: Team;
  x: number;
  y: number;
  facingX: number;
  facingY: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  slowTicksLeft: number;
  pendingAttackReleaseTick: number | null;
}

export interface StructureView {
  id: number;
  structureKind: StructureKind;
  team: Team;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  locked: boolean;
  range: number;
  targetId: number | null;
  aggroHeroId: number | null;
  backdoorProtected: boolean;
}

export interface ProjectileView {
  id: number;
  kind: 'homing' | 'probe';
  team: Team;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  isTowerShot: boolean;
}

export interface ZoneView {
  id: number;
  kind: 'dry_dock';
  team: Team;
  ownerId: number;
  x: number;
  y: number;
  radius: number;
  expiresTick: number;
}

export interface TeamSnapshot {
  tick: number;
  lastSeq: Record<SlotId, number>;
  activeTide: TideStrip;
  nextTide: TideStrip;
  tideTelegraph: boolean;
  tideSwitchInTicks: number;
  matchResult: MatchResult;
  heroes: HeroView[];
  minions: MinionView[];
  structures: StructureView[];
  projectiles: ProjectileView[];
  zones: ZoneView[];
  events: SimEvent[];
  resetInterpolation?: boolean;
}

export interface ReplayCheckpoint {
  tick: number;
  hash: string;
}

export interface ReplayData {
  rulesVersion: string;
  seed: number;
  slots: [SlotConfig, SlotConfig];
  commands: ScheduledCommand[];
  checkpoints: ReplayCheckpoint[];
  finalTick: number;
  finalHash: string;
  result: MatchResult;
}

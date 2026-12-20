export const RULES_VERSION = 'glasswake-v1';

export const TICK_RATE = 30;
export const TICK_MS = 1000 / TICK_RATE;
export const WORLD_WIDTH = 6400;
export const WORLD_HEIGHT = 2400;
export const MIRROR_X = 3200;

/** Quantize floating-point values to exact 1/1024 increments for cross-runtime hash parity. */
export function quantize(v: number): number {
  return Math.round(v * 1024) / 1024;
}

export interface Rect {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export type Team = 'west' | 'east';
export type HeroId = 'brin' | 'sela';
export type SlotId = 0 | 1;

export const TEAM_SPAWN: Readonly<Record<Team, Vec2>> = {
  west: { x: 480, y: 1200 },
  east: { x: 5920, y: 1200 }
};

export const SPAWN_HEAL_RADIUS = 220;
/** 10% max HP per second using exact integer accumulator: +maxHp*10 per tick, heal 1 HP per 3000. */
export const SPAWN_HEAL_PER_SEC_PCT = 10;
export const SPAWN_HEAL_ACCUM_THRESHOLD = TICK_RATE * 100;

export const ENGINE_POS: Readonly<Record<Team, Vec2>> = {
  west: { x: 800, y: 1200 },
  east: { x: 5600, y: 1200 }
};
export const ENGINE_MAX_HP = 1800;
export const ENGINE_RADIUS = 64;

export const TOWER_POS: Readonly<Record<Team, Vec2>> = {
  west: { x: 1960, y: 1200 },
  east: { x: 4440, y: 1200 }
};
export const TOWER_MAX_HP = 1400;
export const TOWER_RADIUS = 52;
export const TOWER_RANGE = 600;
export const TOWER_DAMAGE = 150;
export const TOWER_PERIOD_TICKS = 30;
export const TOWER_AGGRO_TICKS = 60;
export const STRUCTURE_BACKDOOR_RANGE = 600;
export const STRUCTURE_BACKDOOR_MULT = 0.2; // 80% reduction when no attacking minion within 600
export const TOWER_BOLT_SPEED_PER_SEC = 1000;

export const WAVE_SPAWN_POS: Readonly<Record<Team, Vec2>> = {
  west: { x: 1000, y: 1200 },
  east: { x: 5400, y: 1200 }
};
export const WAVE_FIRST_TICK = 8 * TICK_RATE; // 240 ticks (8s)
export const WAVE_INTERVAL_TICKS = 24 * TICK_RATE; // 720 ticks (24s)
export const WAVE_SPACING = 55;
export const MINION_MOVE_PER_TICK = 8;
export const MINION_PERIOD_TICKS = 30;
export const MINION_WINDUP_TICKS = 6;
export const MINION_BOLT_SPEED_PER_SEC = 900;

export const MELEE_MINION_SPEC = {
  maxHp: 300,
  damage: 24,
  reach: 144,
  radius: 20,
  ranged: false
} as const;

export const RANGED_MINION_SPEC = {
  maxHp: 180,
  damage: 30,
  reach: 300,
  radius: 18,
  ranged: true
} as const;

export const REEFS: readonly Rect[] = [
  { x1: 2700, y1: 760, x2: 3700, y2: 980 },
  { x1: 2700, y1: 1420, x2: 3700, y2: 1640 }
];

export const TIDE_LANES: Readonly<{ north: Rect; south: Rect }> = {
  north: { x1: 2650, y1: 520, x2: 3750, y2: 720 },
  south: { x1: 2650, y1: 1680, x2: 3750, y2: 1880 }
};

export const TIDE_SPEED_BONUS = 0.35; // +35% MS
export const TIDE_SWITCH_TICKS = 20 * TICK_RATE; // 600 ticks (20s)
export const TIDE_TELEGRAPH_TICKS = 2 * TICK_RATE; // 60 ticks (2s)

/** Symmetrical concealed terrain patch for Step 3 hidden-information verification. */
export const MIST_PATCH: Rect = { x1: 3050, y1: 1920, x2: 3350, y2: 2140 };
export const MIST_REVEAL_DIST = 140;
export const MIST_ATTACK_REVEAL_TICKS = 30;

export const HERO_RADIUS = 32;
export const HERO_RESPAWN_TICKS = 8 * TICK_RATE; // 240 ticks (8s)

export const SCRAP_PER_MINION = 1;
export const SCRAP_PER_HERO = 3;
export const SCRAP_PER_UPGRADE = 5;
export const SCRAP_DAMAGE_PER_UPGRADE = 4;
export const SCRAP_MAX_UPGRADES = 5;

export interface HeroSpec {
  readonly id: HeroId;
  readonly name: string;
  readonly title: string;
  readonly maxHp: number;
  readonly armor: number;
  readonly speedPerSec: number;
  readonly basic: {
    readonly damage: number;
    readonly reach: number;
    readonly windupTicks: number;
    readonly periodTicks: number;
    readonly ranged: boolean;
    readonly boltSpeedPerSec: number;
  };
  readonly qCooldownTicks: number;
  readonly wCooldownTicks: number;
}

export const HERO_SPECS: Readonly<Record<HeroId, HeroSpec>> = {
  brin: {
    id: 'brin',
    name: 'Brin',
    title: 'Copper Shipwright',
    maxHp: 1130,
    armor: 30,
    speedPerSec: 340,
    basic: {
      damage: 68,
      reach: 150,
      windupTicks: 6,
      periodTicks: 27,
      ranged: false,
      boltSpeedPerSec: 0
    },
    qCooldownTicks: 5 * TICK_RATE, // 150 ticks
    wCooldownTicks: 10 * TICK_RATE // 300 ticks
  },
  sela: {
    id: 'sela',
    name: 'Sela',
    title: 'Tide Surveyor',
    maxHp: 920,
    armor: 18,
    speedPerSec: 320,
    basic: {
      damage: 56,
      reach: 475,
      windupTicks: 5,
      periodTicks: 24,
      ranged: true,
      boltSpeedPerSec: 1200
    },
    qCooldownTicks: 6 * TICK_RATE, // 180 ticks
    wCooldownTicks: 11 * TICK_RATE // 330 ticks
  }
};

export const BRIN_Q = {
  windupTicks: 9,
  length: 300,
  width: 100,
  halfWidth: 50,
  damage: 95,
  slowPct: 0.3,
  slowTicks: 30
} as const;

export const BRIN_W = {
  radius: 185,
  durationTicks: 60,
  shield: 100
} as const;

export const SELA_Q = {
  windupTicks: 8,
  radius: 22,
  speedPerSec: 1000,
  range: 800,
  damage: 110,
  reefRefundTicks: 90
} as const;

export const SELA_W = {
  maxDist: 210,
  durationTicks: 6,
  tideRefundTicks: 90
} as const;

export const MAX_SIM_TICKS_SOAK = 20 * 60 * TICK_RATE; // 36,000 ticks (20 min soak ceiling for AI-vs-AI)
export const VIEW_HEIGHT = 900;
export const VIEW_ASPECT = 16 / 9;
export const VIEW_WIDTH = VIEW_HEIGHT * VIEW_ASPECT; // 1600
export const RECONNECT_GRACE_TICKS = 20 * TICK_RATE; // 600 ticks (20s)

export function oppositeTeam(team: Team): Team {
  return team === 'west' ? 'east' : 'west';
}

export function otherHero(hero: HeroId): HeroId {
  return hero === 'brin' ? 'sela' : 'brin';
}

export function computePhysicalDamage(raw: number, armor: number): number {
  const effectiveArmor = Math.max(0, armor);
  return Math.floor((raw * 100) / (100 + effectiveArmor));
}

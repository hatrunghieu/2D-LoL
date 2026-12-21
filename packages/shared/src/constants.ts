export const RULES_VERSION = 'rift-5v5-v1';

export const TICK_RATE = 30;
export const TICK_MS = 1000 / TICK_RATE;

export const WORLD_SIZE = 8000;
export const WORLD_WIDTH = WORLD_SIZE;
export const WORLD_HEIGHT = WORLD_SIZE;
export const GRID_CELL = 40;
export const GRID_DIM = WORLD_SIZE / GRID_CELL; // 200 x 200 exact Rift terrain grid

export function quantize(v: number): number {
  return Math.round(v * 64) / 64;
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

export type Team = 'blue' | 'red';
export type Role = 'top' | 'jungle' | 'mid' | 'adc' | 'support';
export type Lane = 'top' | 'mid' | 'bot';
export type ChampionId =
  | 'garen'
  | 'darius'
  | 'lee_sin'
  | 'master_yi'
  | 'ahri'
  | 'yasuo'
  | 'ezreal'
  | 'jinx'
  | 'lux'
  | 'thresh';
export type SummonerSpellId = 'flash' | 'ignite' | 'heal' | 'exhaust' | 'smite' | 'ghost';
export type BotDifficulty = 'easy' | 'normal' | 'hard';
export type DragonElement = 'infernal' | 'mountain' | 'ocean' | 'cloud';
export type SlotId = number; // 0..4 Blue, 5..9 Red

export const ALL_CHAMPIONS: readonly ChampionId[] = [
  'garen',
  'darius',
  'lee_sin',
  'master_yi',
  'ahri',
  'yasuo',
  'ezreal',
  'jinx',
  'lux',
  'thresh'
];
export const ALL_ROLES: readonly Role[] = ['top', 'jungle', 'mid', 'adc', 'support'];
export const ALL_SUMMONER_SPELLS: readonly SummonerSpellId[] = ['flash', 'ignite', 'heal', 'exhaust', 'smite', 'ghost'];
export const ALL_DRAGON_ELEMENTS: readonly DragonElement[] = ['infernal', 'mountain', 'ocean', 'cloud'];

export const ROLE_BY_CHAMPION: Readonly<Record<ChampionId, Role>> = {
  garen: 'top',
  darius: 'top',
  lee_sin: 'jungle',
  master_yi: 'jungle',
  ahri: 'mid',
  yasuo: 'mid',
  ezreal: 'adc',
  jinx: 'adc',
  lux: 'support',
  thresh: 'support'
};

export const CHAMPIONS_BY_ROLE: Readonly<Record<Role, readonly [ChampionId, ChampionId]>> = {
  top: ['garen', 'darius'],
  jungle: ['lee_sin', 'master_yi'],
  mid: ['ahri', 'yasuo'],
  adc: ['ezreal', 'jinx'],
  support: ['lux', 'thresh']
};

export const CHAMPION_BY_ROLE: Readonly<Record<Role, ChampionId>> = {
  top: 'garen',
  jungle: 'lee_sin',
  mid: 'ahri',
  adc: 'ezreal',
  support: 'lux'
};

export const BLUE_FOUNTAIN: Vec2 = { x: 340, y: 7660 };
export const RED_FOUNTAIN: Vec2 = { x: 7660, y: 340 };
export const FOUNTAIN_RADIUS = 380;
export const FOUNTAIN_HEAL_PCT_PER_SEC = 0.14;
export const FOUNTAIN_SHOP_RADIUS = 560;

export const STARTING_GOLD = 500;
export const PASSIVE_GOLD_PER_SEC = 3;
export const XP_RANGE = 950;

export const GOLD_REWARDS = {
  melee: 21,
  caster: 14,
  cannon: 60,
  super: 60,
  championKill: 300,
  championAssist: 150,
  turret: 250,
  inhibitor: 150,
  buffCamp: 110,
  smallCamp: 85,
  gromp: 90,
  krugs: 95,
  scuttler: 75,
  herald: 250,
  dragon: 250,
  elder: 350,
  baron: 300
} as const;

export const XP_REWARDS = {
  melee: 60,
  caster: 32,
  cannon: 95,
  super: 95,
  championBase: 140,
  championPerLevel: 45,
  buffCamp: 140,
  smallCamp: 105,
  gromp: 130,
  krugs: 135,
  scuttler: 110,
  herald: 240,
  dragon: 220,
  elder: 320,
  baron: 300
} as const;

/** Total cumulative XP required to reach level (1-indexed; index 1 = 0 XP). */
export const LEVEL_XP: readonly number[] = [
  0,
  0,
  280,
  660,
  1140,
  1720,
  2400,
  3180,
  4060,
  5040,
  6120,
  7300,
  8580,
  9960,
  11440,
  13020,
  14700,
  16480,
  18360
];

export const WAVE_FIRST_TICK = 20 * TICK_RATE; // 0:20
export const WAVE_INTERVAL_TICKS = 28 * TICK_RATE; // every 28s
export const INHIB_RESPAWN_TICKS = 240 * TICK_RATE; // 4:00
export const HERALD_SPAWN_TICK = 6 * 60 * TICK_RATE; // 6:00
export const ELDER_BUFF_TICKS = 150 * TICK_RATE; // 2:30
export const SCUTTLER_SHRINE_TICKS = 75 * TICK_RATE; // 1:15

export const TURRET_RANGE = 560;
export const TURRET_RADIUS = 46;
export const TURRET_PERIOD_TICKS = 28;
export const TURRET_AGGRO_TICKS = 75;
export const TURRET_BOLT_SPEED = 1100;
export const BACKDOOR_GRACE_TICKS = 3 * TICK_RATE; // 3s grace after last minion dies
export const TURRET_PLATING_END_TICK = 14 * 60 * TICK_RATE; // 14:00
export const TURRET_PLATE_GOLD = 120;
export const TURRET_PLATE_COUNT = 5;
export const INHIB_RADIUS = 48;
export const NEXUS_RADIUS = 72;

export const STRUCTURE_HP = {
  outer: 2200,
  inner: 2500,
  inhib_turret: 2600,
  nexus_turret: 2400,
  inhibitor: 2400,
  nexus: 3600
} as const;

export const TURRET_BASE_DAMAGE = {
  outer: 120,
  inner: 140,
  inhib_turret: 155,
  nexus_turret: 165
} as const;

export const VISION_RADIUS = {
  champion: 950,
  minion: 550,
  structure: 820,
  ward: 650
} as const;

export const WARD_DURATION_TICKS = 90 * TICK_RATE; // 90s
export const WARD_COOLDOWN_TICKS = 60 * TICK_RATE; // 60s
export const WARD_PLACE_RANGE = 520;
export const RECALL_TICKS = 6 * TICK_RATE; // 6s (4s with Baron)
export const BARON_RECALL_TICKS = 4 * TICK_RATE;
export const BARON_BUFF_TICKS = 150 * TICK_RATE; // 2:30
export const BUFF_DURATION_TICKS = 110 * TICK_RATE; // 1:50

export const DRAGON_FIRST_TICK = 120 * TICK_RATE; // 2:00
export const DRAGON_RESPAWN_TICKS = 180 * TICK_RATE; // 3:00
export const BARON_FIRST_TICK = 420 * TICK_RATE; // 7:00
export const BARON_RESPAWN_TICKS = 240 * TICK_RATE; // 4:00
export const CAMP_FIRST_TICK = 25 * TICK_RATE;
export const CAMP_RESPAWN_TICKS = 75 * TICK_RATE;

export const SUMMONER_SPELLS = {
  flash: { id: 'flash' as const, name: 'Flash', range: 360, cooldownTicks: 150 * TICK_RATE },
  ignite: { id: 'ignite' as const, name: 'Ignite', range: 520, cooldownTicks: 110 * TICK_RATE, durationTicks: 150 },
  heal: { id: 'heal' as const, name: 'Heal', range: 650, cooldownTicks: 135 * TICK_RATE, msTicks: 45 },
  exhaust: { id: 'exhaust' as const, name: 'Exhaust', range: 560, cooldownTicks: 120 * TICK_RATE, durationTicks: 90 },
  smite: { id: 'smite' as const, name: 'Smite', range: 480, cooldownTicks: 45 * TICK_RATE, damage: 600 },
  ghost: { id: 'ghost' as const, name: 'Ghost', range: 0, cooldownTicks: 120 * TICK_RATE, durationTicks: 240 }
};

export const HERO_RADIUS = 30;
export const JINX_FISHBONES_RANGE_BONUS = 130;
export const RFC_RANGE_BONUS = 135;
export const EMPOWERED_MELEE_RANGE_BONUS = 45;
export const DARIUS_E_COS_CUTOFF = 0.62;
export const DARIUS_E_HALF_ANGLE = Math.acos(DARIUS_E_COS_CUTOFF);
export const DARIUS_Q_OUTER_RATIO = 0.48;
export const YASUO_Q3_RANGE = 880;
export const YASUO_Q3_RADIUS = 48;
export const YASUO_W_DIST = 150;
export const THRESH_E_BACK_REACH = 120;
export const THRESH_E_LENGTH = 380;
export const THRESH_E_HALF_WIDTH = 90;
export const THRESH_BOX_WALL_DIST = 210;
export const THRESH_BOX_RADIUS = 240;
export const MOVE_SPEED_WORLD_SCALE = 1.0;
export const HOMEGUARD_TICKS = 5 * TICK_RATE; // 5s speed boost leaving fountain
export const RECONNECT_GRACE_TICKS = 20 * TICK_RATE;
export const VIEW_HEIGHT = 900;
export const VIEW_ASPECT = 16 / 9;
export const VIEW_WIDTH = VIEW_HEIGHT * VIEW_ASPECT; // 1600

export function oppositeTeam(team: Team): Team {
  return team === 'blue' ? 'red' : 'blue';
}

export function computeStatAtLevel(base: number, growth: number, level: number): number {
  const n = Math.max(0, level - 1);
  return base + growth * n * (0.7025 + 0.0175 * n);
}

export function computeEffectiveMoveSpeed(rawMs: number): number {
  if (rawMs > 490) return rawMs * 0.5 + 230;
  if (rawMs > 415) return rawMs * 0.8 + 83;
  if (rawMs < 220) return 110 + Math.max(0, rawMs) * 0.5;
  return rawMs;
}

export function computeEffectiveResist(
  baseResist: number,
  flatRed: number,
  pctRed: number,
  pctPen: number,
  flatPen: number
): number {
  let r = baseResist - flatRed;
  if (r > 0) r *= 1 - Math.min(0.9, Math.max(0, pctRed));
  if (r > 0) r *= 1 - Math.min(0.9, Math.max(0, pctPen));
  if (r > 0) r = Math.max(0, r - Math.max(0, flatPen));
  return r;
}

export function computeMitigatedDamage(raw: number, resist: number): number {
  if (resist >= 0) {
    return Math.max(1, Math.floor((raw * 100) / (100 + resist)));
  }
  return Math.max(1, Math.floor(raw * (2 - 100 / (100 - resist))));
}

export function applyTenacity(ticks: number, tenacity: number): number {
  return Math.max(1, Math.round(ticks * (1 - Math.min(0.75, Math.max(0, tenacity)))));
}

export function computeCooldownTicks(baseSeconds: number, abilityHaste: number): number {
  const haste = Math.max(0, abilityHaste);
  return Math.max(6, Math.round((baseSeconds * TICK_RATE * 100) / (100 + haste)));
}

export function respawnTicksForLevel(level: number): number {
  return Math.round((6 + level * 1.4) * TICK_RATE);
}

export function getTeamFountain(team: Team): Vec2 {
  return team === 'blue' ? BLUE_FOUNTAIN : RED_FOUNTAIN;
}

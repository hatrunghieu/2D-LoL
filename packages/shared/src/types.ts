import type { ChampionId, DragonElement, Lane, Role, SlotId, SummonerSpellId, Team, Vec2 } from './constants.js';

export type MatchResult = 'ongoing' | 'blue_win' | 'red_win';
export type StructureKind = 'turret' | 'inhibitor' | 'nexus';
export type TurretTier = 'outer' | 'inner' | 'inhib_turret' | 'nexus_turret';
export type MinionKind = 'melee' | 'caster' | 'cannon' | 'super';
export type CampKind =
  | 'blue_buff'
  | 'red_buff'
  | 'wolves'
  | 'raptors'
  | 'gromp'
  | 'krugs'
  | 'scuttler'
  | 'dragon'
  | 'herald'
  | 'baron';
export type PingKind = 'danger' | 'omw' | 'missing' | 'assist';
export type AbilityKey = 'q' | 'w' | 'e' | 'r';

export type CommandIntent =
  | 'move'
  | 'attack'
  | 'attack_move'
  | 'stop'
  | 'cast_q'
  | 'cast_w'
  | 'cast_e'
  | 'cast_r'
  | 'cast_d'
  | 'cast_f'
  | 'ward'
  | 'recall'
  | 'level_up'
  | 'buy_item'
  | 'sell_item'
  | 'undo_shop'
  | 'use_item'
  | 'take_lantern'
  | 'surrender'
  | 'ping'
  | 'practice_gold'
  | 'practice_level'
  | 'practice_refresh'
  | 'practice_dummy'
  | 'practice_toggle_minions'
  | 'practice_teleport';

export interface PlayerCommand {
  slot: SlotId;
  seq: number;
  intent: CommandIntent;
  x?: number;
  y?: number;
  targetId?: number;
  ability?: AbilityKey;
  itemId?: string;
  itemSlot?: number;
  pingKind?: PingKind;
}

export interface ScheduledCommand extends PlayerCommand {
  tick: number;
}

export interface SlotConfig {
  team: Team;
  role: Role;
  champion: ChampionId;
  isBot: boolean;
  spellD: SummonerSpellId;
  spellF: SummonerSpellId;
  playerName?: string;
}

export interface CCState {
  stunTicks: number;
  rootTicks: number;
  silenceTicks: number;
  slowPct: number;
  slowTicks: number;
  charmTicks: number;
  charmSourceId: number | null;
  airborneTicks: number;
}

export interface PendingAttack {
  targetId: number;
  startTick: number;
  releaseTick: number;
}

export interface ActiveDash {
  targetX: number;
  targetY: number;
  speedPerTick: number;
  ticksLeft: number;
  followTargetId?: number;
  effect?:
    | { kind: 'lee_q'; raw: number }
    | { kind: 'lee_r'; sourceId: number; hitIds: number[] }
    | { kind: 'ahri_r' }
    | { kind: 'displacement' }
    | { kind: 'yasuo_e'; targetId: number; raw: number; hit: boolean; queuedQ?: ScheduledCommand };
}

export interface PendingBeam {
  ability: 'r';
  ownerId: number;
  team: Team;
  ox: number;
  oy: number;
  dirX: number;
  dirY: number;
  length: number;
  halfWidth: number;
  fireTick: number;
  damage: number;
  kind: 'ezreal_r' | 'lux_r';
}

export interface ComputedStats {
  maxHp: number;
  maxResource: number;
  ad: number;
  ap: number;
  armor: number;
  mr: number;
  attackSpeed: number;
  moveSpeed: number;
  abilityHaste: number;
  critChance: number;
  lifeSteal: number;
  tenacity: number;
  armorPenPct: number;
  magicPenFlat: number;
  magicPenPct: number;
  critDamage: number;
}

export interface ChampionEntity {
  id: number;
  kind: 'champion';
  slot: SlotId;
  team: Team;
  role: Role;
  champion: ChampionId;
  isBot: boolean;
  playerName: string;
  x: number;
  y: number;
  facingX: number;
  facingY: number;
  radius: number;
  level: number;
  xp: number;
  skillPoints: number;
  ranks: Record<AbilityKey, number>;
  hp: number;
  maxHp: number;
  resource: number;
  maxResource: number;
  resourceType: 'none' | 'mana' | 'energy';
  shield: number;
  shieldTicks: number;
  stats: ComputedStats;
  alive: boolean;
  respawnTick: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  gold: number;
  items: (string | null)[]; // 6 slots
  spellD: SummonerSpellId;
  spellF: SummonerSpellId;
  cd: { q: number; w: number; e: number; r: number; d: number; f: number; ward: number };
  nextAttackReadyTick: number;
  pendingAttack: PendingAttack | null;
  activeDash: ActiveDash | null;
  cc: CCState;
  recallEndTick: number | null;
  order: 'idle' | 'move' | 'attack' | 'attack_move';
  waypoints: Vec2[];
  targetId: number | null;
  moveGoalX: number;
  moveGoalY: number;
  revealTicksLeft: number;
  lastDamagedByChampTick: number;
  lastDamagers: Array<{ champId: number; tick: number }>;
  multiKillCount: number;
  lastKillTick: number;
  killStreak: number;
  deathStreak: number;
  // Buffs & passive states
  blueBuffTicks: number;
  redBuffTicks: number;
  baronBuffTicks: number;
  igniteTicks: number;
  igniteSourceId: number | null;
  igniteDps: number;
  redBurnTicks: number;
  redBurnSourceId: number | null;
  redBurnDps: number;
  healMsTicks: number;
  exhaustTicks: number;
  ghostTicks: number;
  armorShredPct: number;
  armorShredTicks: number;
  // Champion-specific mechanics
  garenQBuffTicks: number;
  garenQMsTicks: number;
  garenWTicks: number;
  garenESpinTicks: number;
  garenETickAccum: number;
  leeFlurryStacks: number;
  leeQMarkTargetId: number | null;
  leeQMarkTicks: number;
  leeWOmniTicks: number;
  ahriPassiveCount: number;
  ahriWMsTicks: number;
  ahriRCharges: number;
  ahriRWindowTicks: number;
  ezrealPassiveStacks: number;
  ezrealPassiveTicks: number;
  ezrealWMarkTargetId: number | null; // stored on target too
  luxEMarkActiveZoneId: number | null;
  // Marks placed ON this unit
  markedByLeeQOwnerId: number | null;
  markedByLeeQTicks: number;
  markedByEzrealWOwnerId: number | null;
  markedByEzrealWTicks: number;
  markedByLuxPOwnerId: number | null;
  markedByLuxPTicks: number;
  // Item actives, passives & shop undo
  stasisTicks: number;
  untargetableTicks: number;
  zhonyaCdTicks: number;
  gaCdTicks: number;
  gaReviveTick: number | null;
  shopUndoStack: Array<{ goldDelta: number; items: (string | null)[] }>;
  // New champions: Darius, Master Yi, Yasuo, Jinx, Thresh
  dariusBleedStacks: number;
  dariusBleedTicks: number;
  dariusBleedOwnerId: number | null;
  dariusNoxianMightTicks: number;
  dariusWBuffTicks: number;
  yiAttackCount: number;
  yiWTicks: number;
  yiETicks: number;
  yiRTicks: number;
  yasuoFlow: number;
  yasuoQStacks: number;
  yasuoQStackTicks: number;
  yasuoRPenTicks: number;
  yasuoECooldowns: Record<number, number>;
  jinxFishbones: boolean;
  jinxMinigunStacks: number;
  jinxMinigunTicks: number;
  jinxExcitedTicks: number;
  threshSouls: number;
  threshQHookTargetId: number | null;
  threshQHookTicks: number;
  threshEPassiveCharge: number;
  // Extended item passives, stats & buffs
  damageDealtToChamps: number;
  locketCdTicks: number;
  spellbladeReady: boolean;
  spellbladeCdTicks: number;
  trinityMsTicks: number;
  krakenCount: number;
  rfcCharge: number;
  ddBleedPool: number;
  ludensCdTicks: number;
  liandryBurnTicks: number;
  liandryBurnOwnerId: number | null;
  bansheeCdTicks: number;
  grievousTicks: number;
  sunfireCombatTicks: number;
  elderBuffTicks: number;
  homeguardTicks: number;
}

export interface MinionEntity {
  id: number;
  kind: 'minion';
  minionKind: MinionKind;
  team: Team;
  lane: Lane;
  waypointIndex: number;
  x: number;
  y: number;
  facingX: number;
  facingY: number;
  radius: number;
  hp: number;
  maxHp: number;
  damage: number;
  reach: number;
  armor: number;
  alive: boolean;
  targetId: number | null;
  nextAttackReadyTick: number;
  pendingAttack: PendingAttack | null;
  cc: CCState;
  revealTicksLeft: number;
  markedByLeeQOwnerId: number | null;
  markedByLeeQTicks: number;
  markedByLuxPOwnerId: number | null;
  markedByLuxPTicks: number;
}

export interface StructureEntity {
  id: number;
  kind: 'structure';
  structureKind: StructureKind;
  tier?: TurretTier;
  team: Team;
  lane?: Lane;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  invulnerable: boolean;
  respawnTick: number; // for inhibitors
  range: number;
  nextShotTick: number;
  targetId: number | null;
  aggroChampId: number | null;
  aggroExpiresTick: number;
  consecutiveChampHits: number;
  lastMinionNearbyTick: number;
  plates: number;
  markedByEzrealWOwnerId: number | null;
  markedByEzrealWTicks: number;
}

export interface JungleMonsterEntity {
  id: number;
  kind: 'monster';
  campId: string;
  campKind: CampKind;
  teamSide: Team | 'neutral';
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  facingX: number;
  facingY: number;
  radius: number;
  hp: number;
  maxHp: number;
  damage: number;
  armor: number;
  alive: boolean;
  respawnTick: number;
  aggroTargetId: number | null;
  nextAttackReadyTick: number;
  cc: CCState;
  markedByLeeQOwnerId: number | null;
  markedByLeeQTicks: number;
  markedByEzrealWOwnerId: number | null;
  markedByEzrealWTicks: number;
  markedByLuxPOwnerId: number | null;
  markedByLuxPTicks: number;
  isElder?: boolean;
}

export interface WardEntity {
  id: number;
  kind: 'ward';
  team: Team;
  ownerId: number;
  x: number;
  y: number;
  expiresTick: number;
  alive: boolean;
  isControl?: boolean;
}

export interface SoulEntity {
  id: number;
  x: number;
  y: number;
  expiresTick: number;
}

export interface ProjectileEntity {
  id: number;
  kind:
    | 'homing'
    | 'lee_q'
    | 'ahri_q'
    | 'ahri_e'
    | 'ezreal_q'
    | 'ezreal_w'
    | 'ezreal_r'
    | 'lux_q'
    | 'lux_w'
    | 'yasuo_q3'
    | 'jinx_w'
    | 'jinx_r'
    | 'thresh_q'
    | 'minion_bolt'
    | 'turret_bolt';
  team: Team;
  sourceId: number;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  speedPerTick: number;
  radius: number;
  damage: number;
  damageType: 'physical' | 'magic' | 'true';
  targetId: number | null;
  distanceTraveled: number;
  maxRange: number;
  returning: boolean;
  hitIds: number[];
  isAbility: boolean;
  passesWalls?: boolean;
  alive: boolean;
}

export interface ZoneEntity {
  id: number;
  kind:
    | 'lux_e'
    | 'garen_e'
    | 'lux_r_telegraph'
    | 'ezreal_r_telegraph'
    | 'darius_q_windup'
    | 'yasuo_windwall'
    | 'jinx_trap'
    | 'thresh_lantern'
    | 'thresh_wall'
    | 'scuttler_shrine';
  team: Team;
  ownerId: number;
  x: number;
  y: number;
  dirX?: number;
  dirY?: number;
  radius: number;
  length?: number;
  halfWidth?: number;
  damage?: number;
  armTick?: number;
  expiresTick: number;
}

export interface PingNotice {
  id: number;
  team: Team;
  kind: PingKind;
  x: number;
  y: number;
  expiresTick: number;
}

export type VfxEventKind =
  | 'garen_q_hit'
  | 'garen_r_sword'
  | 'lee_q2_dash'
  | 'lee_w_dash'
  | 'lee_e_slam'
  | 'lee_r_kick'
  | 'ahri_w_cast'
  | 'ahri_r_dash'
  | 'ezreal_w_pop'
  | 'ezreal_e_blink'
  | 'lux_e_detonate'
  | 'lux_p_pop'
  | 'flash_blink'
  | 'ignite_cast'
  | 'heal_burst'
  | 'exhaust_cast'
  | 'ghost_cast'
  | 'smite_bolt'
  | 'melee_slash'
  | 'level_up'
  | 'zhonya_stasis'
  | 'ga_revive'
  | 'darius_q_swing'
  | 'darius_e_pull'
  | 'darius_r_dunk'
  | 'yi_q_alpha'
  | 'yasuo_q_thrust'
  | 'yasuo_q_circle'
  | 'yasuo_r_slashes'
  | 'jinx_r_boom'
  | 'thresh_e_flay'
  | 'thresh_r_box'
  | 'plate_break'
  | 'locket_shield'
  | 'banshee_pop'
  | 'kraken_proc'
  | 'ludens_proc'
  | 'sunfire_pulse'
  | 'elder_execute'
  | 'fountain_laser'
  | 'herald_charge';

export type SimEvent =
  | {
      type: 'damage';
      tick: number;
      sourceId: number;
      targetId: number;
      amount: number;
      damageType: 'physical' | 'magic' | 'true';
      x: number;
      y: number;
    }
  | {
      type: 'heal';
      tick: number;
      targetId: number;
      amount: number;
      x: number;
      y: number;
    }
  | {
      type: 'gold';
      tick: number;
      champId: number;
      amount: number;
      x: number;
      y: number;
    }
  | {
      type: 'kill_champ';
      tick: number;
      killerName: string;
      killerChamp: ChampionId;
      killerTeam: Team;
      victimChamp: ChampionId;
      victimTeam: Team;
      firstBlood: boolean;
      multiKill: number;
      bountyGold?: number;
    }
    | {
        type: 'objective';
        tick: number;
        team: Team;
        kind: 'turret' | 'inhibitor' | 'dragon' | 'herald' | 'elder' | 'baron';
        x: number;
        y: number;
      }
  | {
      type: 'cast';
      tick: number;
      champId: number;
      champion: ChampionId;
      team: Team;
      ability: AbilityKey | 'flash' | 'ignite' | 'heal' | 'exhaust' | 'smite' | 'ghost' | 'ward';
      x: number;
      y: number;
      dirX?: number;
      dirY?: number;
    }
  | {
      type: 'beam_fire';
      tick: number;
      team: Team;
      kind: 'lux_r';
      ox: number;
      oy: number;
      dirX: number;
      dirY: number;
      length: number;
      halfWidth: number;
    }
  | {
      type: 'ping';
      tick: number;
      team: Team;
      pingKind: PingKind;
      x: number;
      y: number;
    }
  | {
      type: 'turret_aggro';
      tick: number;
      turretId: number;
      targetId: number;
    }
  | {
      type: 'match_end';
      tick: number;
      result: MatchResult;
    }
  | {
      type: 'vfx';
      tick: number;
      kind: VfxEventKind;
      x: number;
      y: number;
      toX?: number;
      toY?: number;
      dirX?: number;
      dirY?: number;
      radius?: number;
      team?: Team;
      champion?: ChampionId;
    };

export interface VisionSource {
  x: number;
  y: number;
  radius: number;
  bushId: number | null;
}

export interface ChampionView {
  id: number;
  slot: SlotId;
  team: Team;
  role: Role;
  champion: ChampionId;
  isBot: boolean;
  playerName: string;
  x: number;
  y: number;
  facingX: number;
  facingY: number;
  radius: number;
  level: number;
  xp: number;
  skillPoints: number;
  ranks: Record<AbilityKey, number>;
  hp: number;
  maxHp: number;
  resource: number;
  maxResource: number;
  resourceType: 'none' | 'mana' | 'energy';
  shield: number;
  stats: ComputedStats;
  alive: boolean;
  respawnTick: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  gold: number;
  items: (string | null)[];
  spellD: SummonerSpellId;
  spellF: SummonerSpellId;
  cd: { q: number; w: number; e: number; r: number; d: number; f: number; ward: number };
  recalling: boolean;
  inBush: boolean;
  garenESpinning: boolean;
  charmed: boolean;
  stunned: boolean;
  rooted: boolean;
  silenced: boolean;
  airborne: boolean;
  blueBuff: boolean;
  redBuff: boolean;
  baronBuff: boolean;
  leeQMarkActive: boolean;
  ahriRCharges: number;
  luxEActive: boolean;
  garenQActive: boolean;
  garenWActive: boolean;
  ignited: boolean;
  exhausted: boolean;
  ghosting: boolean;
  markedByLeeQ: boolean;
  markedByEzrealW: boolean;
  markedByLuxP: boolean;
  dashing: boolean;
  stasis: boolean;
  untargetable: boolean;
  canUndoShop: boolean;
  zhonyaCd: number;
  gaReady: boolean;
  dariusBleed: number;
  dariusMight: boolean;
  yiMeditating: boolean;
  yiHighlander: boolean;
  yasuoQ3Ready: boolean;
  yasuoFlow: number;
  jinxFishbones: boolean;
  jinxExcited: boolean;
  threshSouls: number;
  threshQRecast: boolean;
  damageDealt: number;
  locketCd: number;
  bansheeReady: boolean;
  spellbladeReady: boolean;
  rfcReady: boolean;
  elderBuff: boolean;
  homeguard: boolean;
}

export interface MinionView {
  id: number;
  lane: Lane;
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
}

export interface StructureView {
  id: number;
  structureKind: StructureKind;
  tier?: TurretTier;
  team: Team;
  lane?: Lane;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  invulnerable: boolean;
  range: number;
  targetId: number | null;
  plates?: number;
}

export interface MonsterView {
  id: number;
  campId: string;
  campKind: CampKind;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTick: number;
  isElder?: boolean;
}

export interface WardView {
  id: number;
  team: Team;
  x: number;
  y: number;
  expiresTick: number;
  isControl?: boolean;
}

export interface SoulView {
  id: number;
  x: number;
  y: number;
}

export interface ProjectileView {
  id: number;
  kind: ProjectileEntity['kind'];
  team: Team;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  radius: number;
  returning?: boolean;
}

export interface ZoneView {
  id: number;
  kind: ZoneEntity['kind'];
  team: Team;
  x: number;
  y: number;
  dirX?: number;
  dirY?: number;
  radius: number;
  length?: number;
  halfWidth?: number;
  expiresTick: number;
}

export interface RiftSnapshot {
  tick: number;
  matchResult: MatchResult;
  blueKills: number;
  redKills: number;
  blueDragons: number;
  redDragons: number;
  blueDragonElements?: DragonElement[];
  redDragonElements?: DragonElement[];
  nextDragonElement?: DragonElement;
  dragonRespawnTick?: number;
  baronRespawnTick?: number;
  blueBaronTicks: number;
  redBaronTicks: number;
  blueElderTicks?: number;
  redElderTicks?: number;
  surrenderVote?: { team: Team; yes: number; needed: number } | null;
  lastSeq: Record<number, number>;
  champions: ChampionView[];
  minions: MinionView[];
  structures: StructureView[];
  monsters: MonsterView[];
  wards: WardView[];
  souls?: SoulView[];
  projectiles: ProjectileView[];
  zones: ZoneView[];
  pings: PingNotice[];
  visionSources: VisionSource[];
  events: SimEvent[];
  resetInterpolation?: boolean;
  practiceMode?: boolean;
  wavesEnabled?: boolean;
}

import {
  BRIN_Q,
  BRIN_W,
  computePhysicalDamage,
  ENGINE_MAX_HP,
  ENGINE_POS,
  ENGINE_RADIUS,
  HERO_RADIUS,
  HERO_RESPAWN_TICKS,
  HERO_SPECS,
  MELEE_MINION_SPEC,
  MINION_BOLT_SPEED_PER_SEC,
  MINION_MOVE_PER_TICK,
  MINION_PERIOD_TICKS,
  MINION_WINDUP_TICKS,
  MIST_ATTACK_REVEAL_TICKS,
  MIST_PATCH,
  MIST_REVEAL_DIST,
  oppositeTeam,
  quantize,
  RANGED_MINION_SPEC,
  REEFS,
  RULES_VERSION,
  SCRAP_DAMAGE_PER_UPGRADE,
  SCRAP_MAX_UPGRADES,
  SCRAP_PER_HERO,
  SCRAP_PER_MINION,
  SCRAP_PER_UPGRADE,
  SELA_Q,
  SELA_W,
  SPAWN_HEAL_ACCUM_THRESHOLD,
  SPAWN_HEAL_PER_SEC_PCT,
  SPAWN_HEAL_RADIUS,
  STRUCTURE_BACKDOOR_MULT,
  STRUCTURE_BACKDOOR_RANGE,
  TEAM_SPAWN,
  TICK_RATE,
  TIDE_LANES,
  TIDE_SPEED_BONUS,
  TIDE_SWITCH_TICKS,
  TIDE_TELEGRAPH_TICKS,
  TOWER_AGGRO_TICKS,
  TOWER_BOLT_SPEED_PER_SEC,
  TOWER_DAMAGE,
  TOWER_MAX_HP,
  TOWER_PERIOD_TICKS,
  TOWER_POS,
  TOWER_RADIUS,
  TOWER_RANGE,
  WAVE_FIRST_TICK,
  WAVE_INTERVAL_TICKS,
  WAVE_SPAWN_POS,
  WAVE_SPACING,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type SlotId,
  type Team
} from './constants.js';
import {
  circleVsObb,
  clamp,
  computeWaypointsAroundReefs,
  dist,
  distSq,
  expandRect,
  pointInRect,
  resolveCircleWallSlide,
  segmentVsCircle,
  segmentVsRect
} from './geometry.js';
import { SeededRng } from './rng.js';
import type {
  HeroEntity,
  HeroView,
  MatchResult,
  MinionEntity,
  MinionView,
  PlayerCommand,
  ProjectileEntity,
  ProjectileView,
  ReplayCheckpoint,
  ReplayData,
  ScheduledCommand,
  SimEvent,
  SlotConfig,
  StructureEntity,
  StructureView,
  TeamSnapshot,
  TideStrip,
  ZoneEntity,
  ZoneView
} from './types.js';
import { BotController } from './bot.js';

export interface SimulationOptions {
  seed: number;
  slots: [SlotConfig, SlotConfig];
  disableWaveSpawner?: Partial<Record<Team, boolean>>;
  disableBots?: boolean;
}

type AnyUnit = HeroEntity | MinionEntity | StructureEntity;

/** Exact FNV-1a 64-bit hash builder for deterministic cross-runtime canonical state hashing. */
class Hasher {
  private h = 0xcbf29ce484222325n;
  private static readonly PRIME = 0x100000001b3n;
  private static readonly MASK = 0xffffffffffffffffn;

  str(v: string): void {
    for (let i = 0; i < v.length; i++) {
      this.h ^= BigInt(v.charCodeAt(i));
      this.h = (this.h * Hasher.PRIME) & Hasher.MASK;
    }
    this.byte(0xff);
  }

  byte(b: number): void {
    this.h ^= BigInt(b & 0xff);
    this.h = (this.h * Hasher.PRIME) & Hasher.MASK;
  }

  num(v: number): void {
    const q = Math.round(v * 1024);
    this.str(String(q));
  }

  int(v: number): void {
    this.str(String(v | 0));
  }

  bool(v: boolean): void {
    this.byte(v ? 1 : 0);
  }

  hex(): string {
    return this.h.toString(16).padStart(16, '0');
  }
}

export class Simulation {
  public tick = 0;
  public readonly seed: number;
  public readonly slots: [SlotConfig, SlotConfig];
  public readonly combatRng: SeededRng;
  public readonly botRng: SeededRng;
  public matchResult: MatchResult = 'ongoing';

  public heroes: HeroEntity[] = [];
  public minions: MinionEntity[] = [];
  public structures: StructureEntity[] = [];
  public projectiles: ProjectileEntity[] = [];
  public zones: ZoneEntity[] = [];

  public lastSeq: Record<SlotId, number> = { 0: -1, 1: -1 };
  public replayCommands: ScheduledCommand[] = [];
  public replayCheckpoints: ReplayCheckpoint[] = [];
  public lastTickEvents: SimEvent[] = [];

  // Diagnostics / test inspection
  public waveSpawnsCount: Record<Team, number> = { west: 0, east: 0 };
  public botControllers: Partial<Record<SlotId, BotController>> = {};

  private nextEntityId = 1;
  private pendingCommands: ScheduledCommand[] = [];
  private disableWaveSpawner: Partial<Record<Team, boolean>>;
  private disableBots: boolean;
  private matchEndedEmitted = false;
  private rewardKeys = new Set<string>();

  constructor(options: SimulationOptions) {
    this.seed = options.seed | 0;
    this.slots = [
      { ...options.slots[0] },
      { ...options.slots[1] }
    ];
    this.combatRng = new SeededRng(this.seed ^ 0x9e3779b9);
    this.botRng = new SeededRng(this.seed ^ 0x517cc1b7);
    this.disableWaveSpawner = options.disableWaveSpawner ?? {};
    this.disableBots = options.disableBots ?? false;

    this.initWorld();
  }

  private allocId(): number {
    return this.nextEntityId++;
  }

  private initWorld(): void {
    // Structures: west tower, west engine, east tower, east engine (stable IDs 1..4)
    for (const team of ['west', 'east'] as const) {
      this.structures.push({
        id: this.allocId(),
        kind: 'structure',
        structureKind: 'tower',
        team,
        x: TOWER_POS[team].x,
        y: TOWER_POS[team].y,
        radius: TOWER_RADIUS,
        hp: TOWER_MAX_HP,
        maxHp: TOWER_MAX_HP,
        alive: true,
        locked: false,
        range: TOWER_RANGE,
        nextShotTick: 0,
        targetId: null,
        aggroHeroId: null,
        aggroExpiresTick: 0,
        backdoorProtected: true
      });
      this.structures.push({
        id: this.allocId(),
        kind: 'structure',
        structureKind: 'engine',
        team,
        x: ENGINE_POS[team].x,
        y: ENGINE_POS[team].y,
        radius: ENGINE_RADIUS,
        hp: ENGINE_MAX_HP,
        maxHp: ENGINE_MAX_HP,
        alive: true,
        locked: true,
        range: 0,
        nextShotTick: 0,
        targetId: null,
        aggroHeroId: null,
        aggroExpiresTick: 0,
        backdoorProtected: true
      });
    }

    // Heroes (slots 0 and 1, stable IDs 5..6)
    for (const slot of [0, 1] as const) {
      const cfg = this.slots[slot];
      const spec = HERO_SPECS[cfg.hero];
      const sp = TEAM_SPAWN[cfg.team];
      const dir = cfg.team === 'west' ? 1 : -1;
      const hero: HeroEntity = {
        id: this.allocId(),
        kind: 'hero',
        slot,
        team: cfg.team,
        hero: cfg.hero,
        isBot: cfg.isBot,
        x: sp.x,
        y: sp.y,
        vx: 0,
        vy: 0,
        facingX: dir,
        facingY: 0,
        radius: HERO_RADIUS,
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        armor: spec.armor,
        shield: 0,
        alive: true,
        respawnTick: 0,
        kills: 0,
        deaths: 0,
        lastHits: 0,
        scrap: 0,
        upgrades: 0,
        damageDealt: 0,
        qCooldown: 0,
        wCooldown: 0,
        nextAttackReadyTick: 0,
        slowPct: 0,
        slowTicksLeft: 0,
        healAccum: 0,
        revealTicksLeft: 0,
        order: 'idle',
        waypoints: [],
        targetId: null,
        moveGoalX: sp.x,
        moveGoalY: sp.y,
        queuedMove: null,
        pendingAttack: null,
        pendingCast: null,
        activeSlide: null,
        dryDockZoneId: null,
        inActiveTide: false
      };
      this.heroes.push(hero);

      if (cfg.isBot) {
        this.enableBotForSlot(slot);
      }
    }
  }

  public enableBotForSlot(slot: SlotId): void {
    const hero = this.heroes.find((h) => h.slot === slot);
    if (!hero) return;
    hero.isBot = true;
    this.slots[slot].isBot = true;
    if (!this.botControllers[slot]) {
      const offset = this.botRng.nextInt(6);
      this.botControllers[slot] = new BotController(slot, hero.team, hero.hero, offset, this.botRng.nextUint32());
    }
  }

  public queueCommand(cmd: PlayerCommand, assignedTick: number = this.tick): void {
    this.pendingCommands.push({
      ...cmd,
      tick: Math.max(this.tick, assignedTick)
    });
  }

  public getTideState(atTick: number = this.tick): {
    activeTide: TideStrip;
    nextTide: TideStrip;
    telegraph: boolean;
    switchInTicks: number;
  } {
    const phase = Math.floor(atTick / TIDE_SWITCH_TICKS);
    const activeTide: TideStrip = phase % 2 === 0 ? 'north' : 'south';
    const nextTide: TideStrip = activeTide === 'north' ? 'south' : 'north';
    const intoPhase = atTick % TIDE_SWITCH_TICKS;
    const switchInTicks = TIDE_SWITCH_TICKS - intoPhase;
    const telegraph = switchInTicks <= TIDE_TELEGRAPH_TICKS;
    return { activeTide, nextTide, telegraph, switchInTicks };
  }

  public getHeroBySlot(slot: SlotId): HeroEntity {
    const h = this.heroes.find((x) => x.slot === slot);
    if (!h) throw new Error(`Missing hero for slot ${slot}`);
    return h;
  }

  public getHeroByTeam(team: Team): HeroEntity | undefined {
    return this.heroes.find((h) => h.team === team);
  }

  public getStructure(team: Team, kind: 'tower' | 'engine'): StructureEntity {
    const s = this.structures.find((x) => x.team === team && x.structureKind === kind);
    if (!s) throw new Error(`Missing ${team} ${kind}`);
    return s;
  }

  private findUnitById(id: number): AnyUnit | undefined {
    for (const h of this.heroes) if (h.id === id) return h;
    for (const m of this.minions) if (m.id === id) return m;
    for (const s of this.structures) if (s.id === id) return s;
    return undefined;
  }

  /** Advance simulation by exactly one 30 Hz tick. */
  public step(): SimEvent[] {
    if (this.matchResult !== 'ongoing') {
      this.lastTickEvents = [];
      return [];
    }

    const events: SimEvent[] = [];

    // -------------------------------------------------------------------------
    // Phase 1: Expire effects, cooldowns, spawn waves, respawns, fountain, tide
    // -------------------------------------------------------------------------
    const tide = this.getTideState(this.tick);
    const activeTideRect = TIDE_LANES[tide.activeTide];

    for (const h of this.heroes) {
      if (h.qCooldown > 0) h.qCooldown--;
      if (h.wCooldown > 0) h.wCooldown--;
      if (h.slowTicksLeft > 0) {
        h.slowTicksLeft--;
        if (h.slowTicksLeft === 0) h.slowPct = 0;
      }
      if (h.revealTicksLeft > 0) h.revealTicksLeft--;

      if (!h.alive && this.tick >= h.respawnTick) {
        this.respawnHero(h, events);
      }

      if (h.alive) {
        h.inActiveTide = pointInRect(h.x, h.y, activeTideRect);

        // Spawn fountain heal (10% maxHP/s within 220u of spawn)
        const sp = TEAM_SPAWN[h.team];
        if (distSq(h.x, h.y, sp.x, sp.y) <= SPAWN_HEAL_RADIUS * SPAWN_HEAL_RADIUS && h.hp < h.maxHp) {
          h.healAccum += h.maxHp * SPAWN_HEAL_PER_SEC_PCT;
          const healAmt = Math.floor(h.healAccum / SPAWN_HEAL_ACCUM_THRESHOLD);
          if (healAmt > 0) {
            h.healAccum -= healAmt * SPAWN_HEAL_ACCUM_THRESHOLD;
            h.hp = Math.min(h.maxHp, h.hp + healAmt);
          }
        } else {
          h.healAccum = 0;
        }
      }
    }

    for (const m of this.minions) {
      if (!m.alive) continue;
      if (m.slowTicksLeft > 0) {
        m.slowTicksLeft--;
        if (m.slowTicksLeft === 0) m.slowPct = 0;
      }
      if (m.revealTicksLeft > 0) m.revealTicksLeft--;
    }

    // Expire Dry Dock zones & check leave-ring condition
    this.zones = this.zones.filter((z) => {
      const owner = this.heroes.find((h) => h.id === z.ownerId);
      const expired = this.tick >= z.expiresTick;
      const ownerLeft =
        !owner || !owner.alive || distSq(owner.x, owner.y, z.x, z.y) > z.radius * z.radius;
      if (expired || ownerLeft) {
        if (owner && owner.dryDockZoneId === z.id) {
          owner.dryDockZoneId = null;
          owner.shield = 0;
        }
        return false;
      }
      return true;
    });

    // Expire tower aggro & update backdoor status
    for (const s of this.structures) {
      if (!s.alive) continue;
      if (s.aggroHeroId !== null) {
        const ag = this.heroes.find((h) => h.id === s.aggroHeroId);
        if (
          this.tick >= s.aggroExpiresTick ||
          !ag ||
          !ag.alive ||
          distSq(s.x, s.y, ag.x, ag.y) > s.range * s.range
        ) {
          s.aggroHeroId = null;
          s.aggroExpiresTick = 0;
        }
      }
      s.backdoorProtected = !this.hasAttackingMinionNear(s);
    }

    // Spawn minion waves at tick 240 and every 720 ticks
    if (this.tick >= WAVE_FIRST_TICK && (this.tick - WAVE_FIRST_TICK) % WAVE_INTERVAL_TICKS === 0) {
      for (const team of ['west', 'east'] as const) {
        if (!this.disableWaveSpawner[team]) {
          this.spawnWave(team);
        }
      }
    }

    // -------------------------------------------------------------------------
    // Phase 2: Collect player & bot commands, sort deterministically, validate
    // -------------------------------------------------------------------------
    if (!this.disableBots) {
      for (const slot of [0, 1] as const) {
        const bot = this.botControllers[slot];
        if (!bot) continue;
        const hero = this.getHeroBySlot(slot);
        if (!hero.isBot) continue;
        if ((this.tick - bot.decisionOffset + 6) % 6 === 0) {
          const obs = this.getTeamView(hero.team);
          const cmd = bot.decide(obs, this.tick);
          if (cmd) {
            this.pendingCommands.push({ ...cmd, tick: this.tick });
          }
        }
      }
    }

    const dueCommands: ScheduledCommand[] = [];
    const futureCommands: ScheduledCommand[] = [];
    for (const c of this.pendingCommands) {
      if (c.tick <= this.tick) dueCommands.push(c);
      else futureCommands.push(c);
    }
    this.pendingCommands = futureCommands;

    dueCommands.sort((a, b) => {
      if (a.tick !== b.tick) return a.tick - b.tick;
      if (a.slot !== b.slot) return a.slot - b.slot;
      return a.seq - b.seq;
    });

    for (const cmd of dueCommands) {
      if (cmd.seq <= this.lastSeq[cmd.slot]) continue;
      this.lastSeq[cmd.slot] = cmd.seq;
      const accepted = this.applyCommand(cmd, events);
      if (accepted) {
        this.replayCommands.push({
          tick: this.tick,
          slot: cmd.slot,
          seq: cmd.seq,
          intent: cmd.intent,
          ...(cmd.x !== undefined ? { x: quantize(cmd.x) } : {}),
          ...(cmd.y !== undefined ? { y: quantize(cmd.y) } : {}),
          ...(cmd.targetId !== undefined ? { targetId: cmd.targetId } : {})
        });
      }
    }

    // -------------------------------------------------------------------------
    // Phase 3: Movement, release attacks/casts, projectiles, hits, deaths, end
    // -------------------------------------------------------------------------
    this.updateHeroesMovementAndActions(activeTideRect, events);
    this.updateMinionsMovementAndAttacks(events);
    this.updateTowers(events);
    this.updateProjectiles(events);
    this.cleanupDeadAndCheckMatchEnd(events);

    // -------------------------------------------------------------------------
    // Phase 4: Record replay checkpoint every 30 ticks, finalize events
    // -------------------------------------------------------------------------
    this.lastTickEvents = events;
    const completedTick = this.tick;
    this.tick++;
    if (completedTick % 30 === 0 || this.matchResult !== 'ongoing') {
      this.replayCheckpoints.push({
        tick: completedTick,
        hash: this.computeCanonicalHash()
      });
    }

    return events;
  }

  private respawnHero(h: HeroEntity, events: SimEvent[]): void {
    const sp = TEAM_SPAWN[h.team];
    h.alive = true;
    h.x = sp.x;
    h.y = sp.y;
    h.vx = 0;
    h.vy = 0;
    h.facingX = h.team === 'west' ? 1 : -1;
    h.facingY = 0;
    h.hp = h.maxHp;
    h.shield = 0;
    h.slowPct = 0;
    h.slowTicksLeft = 0;
    h.healAccum = 0;
    h.revealTicksLeft = 0;
    h.order = 'idle';
    h.waypoints = [];
    h.targetId = null;
    h.moveGoalX = sp.x;
    h.moveGoalY = sp.y;
    h.queuedMove = null;
    h.pendingAttack = null;
    h.pendingCast = null;
    h.activeSlide = null;
    h.dryDockZoneId = null;
    events.push({
      type: 'respawn',
      tick: this.tick,
      heroId: h.id,
      team: h.team,
      x: h.x,
      y: h.y
    });
  }

  private spawnWave(team: Team): void {
    const base = WAVE_SPAWN_POS[team];
    const dir = team === 'west' ? 1 : -1;
    const kinds: Array<'melee' | 'ranged'> = ['melee', 'melee', 'melee', 'ranged', 'ranged'];
    for (let i = 0; i < kinds.length; i++) {
      const k = kinds[i]!;
      const spec = k === 'melee' ? MELEE_MINION_SPEC : RANGED_MINION_SPEC;
      this.minions.push({
        id: this.allocId(),
        kind: 'minion',
        minionKind: k,
        team,
        x: base.x - dir * i * WAVE_SPACING,
        y: base.y,
        facingX: dir,
        facingY: 0,
        radius: spec.radius,
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        damage: spec.damage,
        reach: spec.reach,
        alive: true,
        targetId: null,
        nextAttackReadyTick: 0,
        pendingAttack: null,
        slowPct: 0,
        slowTicksLeft: 0,
        revealTicksLeft: 0
      });
    }
    this.waveSpawnsCount[team]++;
  }

  private hasAttackingMinionNear(structure: StructureEntity): boolean {
    const atkTeam = oppositeTeam(structure.team);
    const r2 = STRUCTURE_BACKDOOR_RANGE * STRUCTURE_BACKDOOR_RANGE;
    for (const m of this.minions) {
      if (m.alive && m.team === atkTeam && distSq(m.x, m.y, structure.x, structure.y) <= r2) {
        return true;
      }
    }
    return false;
  }

  private isConcealedFrom(unit: HeroEntity | MinionEntity, observerTeam: Team): boolean {
    if (unit.team === observerTeam) return false;
    if (!pointInRect(unit.x, unit.y, MIST_PATCH)) return false;
    if (unit.revealTicksLeft > 0) return false;
    const r2 = MIST_REVEAL_DIST * MIST_REVEAL_DIST;
    for (const h of this.heroes) {
      if (h.alive && h.team === observerTeam) {
        if (pointInRect(h.x, h.y, MIST_PATCH)) return false;
        if (distSq(h.x, h.y, unit.x, unit.y) <= r2) return false;
      }
    }
    return true;
  }

  private canHeroSeeTarget(hero: HeroEntity, target: AnyUnit): boolean {
    if (!target.alive) return false;
    if (target.kind === 'structure') return true;
    return !this.isConcealedFrom(target, hero.team);
  }

  private isHeroLocked(h: HeroEntity): boolean {
    return h.pendingCast !== null || h.activeSlide !== null;
  }

  private applyCommand(cmd: ScheduledCommand, events: SimEvent[]): boolean {
    const hero = this.heroes.find((h) => h.slot === cmd.slot);
    if (!hero || !hero.alive) return false;

    const spec = HERO_SPECS[hero.hero];

    switch (cmd.intent) {
      case 'stop': {
        if (this.isHeroLocked(hero)) {
          hero.queuedMove = null;
          return true;
        }
        hero.order = 'idle';
        hero.waypoints = [];
        hero.targetId = null;
        hero.pendingAttack = null; // Cancels unreleased windup without resetting nextAttackReadyTick
        hero.vx = 0;
        hero.vy = 0;
        return true;
      }

      case 'move': {
        const gx = clamp(Number.isFinite(cmd.x) ? cmd.x! : hero.x, hero.radius, WORLD_WIDTH - hero.radius);
        const gy = clamp(Number.isFinite(cmd.y) ? cmd.y! : hero.y, hero.radius, WORLD_HEIGHT - hero.radius);
        if (this.isHeroLocked(hero)) {
          // Keep latest movement order for when lock ends
          hero.queuedMove = { x: gx, y: gy };
          return true;
        }
        hero.order = 'move';
        hero.targetId = null;
        hero.moveGoalX = gx;
        hero.moveGoalY = gy;
        hero.waypoints = computeWaypointsAroundReefs(hero.x, hero.y, gx, gy, hero.radius, REEFS);
        hero.pendingAttack = null; // Cancels unreleased windup without resetting nextAttackReadyTick
        return true;
      }

      case 'attack_move': {
        const gx = clamp(Number.isFinite(cmd.x) ? cmd.x! : hero.x, hero.radius, WORLD_WIDTH - hero.radius);
        const gy = clamp(Number.isFinite(cmd.y) ? cmd.y! : hero.y, hero.radius, WORLD_HEIGHT - hero.radius);
        if (this.isHeroLocked(hero)) {
          hero.queuedMove = { x: gx, y: gy };
          return true;
        }
        hero.order = 'attack_move';
        hero.targetId = null;
        hero.moveGoalX = gx;
        hero.moveGoalY = gy;
        hero.waypoints = computeWaypointsAroundReefs(hero.x, hero.y, gx, gy, hero.radius, REEFS);
        return true;
      }

      case 'attack': {
        if (cmd.targetId === undefined) return false;
        const target = this.findUnitById(cmd.targetId);
        if (!target || !target.alive || target.team === hero.team) return false;
        if (target.kind === 'structure' && target.locked) return false;
        if (!this.canHeroSeeTarget(hero, target)) return false;
        if (this.isHeroLocked(hero)) return false;

        hero.order = 'attack';
        hero.targetId = target.id;
        hero.moveGoalX = target.x;
        hero.moveGoalY = target.y;
        // Start windup immediately on the accepted tick if in reach and ready
        if (
          hero.pendingAttack === null &&
          this.tick >= hero.nextAttackReadyTick &&
          dist(hero.x, hero.y, target.x, target.y) <= spec.basic.reach
        ) {
          this.startHeroAttackWindup(hero, target);
        }
        return true;
      }

      case 'cast_q': {
        if (this.isHeroLocked(hero) || hero.qCooldown > 0) return false;
        const tx = clamp(Number.isFinite(cmd.x) ? cmd.x! : hero.x + hero.facingX, 0, WORLD_WIDTH);
        const ty = clamp(Number.isFinite(cmd.y) ? cmd.y! : hero.y + hero.facingY, 0, WORLD_HEIGHT);
        let dx = tx - hero.x;
        let dy = ty - hero.y;
        const len = Math.hypot(dx, dy);
        if (len > 1e-4) {
          dx /= len;
          dy /= len;
        } else {
          dx = hero.facingX;
          dy = hero.facingY;
        }
        hero.facingX = dx;
        hero.facingY = dy;
        hero.pendingAttack = null; // New cast cancels unreleased basic attack
        hero.order = 'idle';
        hero.waypoints = [];
        hero.vx = 0;
        hero.vy = 0;
        hero.qCooldown = spec.qCooldownTicks;
        const windup = hero.hero === 'brin' ? BRIN_Q.windupTicks : SELA_Q.windupTicks;
        hero.pendingCast = {
          ability: 'q',
          startTick: this.tick,
          releaseTick: this.tick + windup,
          dirX: quantize(dx),
          dirY: quantize(dy),
          targetX: quantize(tx),
          targetY: quantize(ty)
        };
        if (pointInRect(hero.x, hero.y, MIST_PATCH)) {
          hero.revealTicksLeft = Math.max(hero.revealTicksLeft, MIST_ATTACK_REVEAL_TICKS);
        }
        events.push({
          type: 'ability_cast',
          tick: this.tick,
          heroId: hero.id,
          team: hero.team,
          ability: 'q',
          x: hero.x,
          y: hero.y,
          dirX: dx,
          dirY: dy
        });
        return true;
      }

      case 'cast_w': {
        if (this.isHeroLocked(hero) || hero.wCooldown > 0) return false;
        if (hero.hero === 'brin') {
          // Dry Dock: instant ring at Brin's feet, 100 shield while inside, 2s duration
          hero.pendingAttack = null;
          hero.wCooldown = spec.wCooldownTicks;
          // Remove any previous zone owned by Brin
          if (hero.dryDockZoneId !== null) {
            this.zones = this.zones.filter((z) => z.id !== hero.dryDockZoneId);
          }
          const zone: ZoneEntity = {
            id: this.allocId(),
            kind: 'dry_dock',
            team: hero.team,
            ownerId: hero.id,
            x: hero.x,
            y: hero.y,
            radius: BRIN_W.radius,
            shieldAmount: BRIN_W.shield,
            expiresTick: this.tick + BRIN_W.durationTicks
          };
          this.zones.push(zone);
          hero.dryDockZoneId = zone.id;
          hero.shield = BRIN_W.shield;
          if (pointInRect(hero.x, hero.y, MIST_PATCH)) {
            hero.revealTicksLeft = Math.max(hero.revealTicksLeft, MIST_ATTACK_REVEAL_TICKS);
          }
          events.push({
            type: 'ability_cast',
            tick: this.tick,
            heroId: hero.id,
            team: hero.team,
            ability: 'w',
            x: hero.x,
            y: hero.y,
            dirX: hero.facingX,
            dirY: hero.facingY
          });
          return true;
        } else {
          // Sela W: Tack slide up to 210 toward cursor over 6 ticks
          const tx = clamp(Number.isFinite(cmd.x) ? cmd.x! : hero.x + hero.facingX, 0, WORLD_WIDTH);
          const ty = clamp(Number.isFinite(cmd.y) ? cmd.y! : hero.y + hero.facingY, 0, WORLD_HEIGHT);
          let dx = tx - hero.x;
          let dy = ty - hero.y;
          const len = Math.hypot(dx, dy);
          if (len > 1e-4) {
            dx /= len;
            dy /= len;
          } else {
            dx = hero.facingX;
            dy = hero.facingY;
          }
          hero.facingX = dx;
          hero.facingY = dy;
          hero.pendingAttack = null;
          hero.order = 'idle';
          hero.waypoints = [];
          hero.wCooldown = spec.wCooldownTicks;
          hero.activeSlide = {
            startX: hero.x,
            startY: hero.y,
            dirX: dx,
            dirY: dy,
            stepDist: SELA_W.maxDist / SELA_W.durationTicks,
            ticksLeft: SELA_W.durationTicks,
            crossedActiveTide: false,
            hitWall: false
          };
          if (pointInRect(hero.x, hero.y, MIST_PATCH)) {
            hero.revealTicksLeft = Math.max(hero.revealTicksLeft, MIST_ATTACK_REVEAL_TICKS);
          }
          events.push({
            type: 'ability_cast',
            tick: this.tick,
            heroId: hero.id,
            team: hero.team,
            ability: 'w',
            x: hero.x,
            y: hero.y,
            dirX: dx,
            dirY: dy
          });
          return true;
        }
      }
    }
  }

  private startHeroAttackWindup(hero: HeroEntity, target: AnyUnit): void {
    const spec = HERO_SPECS[hero.hero];
    const dx = target.x - hero.x;
    const dy = target.y - hero.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-4) {
      hero.facingX = dx / len;
      hero.facingY = dy / len;
    }
    hero.pendingAttack = {
      targetId: target.id,
      startTick: this.tick,
      releaseTick: this.tick + spec.basic.windupTicks
    };
  }

  private updateHeroesMovementAndActions(
    activeTideRect: { x1: number; y1: number; x2: number; y2: number },
    events: SimEvent[]
  ): void {
    for (const h of this.heroes) {
      if (!h.alive) continue;
      const spec = HERO_SPECS[h.hero];

      // 1) Active slide (Sela W Tack)
      if (h.activeSlide) {
        const sl = h.activeSlide;
        const wasInTide = pointInRect(h.x, h.y, activeTideRect);
        const nx = h.x + sl.dirX * sl.stepDist;
        const ny = h.y + sl.dirY * sl.stepDist;

        let earliestT = 1;
        let hitWall = false;
        for (const r of REEFS) {
          const t = segmentVsRect(h.x, h.y, nx, ny, expandRect(r, h.radius));
          if (t !== null && t < earliestT) {
            earliestT = t;
            hitWall = true;
          }
        }

        const safeT = hitWall ? Math.max(0, earliestT - 0.002) : 1;
        const fx = clamp(h.x + sl.dirX * sl.stepDist * safeT, h.radius, WORLD_WIDTH - h.radius);
        const fy = clamp(h.y + sl.dirY * sl.stepDist * safeT, h.radius, WORLD_HEIGHT - h.radius);
        const resolved = resolveCircleWallSlide(fx, fy, h.radius, REEFS);
        const hitBounds = fx !== h.x + sl.dirX * sl.stepDist * safeT || fy !== h.y + sl.dirY * sl.stepDist * safeT;

        // Check if crossing into active tide during this slide step
        if (!sl.crossedActiveTide) {
          const nowInTide = pointInRect(resolved.x, resolved.y, activeTideRect);
          const crossesTide = segmentVsRect(h.x, h.y, resolved.x, resolved.y, activeTideRect) !== null;
          if ((!wasInTide && nowInTide) || (!wasInTide && crossesTide)) {
            sl.crossedActiveTide = true;
            h.wCooldown = Math.max(0, h.wCooldown - SELA_W.tideRefundTicks);
            events.push({
              type: 'tide_refund',
              tick: this.tick,
              heroId: h.id,
              team: h.team,
              x: resolved.x,
              y: resolved.y,
              refundTicks: SELA_W.tideRefundTicks
            });
          }
        }

        h.vx = resolved.x - h.x;
        h.vy = resolved.y - h.y;
        h.x = quantize(resolved.x);
        h.y = quantize(resolved.y);
        h.inActiveTide = pointInRect(h.x, h.y, activeTideRect);

        sl.ticksLeft--;
        if (hitWall || hitBounds || sl.ticksLeft <= 0) {
          h.activeSlide = null;
          h.vx = 0;
          h.vy = 0;
          this.flushQueuedMove(h);
        }
        continue;
      }

      // 2) Pending Q cast windup
      if (h.pendingCast) {
        if (this.tick >= h.pendingCast.releaseTick) {
          const cast = h.pendingCast;
          h.pendingCast = null;
          if (cast.ability === 'q') {
            this.releaseHeroQ(h, cast.dirX, cast.dirY, events);
          }
          this.flushQueuedMove(h);
        }
        continue;
      }

      // 3) Pending basic attack windup
      if (h.pendingAttack) {
        const pa = h.pendingAttack;
        if (this.tick >= pa.releaseTick) {
          const target = this.findUnitById(pa.targetId);
          if (
            target &&
            target.alive &&
            target.team !== h.team &&
            !(target.kind === 'structure' && target.locked) &&
            dist(h.x, h.y, target.x, target.y) <= spec.basic.reach
          ) {
            this.releaseHeroBasic(h, target, pa.startTick, events);
          }
          h.pendingAttack = null;
        }
        continue;
      }

      // 4) Normal orders
      const speedMult =
        (h.inActiveTide ? 1 + TIDE_SPEED_BONUS : 1) * (h.slowTicksLeft > 0 ? 1 - h.slowPct : 1);
      const stepSpeed = (spec.speedPerSec / TICK_RATE) * speedMult;

      if (h.order === 'attack_move') {
        const target = this.findNearestEnemyInRange(h, spec.basic.reach, h.moveGoalX, h.moveGoalY);
        if (target) {
          if (this.tick >= h.nextAttackReadyTick) {
            this.startHeroAttackWindup(h, target);
          }
          h.vx = 0;
          h.vy = 0;
          continue;
        }
        this.moveHeroAlongWaypoints(h, stepSpeed, activeTideRect);
      } else if (h.order === 'move') {
        this.moveHeroAlongWaypoints(h, stepSpeed, activeTideRect);
      } else if (h.order === 'attack') {
        const target = h.targetId !== null ? this.findUnitById(h.targetId) : undefined;
        if (
          !target ||
          !target.alive ||
          (target.kind === 'structure' && target.locked) ||
          !this.canHeroSeeTarget(h, target)
        ) {
          h.order = 'idle';
          h.targetId = null;
          h.vx = 0;
          h.vy = 0;
          continue;
        }
        const d = dist(h.x, h.y, target.x, target.y);
        if (d <= spec.basic.reach) {
          h.vx = 0;
          h.vy = 0;
          h.waypoints = [];
          if (this.tick >= h.nextAttackReadyTick) {
            this.startHeroAttackWindup(h, target);
          }
        } else {
          // Chase target using reef-aware waypoints
          if (
            h.waypoints.length === 0 ||
            distSq(h.moveGoalX, h.moveGoalY, target.x, target.y) > 40 * 40
          ) {
            h.moveGoalX = target.x;
            h.moveGoalY = target.y;
            h.waypoints = computeWaypointsAroundReefs(
              h.x,
              h.y,
              target.x,
              target.y,
              h.radius,
              REEFS
            );
          }
          this.moveHeroAlongWaypoints(h, stepSpeed, activeTideRect, true);
        }
      } else {
        h.vx = 0;
        h.vy = 0;
      }

      // Check Dry Dock leave-ring immediately after movement
      if (h.dryDockZoneId !== null) {
        const zone = this.zones.find((z) => z.id === h.dryDockZoneId);
        if (!zone || distSq(h.x, h.y, zone.x, zone.y) > zone.radius * zone.radius) {
          this.zones = this.zones.filter((z) => z.id !== h.dryDockZoneId);
          h.dryDockZoneId = null;
          h.shield = 0;
        }
      }
    }
  }

  private flushQueuedMove(h: HeroEntity): void {
    if (!h.queuedMove) return;
    const gm = h.queuedMove;
    h.queuedMove = null;
    h.order = 'move';
    h.targetId = null;
    h.moveGoalX = gm.x;
    h.moveGoalY = gm.y;
    h.waypoints = computeWaypointsAroundReefs(h.x, h.y, gm.x, gm.y, h.radius, REEFS);
  }

  private moveHeroAlongWaypoints(
    h: HeroEntity,
    stepSpeed: number,
    activeTideRect: { x1: number; y1: number; x2: number; y2: number },
    keepOrder = false
  ): void {
    let remaining = stepSpeed;
    const startX = h.x;
    const startY = h.y;

    while (remaining > 1e-4 && h.waypoints.length > 0) {
      const wp = h.waypoints[0]!;
      const dx = wp.x - h.x;
      const dy = wp.y - h.y;
      const d = Math.hypot(dx, dy);
      if (d <= remaining) {
        const res = resolveCircleWallSlide(wp.x, wp.y, h.radius, REEFS);
        h.x = res.x;
        h.y = res.y;
        remaining -= d;
        h.waypoints.shift();
      } else {
        const ux = dx / d;
        const uy = dy / d;
        h.facingX = ux;
        h.facingY = uy;
        const res = resolveCircleWallSlide(h.x + ux * remaining, h.y + uy * remaining, h.radius, REEFS);
        h.x = res.x;
        h.y = res.y;
        remaining = 0;
      }
    }

    h.x = quantize(h.x);
    h.y = quantize(h.y);
    h.vx = quantize(h.x - startX);
    h.vy = quantize(h.y - startY);
    h.inActiveTide = pointInRect(h.x, h.y, activeTideRect);

    if (!keepOrder && h.waypoints.length === 0) {
      h.order = 'idle';
    }
  }

  private releaseHeroBasic(hero: HeroEntity, target: AnyUnit, startTick: number, events: SimEvent[]): void {
    const spec = HERO_SPECS[hero.hero];
    const rawDamage = spec.basic.damage + hero.upgrades * SCRAP_DAMAGE_PER_UPGRADE;
    hero.nextAttackReadyTick = startTick + spec.basic.periodTicks;

    if (pointInRect(hero.x, hero.y, MIST_PATCH)) {
      hero.revealTicksLeft = Math.max(hero.revealTicksLeft, MIST_ATTACK_REVEAL_TICKS);
    }

    events.push({
      type: 'basic_hit',
      tick: this.tick,
      sourceId: hero.id,
      team: hero.team,
      targetId: target.id,
      x: target.x,
      y: target.y,
      ranged: spec.basic.ranged
    });

    if (spec.basic.ranged) {
      this.spawnHomingProjectile({
        team: hero.team,
        sourceId: hero.id,
        x: hero.x,
        y: hero.y,
        speedPerTick: spec.basic.boltSpeedPerSec / TICK_RATE,
        radius: 8,
        damage: rawDamage,
        targetId: target.id,
        isHeroBasic: true,
        isTowerShot: false
      });
    } else {
      this.applyDamage(hero.id, hero.team, target, rawDamage, false, false, events);
    }
  }

  private releaseHeroQ(hero: HeroEntity, dirX: number, dirY: number, events: SimEvent[]): void {
    if (hero.hero === 'brin') {
      // Rivet Line: 300 x 100 forward rectangle, hits enemy units only (not structures)
      const hitList: Array<HeroEntity | MinionEntity> = [];
      for (const h of this.heroes) {
        if (h.alive && h.team !== hero.team) {
          if (circleVsObb(h.x, h.y, h.radius, hero.x, hero.y, dirX, dirY, BRIN_Q.length, BRIN_Q.halfWidth)) {
            hitList.push(h);
          }
        }
      }
      for (const m of this.minions) {
        if (m.alive && m.team !== hero.team) {
          if (circleVsObb(m.x, m.y, m.radius, hero.x, hero.y, dirX, dirY, BRIN_Q.length, BRIN_Q.halfWidth)) {
            hitList.push(m);
          }
        }
      }
      hitList.sort((a, b) => a.id - b.id);
      for (const t of hitList) {
        this.applyDamage(hero.id, hero.team, t, BRIN_Q.damage, true, false, events);
        if (t.alive) {
          t.slowPct = Math.max(t.slowPct, BRIN_Q.slowPct);
          t.slowTicksLeft = Math.max(t.slowTicksLeft, BRIN_Q.slowTicks);
        }
      }
    } else {
      // Sela Q: Sounding probe
      const speedPerTick = SELA_Q.speedPerSec / TICK_RATE;
      this.projectiles.push({
        id: this.allocId(),
        kind: 'probe',
        team: hero.team,
        sourceId: hero.id,
        x: hero.x,
        y: hero.y,
        prevX: hero.x,
        prevY: hero.y,
        vx: dirX * speedPerTick,
        vy: dirY * speedPerTick,
        speedPerTick,
        radius: SELA_Q.radius,
        damage: SELA_Q.damage,
        targetId: null,
        distanceTraveled: 0,
        maxRange: SELA_Q.range,
        isHeroBasic: false,
        isTowerShot: false,
        isAbility: true,
        alive: true
      });
    }
  }

  private findNearestEnemyInRange(
    hero: HeroEntity,
    reach: number,
    refX: number,
    refY: number
  ): AnyUnit | null {
    let best: AnyUnit | null = null;
    let bestDist = Infinity;

    const consider = (u: AnyUnit) => {
      if (!u.alive || u.team === hero.team) return;
      if (u.kind === 'structure' && u.locked) return;
      if (!this.canHeroSeeTarget(hero, u)) return;
      if (dist(hero.x, hero.y, u.x, u.y) > reach) return;
      const cd = dist(refX, refY, u.x, u.y);
      if (cd < bestDist || (cd === bestDist && best && u.id < best.id)) {
        best = u;
        bestDist = cd;
      }
    };

    for (const h of this.heroes) consider(h);
    for (const m of this.minions) consider(m);
    for (const s of this.structures) consider(s);
    return best;
  }

  private updateMinionsMovementAndAttacks(events: SimEvent[]): void {
    // Sort by ID for deterministic evaluation
    const activeMinions = this.minions.filter((m) => m.alive).sort((a, b) => a.id - b.id);

    for (const m of activeMinions) {
      if (!m.alive) continue;
      const dir = m.team === 'west' ? 1 : -1;

      // Priority: enemy minions > enemy heroes > unlocked enemy structures in reach
      const target = this.pickMinionTarget(m);
      if (target) {
        m.targetId = target.id;
        m.pendingAttack = m.pendingAttack ?? null;
        if (m.pendingAttack && m.pendingAttack.targetId !== target.id) {
          m.pendingAttack = null;
        }
        if (m.pendingAttack) {
          if (this.tick >= m.pendingAttack.releaseTick) {
            if (target.alive && dist(m.x, m.y, target.x, target.y) <= m.reach) {
              m.nextAttackReadyTick = m.pendingAttack.startTick + MINION_PERIOD_TICKS;
              if (m.minionKind === 'ranged') {
                this.spawnHomingProjectile({
                  team: m.team,
                  sourceId: m.id,
                  x: m.x,
                  y: m.y,
                  speedPerTick: MINION_BOLT_SPEED_PER_SEC / TICK_RATE,
                  radius: 6,
                  damage: m.damage,
                  targetId: target.id,
                  isHeroBasic: false,
                  isTowerShot: false
                });
              } else {
                this.applyDamage(m.id, m.team, target, m.damage, false, false, events);
              }
            }
            m.pendingAttack = null;
          }
        } else if (this.tick >= m.nextAttackReadyTick) {
          m.pendingAttack = {
            targetId: target.id,
            startTick: this.tick,
            releaseTick: this.tick + MINION_WINDUP_TICKS
          };
        }
      } else {
        m.targetId = null;
        m.pendingAttack = null;
        const slowMult = m.slowTicksLeft > 0 ? 1 - m.slowPct : 1;
        m.x = quantize(clamp(m.x + dir * MINION_MOVE_PER_TICK * slowMult, m.radius, WORLD_WIDTH - m.radius));
        m.facingX = dir;
        m.facingY = 0;
      }
    }
  }

  private pickMinionTarget(m: MinionEntity): AnyUnit | null {
    const r2 = m.reach * m.reach;

    // 1. Opposing minions
    let bestMinion: MinionEntity | null = null;
    let bestD2 = Infinity;
    for (const o of this.minions) {
      if (!o.alive || o.team === m.team) continue;
      const d2 = distSq(m.x, m.y, o.x, o.y);
      if (d2 <= r2 && (d2 < bestD2 || (d2 === bestD2 && bestMinion && o.id < bestMinion.id))) {
        bestMinion = o;
        bestD2 = d2;
      }
    }
    if (bestMinion) return bestMinion;

    // 2. Opposing heroes (not concealed in mist)
    for (const h of this.heroes) {
      if (!h.alive || h.team === m.team) continue;
      if (this.isConcealedFrom(h, m.team)) continue;
      if (distSq(m.x, m.y, h.x, h.y) <= r2) return h;
    }

    // 3. Unlocked opposing structures
    for (const s of this.structures) {
      if (!s.alive || s.team === m.team || s.locked) continue;
      if (distSq(m.x, m.y, s.x, s.y) <= r2) return s;
    }
    return null;
  }

  private updateTowers(events: SimEvent[]): void {
    for (const s of this.structures) {
      if (!s.alive || s.structureKind !== 'tower') continue;
      const r2 = s.range * s.range;

      let target: AnyUnit | null = null;
      // Aggro override: enemy hero that damaged defending hero within range
      if (s.aggroHeroId !== null) {
        const ag = this.heroes.find((h) => h.id === s.aggroHeroId);
        if (ag && ag.alive && distSq(s.x, s.y, ag.x, ag.y) <= r2) {
          target = ag;
        } else {
          s.aggroHeroId = null;
        }
      }

      // Otherwise nearest enemy minion, then nearest enemy hero
      if (!target) {
        let bestD2 = Infinity;
        for (const m of this.minions) {
          if (!m.alive || m.team === s.team) continue;
          const d2 = distSq(s.x, s.y, m.x, m.y);
          if (d2 <= r2 && (d2 < bestD2 || (d2 === bestD2 && target && m.id < target.id))) {
            target = m;
            bestD2 = d2;
          }
        }
      }
      if (!target) {
        let bestD2 = Infinity;
        for (const h of this.heroes) {
          if (!h.alive || h.team === s.team) continue;
          if (this.isConcealedFrom(h, s.team)) continue;
          const d2 = distSq(s.x, s.y, h.x, h.y);
          if (d2 <= r2 && d2 < bestD2) {
            target = h;
            bestD2 = d2;
          }
        }
      }

      s.targetId = target ? target.id : null;
      if (target && this.tick >= s.nextShotTick) {
        s.nextShotTick = this.tick + TOWER_PERIOD_TICKS;
        this.spawnHomingProjectile({
          team: s.team,
          sourceId: s.id,
          x: s.x,
          y: s.y,
          speedPerTick: TOWER_BOLT_SPEED_PER_SEC / TICK_RATE,
          radius: 10,
          damage: TOWER_DAMAGE,
          targetId: target.id,
          isHeroBasic: false,
          isTowerShot: true
        });
      }
    }
  }

  private spawnHomingProjectile(opts: {
    team: Team;
    sourceId: number;
    x: number;
    y: number;
    speedPerTick: number;
    radius: number;
    damage: number;
    targetId: number;
    isHeroBasic: boolean;
    isTowerShot: boolean;
  }): void {
    this.projectiles.push({
      id: this.allocId(),
      kind: 'homing',
      team: opts.team,
      sourceId: opts.sourceId,
      x: opts.x,
      y: opts.y,
      prevX: opts.x,
      prevY: opts.y,
      vx: 0,
      vy: 0,
      speedPerTick: opts.speedPerTick,
      radius: opts.radius,
      damage: opts.damage,
      targetId: opts.targetId,
      distanceTraveled: 0,
      maxRange: 99999,
      isHeroBasic: opts.isHeroBasic,
      isTowerShot: opts.isTowerShot,
      isAbility: false,
      alive: true
    });
  }

  private updateProjectiles(events: SimEvent[]): void {
    this.projectiles.sort((a, b) => a.id - b.id);

    for (const p of this.projectiles) {
      if (!p.alive) continue;
      p.prevX = p.x;
      p.prevY = p.y;

      if (p.kind === 'homing') {
        const target = p.targetId !== null ? this.findUnitById(p.targetId) : undefined;
        if (!target || !target.alive) {
          p.alive = false;
          continue;
        }
        const dx = target.x - p.x;
        const dy = target.y - p.y;
        const d = Math.hypot(dx, dy);
        const moveDist = Math.min(d, p.speedPerTick);
        const nx = d > 1e-6 ? p.x + (dx / d) * moveDist : target.x;
        const ny = d > 1e-6 ? p.y + (dy / d) * moveDist : target.y;
        p.vx = nx - p.x;
        p.vy = ny - p.y;

        // Check reef collision first (terrain stops bolts; terrain wins ties)
        let hitReefT: number | null = null;
        for (const r of REEFS) {
          const t = segmentVsRect(p.x, p.y, nx, ny, expandRect(r, p.radius));
          if (t !== null && (hitReefT === null || t < hitReefT)) {
            hitReefT = t;
          }
        }
        const hitTargetT = segmentVsCircle(p.x, p.y, nx, ny, target.x, target.y, target.radius + p.radius);

        if (hitReefT !== null && (hitTargetT === null || hitReefT <= hitTargetT)) {
          // Only hero bolts are blocked by reefs (tower & minion bolts are unobstructed along lane)
          if (p.isHeroBasic) {
            p.alive = false;
            continue;
          }
        }

        p.x = quantize(nx);
        p.y = quantize(ny);
        if (hitTargetT !== null || dist(p.x, p.y, target.x, target.y) <= target.radius + p.radius) {
          p.alive = false;
          this.applyDamage(p.sourceId, p.team, target, p.damage, p.isAbility, p.isTowerShot, events);
        }
      } else {
        // Linear probe (Sela Q): sweep against expanded reefs and enemy units (not structures)
        const remain = p.maxRange - p.distanceTraveled;
        const step = Math.min(p.speedPerTick, remain);
        const len = Math.hypot(p.vx, p.vy) || 1;
        const dirX = p.vx / len;
        const dirY = p.vy / len;
        const nx = p.x + dirX * step;
        const ny = p.y + dirY * step;

        let earliestReefT: number | null = null;
        for (const r of REEFS) {
          const t = segmentVsRect(p.x, p.y, nx, ny, expandRect(r, p.radius));
          if (t !== null && (earliestReefT === null || t < earliestReefT)) {
            earliestReefT = t;
          }
        }

        let hitUnit: HeroEntity | MinionEntity | null = null;
        let earliestUnitT: number | null = null;

        const testUnit = (u: HeroEntity | MinionEntity) => {
          if (!u.alive || u.team === p.team) return;
          const t = segmentVsCircle(p.x, p.y, nx, ny, u.x, u.y, u.radius + p.radius);
          if (t === null) return;
          if (
            earliestUnitT === null ||
            t < earliestUnitT ||
            (t === earliestUnitT && hitUnit && u.id < hitUnit.id)
          ) {
            earliestUnitT = t;
            hitUnit = u;
          }
        };
        for (const h of this.heroes) testUnit(h);
        for (const m of this.minions) testUnit(m);

        // Terrain wins ties!
        if (earliestReefT !== null && (earliestUnitT === null || earliestReefT <= earliestUnitT)) {
          p.x = quantize(p.x + dirX * step * earliestReefT);
          p.y = quantize(p.y + dirY * step * earliestReefT);
          p.alive = false;
          // Refund half base cooldown (90 ticks) exactly once
          const owner = this.heroes.find((h) => h.id === p.sourceId);
          if (owner) {
            owner.qCooldown = Math.max(0, owner.qCooldown - SELA_Q.reefRefundTicks);
            events.push({
              type: 'reef_refund',
              tick: this.tick,
              heroId: owner.id,
              team: owner.team,
              x: p.x,
              y: p.y,
              refundTicks: SELA_Q.reefRefundTicks
            });
          }
        } else if (hitUnit && earliestUnitT !== null) {
          p.x = quantize(p.x + dirX * step * earliestUnitT);
          p.y = quantize(p.y + dirY * step * earliestUnitT);
          p.alive = false;
          this.applyDamage(p.sourceId, p.team, hitUnit, p.damage, true, false, events);
        } else {
          p.x = quantize(nx);
          p.y = quantize(ny);
          p.distanceTraveled += step;
          if (p.distanceTraveled >= p.maxRange - 1e-4) {
            p.alive = false;
          }
        }
      }
    }

    this.projectiles = this.projectiles.filter((p) => p.alive);
  }

  private applyDamage(
    sourceId: number,
    sourceTeam: Team,
    target: AnyUnit,
    raw: number,
    isAbility: boolean,
    isTower: boolean,
    events: SimEvent[]
  ): void {
    if (!target.alive) return;
    if (target.kind === 'structure' && target.locked) return;

    let effectiveRaw = raw;
    if (target.kind === 'structure') {
      if (target.backdoorProtected) {
        effectiveRaw = raw * STRUCTURE_BACKDOOR_MULT;
      }
    }

    const armor = target.kind === 'hero' ? target.armor : 0;
    const finalDamage = computePhysicalDamage(effectiveRaw, armor);
    if (finalDamage <= 0) return;

    let remaining = finalDamage;
    let absorbed = 0;

    if (target.kind === 'hero' && target.shield > 0) {
      absorbed = Math.min(target.shield, remaining);
      target.shield -= absorbed;
      remaining -= absorbed;
    }

    target.hp = Math.max(0, target.hp - remaining);

    // Track hero damage dealt & reveal attacker if inside mist
    const attackerHero = this.heroes.find((h) => h.id === sourceId);
    if (attackerHero) {
      attackerHero.damageDealt += finalDamage;
      if (pointInRect(attackerHero.x, attackerHero.y, MIST_PATCH)) {
        attackerHero.revealTicksLeft = Math.max(attackerHero.revealTicksLeft, MIST_ATTACK_REVEAL_TICKS);
      }
    }

    events.push({
      type: 'damage',
      tick: this.tick,
      sourceId,
      sourceTeam,
      targetId: target.id,
      targetTeam: target.team,
      amount: remaining,
      absorbed,
      x: target.x,
      y: target.y,
      isAbility,
      isTower
    });

    // Tower champion-aggro trigger: enemy hero damages defending hero while both in tower range
    if (attackerHero && target.kind === 'hero' && attackerHero.team !== target.team) {
      const defTower = this.getStructure(target.team, 'tower');
      if (
        defTower.alive &&
        distSq(defTower.x, defTower.y, attackerHero.x, attackerHero.y) <= defTower.range * defTower.range &&
        distSq(defTower.x, defTower.y, target.x, target.y) <= defTower.range * defTower.range
      ) {
        const wasSame = defTower.aggroHeroId === attackerHero.id;
        defTower.aggroHeroId = attackerHero.id;
        defTower.aggroExpiresTick = this.tick + TOWER_AGGRO_TICKS;
        if (!wasSame) {
          events.push({
            type: 'tower_aggro',
            tick: this.tick,
            towerId: defTower.id,
            towerTeam: defTower.team,
            targetHeroId: attackerHero.id
          });
        }
      }
    }

    if (target.hp <= 0) {
      this.handleKill(sourceId, sourceTeam, target, events);
    }
  }

  private handleKill(
    killerId: number,
    killerTeam: Team,
    victim: AnyUnit,
    events: SimEvent[]
  ): void {
    const rewardKey = `${victim.kind}:${victim.id}:${victim.kind === 'hero' ? victim.deaths : 0}`;
    if (this.rewardKeys.has(rewardKey)) return;
    this.rewardKeys.add(rewardKey);

    victim.alive = false;
    let scrapAwarded = 0;

    const killerHero = this.heroes.find((h) => h.id === killerId);

    if (victim.kind === 'hero') {
      victim.deaths++;
      victim.respawnTick = this.tick + HERO_RESPAWN_TICKS;
      victim.shield = 0;
      victim.slowPct = 0;
      victim.slowTicksLeft = 0;
      victim.order = 'idle';
      victim.waypoints = [];
      victim.targetId = null;
      victim.queuedMove = null;
      victim.pendingAttack = null;
      victim.pendingCast = null;
      victim.activeSlide = null;
      victim.vx = 0;
      victim.vy = 0;
      if (victim.dryDockZoneId !== null) {
        this.zones = this.zones.filter((z) => z.id !== victim.dryDockZoneId);
        victim.dryDockZoneId = null;
      }
      if (killerHero) {
        killerHero.kills++;
        scrapAwarded = SCRAP_PER_HERO;
        this.awardScrap(killerHero, scrapAwarded, events);
      }
    } else if (victim.kind === 'minion') {
      victim.pendingAttack = null;
      victim.targetId = null;
      if (killerHero) {
        killerHero.lastHits++;
        scrapAwarded = SCRAP_PER_MINION;
        this.awardScrap(killerHero, scrapAwarded, events);
      }
    } else if (victim.kind === 'structure') {
      victim.targetId = null;
      victim.aggroHeroId = null;
      if (victim.structureKind === 'tower') {
        const engine = this.getStructure(victim.team, 'engine');
        engine.locked = false;
        events.push({
          type: 'tower_destroyed',
          tick: this.tick,
          team: victim.team,
          x: victim.x,
          y: victim.y
        });
      }
    }

    events.push({
      type: 'kill',
      tick: this.tick,
      killerId,
      killerTeam,
      victimId: victim.id,
      victimKind: victim.kind,
      victimTeam: victim.team,
      scrapAwarded,
      x: victim.x,
      y: victim.y
    });
  }

  private awardScrap(hero: HeroEntity, amount: number, events: SimEvent[]): void {
    hero.scrap += amount;
    const targetUpgrades = Math.min(SCRAP_MAX_UPGRADES, Math.floor(hero.scrap / SCRAP_PER_UPGRADE));
    if (targetUpgrades > hero.upgrades) {
      hero.upgrades = targetUpgrades;
      events.push({
        type: 'scrap_upgrade',
        tick: this.tick,
        heroId: hero.id,
        team: hero.team,
        upgrades: hero.upgrades,
        bonusDamage: hero.upgrades * SCRAP_DAMAGE_PER_UPGRADE
      });
    }
  }

  private cleanupDeadAndCheckMatchEnd(events: SimEvent[]): void {
    // Remove dead minions immediately from targeting
    this.minions = this.minions.filter((m) => m.alive);

    // Check both engines after resolving the tick (simultaneous destruction = draw)
    const westEngineAlive = this.getStructure('west', 'engine').alive;
    const eastEngineAlive = this.getStructure('east', 'engine').alive;

    if (!westEngineAlive && !eastEngineAlive) {
      this.matchResult = 'draw';
    } else if (!eastEngineAlive) {
      this.matchResult = 'west_win';
    } else if (!westEngineAlive) {
      this.matchResult = 'east_win';
    }

    if (this.matchResult !== 'ongoing' && !this.matchEndedEmitted) {
      this.matchEndedEmitted = true;
      events.push({
        type: 'match_end',
        tick: this.tick,
        result: this.matchResult
      });
    }
  }

  /**
   * Produces a team-filtered snapshot strictly stripping concealed enemy positions,
   * target references, projectiles, and events before serialization.
   */
  public getTeamView(observer: Team | 'spectator'): TeamSnapshot {
    const tide = this.getTideState(this.tick);
    const concealedIds = new Set<number>();

    if (observer !== 'spectator') {
      for (const h of this.heroes) {
        if (h.alive && this.isConcealedFrom(h, observer)) concealedIds.add(h.id);
      }
      for (const m of this.minions) {
        if (m.alive && this.isConcealedFrom(m, observer)) concealedIds.add(m.id);
      }
    }

    const heroes: HeroView[] = [];
    for (const h of this.heroes) {
      if (concealedIds.has(h.id)) continue;
      const isEnemy = observer !== 'spectator' && h.team !== observer;
      heroes.push({
        id: h.id,
        slot: h.slot,
        team: h.team,
        hero: h.hero,
        isBot: h.isBot,
        x: h.x,
        y: h.y,
        facingX: h.facingX,
        facingY: h.facingY,
        radius: h.radius,
        hp: h.hp,
        maxHp: h.maxHp,
        armor: h.armor,
        shield: h.shield,
        alive: h.alive,
        respawnTick: h.respawnTick,
        kills: h.kills,
        deaths: h.deaths,
        lastHits: h.lastHits,
        scrap: h.scrap,
        upgrades: h.upgrades,
        qCooldown: isEnemy ? 0 : h.qCooldown,
        wCooldown: isEnemy ? 0 : h.wCooldown,
        slowTicksLeft: h.slowTicksLeft,
        inActiveTide: h.inActiveTide,
        concealed:
          observer !== 'spectator' && h.team === observer && pointInRect(h.x, h.y, MIST_PATCH) && h.revealTicksLeft <= 0,
        pendingCast: h.pendingCast ? { ...h.pendingCast } : null,
        pendingAttack: h.pendingAttack ? { ...h.pendingAttack } : null,
        sliding: h.activeSlide !== null,
        targetId: h.targetId !== null && !concealedIds.has(h.targetId) ? h.targetId : null
      });
    }

    const minions: MinionView[] = [];
    for (const m of this.minions) {
      if (concealedIds.has(m.id)) continue;
      minions.push({
        id: m.id,
        minionKind: m.minionKind,
        team: m.team,
        x: m.x,
        y: m.y,
        facingX: m.facingX,
        facingY: m.facingY,
        radius: m.radius,
        hp: m.hp,
        maxHp: m.maxHp,
        alive: m.alive,
        slowTicksLeft: m.slowTicksLeft,
        pendingAttackReleaseTick: m.pendingAttack ? m.pendingAttack.releaseTick : null
      });
    }

    const structures: StructureView[] = this.structures.map((s) => ({
      id: s.id,
      structureKind: s.structureKind,
      team: s.team,
      x: s.x,
      y: s.y,
      radius: s.radius,
      hp: s.hp,
      maxHp: s.maxHp,
      alive: s.alive,
      locked: s.locked,
      range: s.range,
      targetId: s.targetId !== null && !concealedIds.has(s.targetId) ? s.targetId : null,
      aggroHeroId: s.aggroHeroId !== null && !concealedIds.has(s.aggroHeroId) ? s.aggroHeroId : null,
      backdoorProtected: s.backdoorProtected
    }));

    const projectiles: ProjectileView[] = [];
    for (const p of this.projectiles) {
      if (observer !== 'spectator' && p.team !== observer) {
        if (concealedIds.has(p.sourceId) && pointInRect(p.x, p.y, MIST_PATCH)) continue;
      }
      projectiles.push({
        id: p.id,
        kind: p.kind,
        team: p.team,
        x: p.x,
        y: p.y,
        vx: p.vx,
        vy: p.vy,
        radius: p.radius,
        isTowerShot: p.isTowerShot
      });
    }

    const zones: ZoneView[] = this.zones
      .filter((z) => !concealedIds.has(z.ownerId))
      .map((z) => ({
        id: z.id,
        kind: z.kind,
        team: z.team,
        ownerId: z.ownerId,
        x: z.x,
        y: z.y,
        radius: z.radius,
        expiresTick: z.expiresTick
      }));

    // Filter events referencing concealed enemies
    const events: SimEvent[] = this.lastTickEvents.filter((ev) => {
      if (concealedIds.size === 0) return true;
      switch (ev.type) {
        case 'damage':
          return !concealedIds.has(ev.sourceId) && !concealedIds.has(ev.targetId);
        case 'basic_hit':
          return !concealedIds.has(ev.sourceId) && !concealedIds.has(ev.targetId);
        case 'kill':
          return !concealedIds.has(ev.killerId) && !concealedIds.has(ev.victimId);
        case 'scrap_upgrade':
        case 'ability_cast':
        case 'reef_refund':
        case 'tide_refund':
        case 'respawn':
          return !concealedIds.has(ev.heroId);
        case 'tower_aggro':
          return !concealedIds.has(ev.targetHeroId);
        default:
          return true;
      }
    });

    return {
      tick: this.tick,
      lastSeq: { ...this.lastSeq },
      activeTide: tide.activeTide,
      nextTide: tide.nextTide,
      tideTelegraph: tide.telegraph,
      tideSwitchInTicks: tide.switchInTicks,
      matchResult: this.matchResult,
      heroes,
      minions,
      structures,
      projectiles,
      zones,
      events
    };
  }

  /**
   * Canonical simulation hash for deterministic Node/Browser replay verification.
   * Includes cooldowns, pending attacks, combatRng state, and entity states.
   * Explicitly excludes bot decision state.
   */
  public computeCanonicalHash(): string {
    const h = new Hasher();
    h.str(RULES_VERSION);
    h.int(this.tick);
    h.str(this.matchResult);
    h.int(this.combatRng.state);

    const tide = this.getTideState(this.tick);
    h.str(tide.activeTide);

    for (const s of [...this.structures].sort((a, b) => a.id - b.id)) {
      h.int(s.id);
      h.int(s.hp);
      h.bool(s.alive);
      h.bool(s.locked);
      h.int(s.nextShotTick);
      h.int(s.aggroHeroId ?? -1);
      h.int(s.aggroExpiresTick);
    }

    for (const hero of [...this.heroes].sort((a, b) => a.id - b.id)) {
      h.int(hero.id);
      h.num(hero.x);
      h.num(hero.y);
      h.int(hero.hp);
      h.int(hero.shield);
      h.bool(hero.alive);
      h.int(hero.respawnTick);
      h.int(hero.kills);
      h.int(hero.deaths);
      h.int(hero.lastHits);
      h.int(hero.scrap);
      h.int(hero.upgrades);
      h.int(hero.qCooldown);
      h.int(hero.wCooldown);
      h.int(hero.nextAttackReadyTick);
      h.int(hero.slowTicksLeft);
      h.int(hero.healAccum);
      h.int(hero.revealTicksLeft);
      h.str(hero.order);
      h.int(hero.targetId ?? -1);
      if (hero.pendingAttack) {
        h.byte(1);
        h.int(hero.pendingAttack.targetId);
        h.int(hero.pendingAttack.startTick);
        h.int(hero.pendingAttack.releaseTick);
      } else {
        h.byte(0);
      }
      if (hero.pendingCast) {
        h.byte(1);
        h.str(hero.pendingCast.ability);
        h.int(hero.pendingCast.releaseTick);
        h.num(hero.pendingCast.dirX);
        h.num(hero.pendingCast.dirY);
      } else {
        h.byte(0);
      }
      if (hero.activeSlide) {
        h.byte(1);
        h.int(hero.activeSlide.ticksLeft);
        h.bool(hero.activeSlide.crossedActiveTide);
      } else {
        h.byte(0);
      }
    }

    for (const m of [...this.minions].sort((a, b) => a.id - b.id)) {
      h.int(m.id);
      h.num(m.x);
      h.num(m.y);
      h.int(m.hp);
      h.bool(m.alive);
      h.int(m.nextAttackReadyTick);
      h.int(m.slowTicksLeft);
    }

    for (const p of [...this.projectiles].sort((a, b) => a.id - b.id)) {
      h.int(p.id);
      h.num(p.x);
      h.num(p.y);
      h.bool(p.alive);
      h.num(p.distanceTraveled);
    }

    for (const z of [...this.zones].sort((a, b) => a.id - b.id)) {
      h.int(z.id);
      h.num(z.x);
      h.num(z.y);
      h.int(z.expiresTick);
    }

    return h.hex();
  }

  public exportReplay(): ReplayData {
    return {
      rulesVersion: RULES_VERSION,
      seed: this.seed,
      slots: [
        { ...this.slots[0] },
        { ...this.slots[1] }
      ],
      commands: this.replayCommands.map((c) => ({ ...c })),
      checkpoints: this.replayCheckpoints.map((cp) => ({ ...cp })),
      finalTick: Math.max(0, this.tick - 1),
      finalHash: this.computeCanonicalHash(),
      result: this.matchResult
    };
  }
}

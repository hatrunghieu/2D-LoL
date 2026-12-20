import { CHAMPION_SPECS } from './champions.js';
import {
  applyTenacity,
  BACKDOOR_GRACE_TICKS,
  BARON_BUFF_TICKS,
  BARON_FIRST_TICK,
  BARON_RECALL_TICKS,
  BARON_RESPAWN_TICKS,
  BLUE_FOUNTAIN,
  BUFF_DURATION_TICKS,
  CAMP_FIRST_TICK,
  CAMP_RESPAWN_TICKS,
  CHAMPION_BY_ROLE,
  computeCooldownTicks,
  computeEffectiveMoveSpeed,
  computeEffectiveResist,
  computeMitigatedDamage,
  computeStatAtLevel,
  DRAGON_FIRST_TICK,
  DRAGON_RESPAWN_TICKS,
  FOUNTAIN_HEAL_PCT_PER_SEC,
  FOUNTAIN_RADIUS,
  FOUNTAIN_SHOP_RADIUS,
  getTeamFountain,
  GOLD_REWARDS,
  HERO_RADIUS,
  INHIB_RADIUS,
  INHIB_RESPAWN_TICKS,
  LEVEL_XP,
  NEXUS_RADIUS,
  oppositeTeam,
  PASSIVE_GOLD_PER_SEC,
  quantize,
  RECALL_TICKS,
  RED_FOUNTAIN,
  respawnTicksForLevel,
  ROLE_BY_CHAMPION,
  STARTING_GOLD,
  STRUCTURE_HP,
  SUMMONER_SPELLS,
  TICK_RATE,
  TURRET_AGGRO_TICKS,
  TURRET_BASE_DAMAGE,
  TURRET_BOLT_SPEED,
  TURRET_PERIOD_TICKS,
  TURRET_RADIUS,
  TURRET_RANGE,
  VISION_RADIUS,
  WARD_COOLDOWN_TICKS,
  WARD_DURATION_TICKS,
  WARD_PLACE_RANGE,
  WAVE_FIRST_TICK,
  WAVE_INTERVAL_TICKS,
  WORLD_SIZE,
  XP_RANGE,
  XP_REWARDS,
  type ChampionId,
  type Lane,
  type Role,
  type SlotId,
  type SummonerSpellId,
  type Team
} from './constants.js';
import {
  circleVsObb,
  clamp,
  dist,
  distSq,
  segmentVsCircle
} from './geometry.js';
import { ITEM_BY_ID } from './items.js';
import {
  findRiftPath,
  getBushIdAt,
  isPointVisibleToSources,
  JUNGLE_CAMPS,
  LANE_WAYPOINTS,
  resolveTerrainWallSlide,
  resolveWallBlink,
  resolveWallDash,
  resolveWallWard,
  RIFT_STRUCTURES,
  segmentHitsTerrainWall
} from './riftMap.js';
import { SeededRng } from './rng.js';
import type {
  AbilityKey,
  CCState,
  ChampionEntity,
  ChampionView,
  ComputedStats,
  JungleMonsterEntity,
  MatchResult,
  MinionEntity,
  MinionKind,
  MinionView,
  MonsterView,
  PendingBeam,
  PingNotice,
  PlayerCommand,
  ProjectileEntity,
  ProjectileView,
  RiftSnapshot,
  ScheduledCommand,
  SimEvent,
  SlotConfig,
  StructureEntity,
  StructureView,
  VisionSource,
  WardEntity,
  WardView,
  ZoneEntity,
  ZoneView
} from './types.js';
import { RiftBotAI } from './botAI.js';

type AnyUnit = ChampionEntity | MinionEntity | StructureEntity | JungleMonsterEntity;

function emptyCC(): CCState {
  return {
    stunTicks: 0,
    rootTicks: 0,
    silenceTicks: 0,
    slowPct: 0,
    slowTicks: 0,
    charmTicks: 0,
    charmSourceId: null,
    airborneTicks: 0
  };
}

export function createDefault5v5Slots(
  playerTeam: Team = 'blue',
  playerChamp: ChampionId = 'ahri',
  humanSlot: SlotId | null = 0,
  spellD?: SummonerSpellId,
  spellF?: SummonerSpellId
): SlotConfig[] {
  const roles: Role[] = ['top', 'jungle', 'mid', 'adc', 'support'];
  const slots: SlotConfig[] = [];
  for (const team of ['blue', 'red'] as const) {
    for (let i = 0; i < roles.length; i++) {
      const role = roles[i]!;
      const slotId = (team === 'blue' ? 0 : 5) + i;
      const isHuman = humanSlot !== null && slotId === humanSlot;
      const champion = team === playerTeam && role === ROLE_BY_CHAMPION[playerChamp] ? playerChamp : CHAMPION_BY_ROLE[role];
      const spec = CHAMPION_SPECS[champion];
      let d: SummonerSpellId = isHuman && spellD ? spellD : spec.defaultD;
      let f: SummonerSpellId = isHuman && spellF ? spellF : spec.defaultF;
      if (d === f) f = d === 'flash' ? 'ignite' : 'flash';
      slots.push({
        team,
        role,
        champion,
        isBot: !isHuman,
        spellD: d,
        spellF: f,
        playerName: isHuman ? 'Player' : `${spec.name} Bot`
      });
    }
  }
  return slots;
}

export interface RiftSimOptions {
  seed: number;
  slots?: SlotConfig[];
  disableBots?: boolean;
  disableWaves?: boolean;
  disableJungle?: boolean;
  practiceMode?: boolean;
}

export class RiftSimulation {
  public tick = 0;
  public readonly seed: number;
  public readonly slots: SlotConfig[];
  public readonly rng: SeededRng;
  public matchResult: MatchResult = 'ongoing';

  public champions: ChampionEntity[] = [];
  public minions: MinionEntity[] = [];
  public structures: StructureEntity[] = [];
  public monsters: JungleMonsterEntity[] = [];
  public wards: WardEntity[] = [];
  public projectiles: ProjectileEntity[] = [];
  public zones: ZoneEntity[] = [];
  public pings: PingNotice[] = [];
  public pendingBeams: PendingBeam[] = [];

  public blueKills = 0;
  public redKills = 0;
  public blueDragons = 0;
  public redDragons = 0;
  public blueBaronTicks = 0;
  public redBaronTicks = 0;
  public firstBloodClaimed = false;

  public lastSeq: Record<number, number> = {};
  public lastTickEvents: SimEvent[] = [];
  public bots: Map<SlotId, RiftBotAI> = new Map();
  public readonly practiceMode: boolean;

  private nextId = 1;
  private pendingCommands: ScheduledCommand[] = [];
  private disableBots: boolean;
  private disableWaves: boolean;
  private disableJungle: boolean;
  private waveNumber = 0;

  constructor(opts: RiftSimOptions) {
    this.seed = opts.seed | 0;
    this.slots = (opts.slots ?? createDefault5v5Slots()).map((s) => ({ ...s }));
    this.rng = new SeededRng(this.seed);
    this.disableBots = opts.disableBots ?? false;
    this.disableWaves = opts.disableWaves ?? false;
    this.disableJungle = opts.disableJungle ?? false;
    this.practiceMode = opts.practiceMode ?? false;

    for (let i = 0; i < this.slots.length; i++) this.lastSeq[i] = -1;
    this.initWorld();
  }

  private allocId(): number {
    return this.nextId++;
  }

  private initWorld(): void {
    // 1. Structures (22 turrets, 6 inhibitors, 2 nexuses)
    for (const s of RIFT_STRUCTURES) {
      const hp =
        s.kind === 'nexus'
          ? STRUCTURE_HP.nexus
          : s.kind === 'inhibitor'
            ? STRUCTURE_HP.inhibitor
            : STRUCTURE_HP[s.tier!];
      const radius =
        s.kind === 'nexus' ? NEXUS_RADIUS : s.kind === 'inhibitor' ? INHIB_RADIUS : TURRET_RADIUS;
      this.structures.push({
        id: this.allocId(),
        kind: 'structure',
        structureKind: s.kind,
        tier: s.tier,
        team: s.team,
        lane: s.lane,
        x: s.x,
        y: s.y,
        radius,
        hp,
        maxHp: hp,
        alive: true,
        invulnerable: s.kind !== 'turret' || s.tier !== 'outer',
        respawnTick: 0,
        range: s.kind === 'turret' ? TURRET_RANGE : 0,
        nextShotTick: 0,
        targetId: null,
        aggroChampId: null,
        aggroExpiresTick: 0,
        consecutiveChampHits: 0,
        lastMinionNearbyTick: -9999,
        markedByEzrealWOwnerId: null,
        markedByEzrealWTicks: 0
      });
    }

    // 2. Jungle camps (initially dormant until spawn tick)
    if (!this.disableJungle) {
      for (const c of JUNGLE_CAMPS) {
        const spawnTick =
          c.campKind === 'dragon'
            ? DRAGON_FIRST_TICK
            : c.campKind === 'baron'
              ? BARON_FIRST_TICK
              : CAMP_FIRST_TICK;
        this.monsters.push({
          id: this.allocId(),
          kind: 'monster',
          campId: c.campId,
          campKind: c.campKind,
          teamSide: c.teamSide,
          homeX: c.x,
          homeY: c.y,
          x: c.x,
          y: c.y,
          facingX: 0,
          facingY: 1,
          radius: c.radius,
          hp: c.maxHp,
          maxHp: c.maxHp,
          damage: c.damage,
          armor: c.armor,
          alive: false,
          respawnTick: spawnTick,
          aggroTargetId: null,
          nextAttackReadyTick: 0,
          cc: emptyCC(),
          markedByLeeQOwnerId: null,
          markedByLeeQTicks: 0,
          markedByEzrealWOwnerId: null,
          markedByEzrealWTicks: 0,
          markedByLuxPOwnerId: null,
          markedByLuxPTicks: 0
        });
      }
    }

    // 3. Champions (10 slots: 0..4 Blue, 5..9 Red)
    const offsets = [
      { dx: -110, dy: -110 },
      { dx: 0, dy: -120 },
      { dx: 110, dy: -110 },
      { dx: -110, dy: 90 },
      { dx: 110, dy: 90 }
    ];
    for (let slot = 0; slot < this.slots.length; slot++) {
      const cfg = this.slots[slot]!;
      const spec = CHAMPION_SPECS[cfg.champion];
      const f = getTeamFountain(cfg.team);
      const off = offsets[slot % 5]!;
      const pos = resolveTerrainWallSlide(f.x + off.dx, f.y + off.dy, HERO_RADIUS);
      const stats = this.computeStats(cfg.champion, 1, [null, null, null, null, null, null], cfg.team, 0, 0, 0);

      const champ: ChampionEntity = {
        id: this.allocId(),
        kind: 'champion',
        slot,
        team: cfg.team,
        role: cfg.role,
        champion: cfg.champion,
        isBot: cfg.isBot,
        playerName: cfg.playerName ?? spec.name,
        x: pos.x,
        y: pos.y,
        facingX: cfg.team === 'blue' ? 0.707 : -0.707,
        facingY: cfg.team === 'blue' ? -0.707 : 0.707,
        radius: HERO_RADIUS,
        level: 1,
        xp: 0,
        skillPoints: 1,
        ranks: { q: 0, w: 0, e: 0, r: 0 },
        hp: stats.maxHp,
        maxHp: stats.maxHp,
        resource: stats.maxResource,
        maxResource: stats.maxResource,
        resourceType: spec.resourceType,
        shield: 0,
        shieldTicks: 0,
        stats,
        alive: true,
        respawnTick: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        cs: 0,
        gold: STARTING_GOLD,
        items: [null, null, null, null, null, null],
        spellD: cfg.spellD,
        spellF: cfg.spellF,
        cd: { q: 0, w: 0, e: 0, r: 0, d: 0, f: 0, ward: 0 },
        nextAttackReadyTick: 0,
        pendingAttack: null,
        activeDash: null,
        cc: emptyCC(),
        recallEndTick: null,
        order: 'idle',
        waypoints: [],
        targetId: null,
        moveGoalX: pos.x,
        moveGoalY: pos.y,
        revealTicksLeft: 0,
        lastDamagedByChampTick: -9999,
        lastDamagers: [],
        multiKillCount: 0,
        lastKillTick: -9999,
        killStreak: 0,
        deathStreak: 0,
        blueBuffTicks: 0,
        redBuffTicks: 0,
        baronBuffTicks: 0,
        igniteTicks: 0,
        igniteSourceId: null,
        igniteDps: 0,
        redBurnTicks: 0,
        redBurnSourceId: null,
        redBurnDps: 0,
        healMsTicks: 0,
        exhaustTicks: 0,
        ghostTicks: 0,
        armorShredPct: 0,
        armorShredTicks: 0,
        garenQBuffTicks: 0,
        garenQMsTicks: 0,
        garenWTicks: 0,
        garenESpinTicks: 0,
        garenETickAccum: 0,
        leeFlurryStacks: 0,
        leeQMarkTargetId: null,
        leeQMarkTicks: 0,
        leeWOmniTicks: 0,
        ahriPassiveCount: 0,
        ahriWMsTicks: 0,
        ahriRCharges: 0,
        ahriRWindowTicks: 0,
        ezrealPassiveStacks: 0,
        ezrealPassiveTicks: 0,
        ezrealWMarkTargetId: null,
        luxEMarkActiveZoneId: null,
        markedByLeeQOwnerId: null,
        markedByLeeQTicks: 0,
        markedByEzrealWOwnerId: null,
        markedByEzrealWTicks: 0,
        markedByLuxPOwnerId: null,
        markedByLuxPTicks: 0
      };
      this.champions.push(champ);
      if (cfg.isBot) {
        this.enableBotForSlot(slot);
      }
    }

    this.recomputeInvulnerability();
  }

  public enableBotForSlot(slot: SlotId): void {
    const ch = this.champions.find((c) => c.slot === slot);
    if (!ch) return;
    ch.isBot = true;
    const cfg = this.slots[slot];
    if (cfg) cfg.isBot = true;
    if (!this.bots.has(slot)) {
      this.bots.set(slot, new RiftBotAI(slot, ch.team, ch.role, ch.champion, this.rng.nextInt(10)));
    }
  }

  public getChampionBySlot(slot: SlotId): ChampionEntity {
    const ch = this.champions.find((c) => c.slot === slot);
    if (!ch) throw new Error(`Missing champion for slot ${slot}`);
    return ch;
  }

  public queueCommand(cmd: PlayerCommand, assignedTick: number = this.tick): void {
    this.pendingCommands.push({ ...cmd, tick: Math.max(this.tick, assignedTick) });
  }

  // A disconnect is a host action. It must not acknowledge or consume player input.
  public cancelSlotInput(slot: SlotId): void {
    this.pendingCommands = this.pendingCommands.filter((cmd) => cmd.slot !== slot);
    this.stopOrders(this.getChampionBySlot(slot));
  }

  private stopOrders(ch: ChampionEntity): void {
    ch.recallEndTick = null;
    ch.order = 'idle';
    ch.waypoints = [];
    ch.targetId = null;
    ch.pendingAttack = null;
  }

  private findUnit(id: number): AnyUnit | undefined {
    for (const c of this.champions) if (c.id === id) return c;
    for (const m of this.minions) if (m.id === id) return m;
    for (const s of this.structures) if (s.id === id) return s;
    for (const mo of this.monsters) if (mo.id === id) return mo;
    return undefined;
  }

  public computeStats(
    champion: ChampionId,
    level: number,
    items: (string | null)[],
    team: Team,
    baronTicks: number,
    ezrealPassiveStacks: number,
    leeFlurryStacks: number
  ): ComputedStats {
    const spec = CHAMPION_SPECS[champion];
    const dragons = team === 'blue' ? this.blueDragons : this.redDragons;
    const dragonMult = 1 + dragons * 0.06;

    let maxHp = computeStatAtLevel(spec.baseHp, spec.hpPerLevel, level);
    let maxResource = computeStatAtLevel(spec.baseResource, spec.resourcePerLevel, level);
    let ad = computeStatAtLevel(spec.baseAd, spec.adPerLevel, level);
    let ap = 0;
    let armor = computeStatAtLevel(spec.baseArmor, spec.armorPerLevel, level);
    let mr = computeStatAtLevel(spec.baseMr, spec.mrPerLevel, level);
    let bonusAs = computeStatAtLevel(0, spec.asPerLevel, level);
    let moveSpeed = spec.moveSpeed;
    let abilityHaste = dragons * 5;
    let critChance = 0;
    let lifeSteal = 0;
    let tenacityRem = 1;
    let armorPenRem = 1;
    let magicPenRem = 1;
    let magicPenFlat = 0;
    let critDamage = 1.75;

    for (const id of items) {
      if (!id) continue;
      if (id === 'infinity_edge') critDamage = 2.1;
      const item = ITEM_BY_ID[id];
      if (!item) continue;
      const st = item.stats;
      if (st.hp) maxHp += st.hp;
      if (st.mana && spec.resourceType === 'mana') maxResource += st.mana;
      if (st.ad) ad += st.ad;
      if (st.ap) ap += st.ap;
      if (st.armor) armor += st.armor;
      if (st.mr) mr += st.mr;
      if (st.attackSpeed) bonusAs += st.attackSpeed;
      if (st.moveSpeed) moveSpeed += st.moveSpeed;
      if (st.abilityHaste) abilityHaste += st.abilityHaste;
      if (st.critChance) critChance += st.critChance;
      if (st.lifeSteal) lifeSteal += st.lifeSteal;
      if (st.tenacity) tenacityRem *= 1 - st.tenacity;
      if (st.armorPenPct) armorPenRem *= 1 - st.armorPenPct;
      if (st.magicPenPct) magicPenRem *= 1 - st.magicPenPct;
      if (st.magicPenFlat) magicPenFlat += st.magicPenFlat;
    }

    if (baronTicks > 0) {
      ad += 32;
      ap += 48;
    }
    if (ezrealPassiveStacks > 0) bonusAs += ezrealPassiveStacks * 0.1;
    if (leeFlurryStacks > 0) bonusAs += 0.4;

    return {
      maxHp: Math.round(maxHp),
      maxResource: Math.round(maxResource),
      ad: Math.round(ad * dragonMult),
      ap: Math.round(ap * dragonMult),
      armor: Math.round(armor * (1 + dragons * 0.05)),
      mr: Math.round(mr * (1 + dragons * 0.05)),
      attackSpeed: Math.min(2.5, spec.baseAs * (1 + bonusAs)),
      moveSpeed: Math.round(moveSpeed * (1 + dragons * 0.03)),
      abilityHaste,
      critChance: Math.min(1, critChance),
      lifeSteal: Math.min(0.4, lifeSteal),
      tenacity: Math.min(0.75, 1 - tenacityRem),
      armorPenPct: Math.min(0.75, 1 - armorPenRem),
      magicPenFlat,
      magicPenPct: Math.min(0.75, 1 - magicPenRem),
      critDamage
    };
  }

  private healChampion(ch: ChampionEntity, rawAmount: number, events?: SimEvent[], emitEvent = false): number {
    if (!ch.alive || rawAmount <= 0) return 0;
    const amt = Math.round(rawAmount * (ch.igniteTicks > 0 ? 0.6 : 1));
    if (amt <= 0) return 0;
    const prev = ch.hp;
    ch.hp = Math.min(ch.maxHp, ch.hp + amt);
    const actual = ch.hp - prev;
    if (emitEvent && events && actual > 0) {
      events.push({ type: 'heal', tick: this.tick, targetId: ch.id, amount: actual, x: ch.x, y: ch.y });
    }
    return actual;
  }

  private applyTimedCC(
    target: AnyUnit,
    kind: 'stun' | 'root' | 'silence' | 'charm' | 'slow',
    baseTicks: number,
    extra?: { sourceId?: number; slowPct?: number }
  ): void {
    if (target.kind === 'structure') return;
    const ticks = target.kind === 'champion' ? applyTenacity(baseTicks, target.stats.tenacity) : baseTicks;
    if (kind === 'stun') target.cc.stunTicks = Math.max(target.cc.stunTicks, ticks);
    else if (kind === 'root') target.cc.rootTicks = Math.max(target.cc.rootTicks, ticks);
    else if (kind === 'silence') target.cc.silenceTicks = Math.max(target.cc.silenceTicks, ticks);
    else if (kind === 'charm') {
      target.cc.charmTicks = Math.max(target.cc.charmTicks, ticks);
      if (extra?.sourceId !== undefined) target.cc.charmSourceId = extra.sourceId;
    } else if (kind === 'slow') {
      target.cc.slowPct = Math.max(target.cc.slowPct, extra?.slowPct ?? 0.3);
      target.cc.slowTicks = Math.max(target.cc.slowTicks, ticks);
    }
  }

  public refreshChampionStats(ch: ChampionEntity): void {
    const prevMaxHp = ch.maxHp;
    const prevMaxRes = ch.maxResource;
    ch.stats = this.computeStats(
      ch.champion,
      ch.level,
      ch.items,
      ch.team,
      ch.baronBuffTicks,
      ch.ezrealPassiveStacks,
      ch.leeFlurryStacks
    );
    ch.maxHp = ch.stats.maxHp;
    ch.maxResource = ch.stats.maxResource;
    if (ch.alive) {
      if (ch.maxHp > prevMaxHp) ch.hp = Math.min(ch.maxHp, ch.hp + (ch.maxHp - prevMaxHp));
      else ch.hp = Math.min(ch.maxHp, ch.hp);
      if (ch.maxResource > prevMaxRes) ch.resource = Math.min(ch.maxResource, ch.resource + (ch.maxResource - prevMaxRes));
      else ch.resource = Math.min(ch.maxResource, ch.resource);
    }
  }

  private recomputeInvulnerability(): void {
    for (const team of ['blue', 'red'] as const) {
      const lanes: Lane[] = ['top', 'mid', 'bot'];
      let anyInhibDown = false;
      for (const lane of lanes) {
        const outer = this.structures.find((s) => s.team === team && s.lane === lane && s.tier === 'outer');
        const inner = this.structures.find((s) => s.team === team && s.lane === lane && s.tier === 'inner');
        const inhibT = this.structures.find((s) => s.team === team && s.lane === lane && s.tier === 'inhib_turret');
        const inhib = this.structures.find((s) => s.team === team && s.lane === lane && s.structureKind === 'inhibitor');

        if (outer) outer.invulnerable = false;
        if (inner) inner.invulnerable = Boolean(outer?.alive);
        if (inhibT) inhibT.invulnerable = Boolean(inner?.alive);
        if (inhib) {
          inhib.invulnerable = Boolean(inhibT?.alive);
          if (!inhib.alive) anyInhibDown = true;
        }
      }

      const nexusTurrets = this.structures.filter((s) => s.team === team && s.tier === 'nexus_turret');
      const anyNexusTurretAlive = nexusTurrets.some((t) => t.alive);
      for (const nt of nexusTurrets) nt.invulnerable = !anyInhibDown;

      const nexus = this.structures.find((s) => s.team === team && s.structureKind === 'nexus');
      if (nexus) nexus.invulnerable = anyNexusTurretAlive;
    }
  }

  public step(): SimEvent[] {
    if (this.matchResult !== 'ongoing') {
      this.lastTickEvents = [];
      return [];
    }

    const events: SimEvent[] = [];

    // 1. Update global buffs, passive gold, timers, spawns, fountain, CC
    if (this.blueBaronTicks > 0) this.blueBaronTicks--;
    if (this.redBaronTicks > 0) this.redBaronTicks--;

    if (this.tick > 0 && this.tick % TICK_RATE === 0) {
      for (const ch of this.champions) {
        ch.gold += PASSIVE_GOLD_PER_SEC;
      }
    }

    this.updateChampionTimersAndPassives(events);
    this.updateStructuresTimers();
    this.updateMonsterSpawnsAndTimers(events);

    // Minion waves
    if (!this.disableWaves && this.tick >= WAVE_FIRST_TICK && (this.tick - WAVE_FIRST_TICK) % WAVE_INTERVAL_TICKS === 0) {
      this.spawnAllWaves();
    }

    // Expire wards, zones, pings
    this.wards = this.wards.filter((w) => w.alive && this.tick < w.expiresTick);
    this.pings = this.pings.filter((p) => this.tick < p.expiresTick);

    this.zones = this.zones.filter((z) => {
      if (this.tick < z.expiresTick) return true;
      if (z.kind === 'lux_e') {
        this.detonateLuxE(z, events);
      }
      return false;
    });

    // Fire pending beams (Lux R / Ezreal R)
    this.processPendingBeams(events);

    // 2. Collect bot + player commands
    if (!this.disableBots) {
      for (const ch of this.champions) {
        if (!ch.isBot) continue;
        const bot = this.bots.get(ch.slot);
        if (!bot) continue;
        if (bot.shouldThink(this.tick)) {
          const snap = this.getTeamSnapshot(ch.team, false);
          const cmds = bot.decide(snap, this.tick);
          for (const c of cmds) this.pendingCommands.push({ ...c, tick: this.tick });
        }
      }
    }

    const due: ScheduledCommand[] = [];
    const future: ScheduledCommand[] = [];
    for (const c of this.pendingCommands) {
      if (c.tick <= this.tick) due.push(c);
      else future.push(c);
    }
    this.pendingCommands = future;
    due.sort((a, b) => a.tick - b.tick || a.slot - b.slot || a.seq - b.seq);

    for (const cmd of due) {
      const prev = this.lastSeq[cmd.slot] ?? -1;
      if (cmd.seq <= prev) continue;
      this.lastSeq[cmd.slot] = cmd.seq;
      this.applyCommand(cmd, events);
    }

    // 3. Move & act
    this.updateChampions(events);
    this.updateMinions(events);
    this.updateTurrets(events);
    this.updateMonsters(events);
    this.updateProjectiles(events);
    this.cleanupAndCheckEnd(events);

    this.lastTickEvents = events;
    this.tick++;
    return events;
  }

  private tickCC(cc: CCState): void {
    if (cc.stunTicks > 0) cc.stunTicks--;
    if (cc.rootTicks > 0) cc.rootTicks--;
    if (cc.silenceTicks > 0) cc.silenceTicks--;
    if (cc.airborneTicks > 0) cc.airborneTicks--;
    if (cc.charmTicks > 0) {
      cc.charmTicks--;
      if (cc.charmTicks === 0) cc.charmSourceId = null;
    }
    if (cc.slowTicks > 0) {
      cc.slowTicks--;
      if (cc.slowTicks === 0) cc.slowPct = 0;
    }
  }

  private updateChampionTimersAndPassives(events: SimEvent[]): void {
    for (const ch of this.champions) {
      for (const k of ['q', 'w', 'e', 'r', 'd', 'f', 'ward'] as const) {
        if (ch.cd[k] > 0) ch.cd[k]--;
      }

      if (!ch.alive) {
        if (this.tick >= ch.respawnTick) {
          const f = getTeamFountain(ch.team);
          const pos = resolveTerrainWallSlide(f.x + (ch.slot % 5 - 2) * 40, f.y, ch.radius);
          ch.alive = true;
          ch.x = pos.x;
          ch.y = pos.y;
          ch.hp = ch.maxHp;
          ch.resource = ch.maxResource;
          ch.shield = 0;
          ch.cc = emptyCC();
          ch.order = 'idle';
          ch.waypoints = [];
          ch.pendingAttack = null;
          ch.activeDash = null;
          ch.recallEndTick = null;
        }
        continue;
      }

      this.tickCC(ch.cc);
      if (ch.revealTicksLeft > 0) ch.revealTicksLeft--;
      if (ch.shieldTicks > 0) {
        ch.shieldTicks--;
        if (ch.shieldTicks === 0) ch.shield = 0;
      }
      if (ch.blueBuffTicks > 0) ch.blueBuffTicks--;
      if (ch.redBuffTicks > 0) ch.redBuffTicks--;
      if (ch.baronBuffTicks > 0) {
        ch.baronBuffTicks--;
        if (ch.baronBuffTicks === 0) this.refreshChampionStats(ch);
      }
      if (ch.armorShredTicks > 0) {
        ch.armorShredTicks--;
        if (ch.armorShredTicks === 0) ch.armorShredPct = 0;
      }
      if (ch.garenQBuffTicks > 0) ch.garenQBuffTicks--;
      if (ch.garenQMsTicks > 0) ch.garenQMsTicks--;
      if (ch.garenWTicks > 0) ch.garenWTicks--;
      if (ch.leeWOmniTicks > 0) ch.leeWOmniTicks--;
      if (ch.leeQMarkTicks > 0) {
        ch.leeQMarkTicks--;
        if (ch.leeQMarkTicks === 0) ch.leeQMarkTargetId = null;
      }
      if (ch.ahriWMsTicks > 0) ch.ahriWMsTicks--;
      if (ch.ahriRWindowTicks > 0) {
        ch.ahriRWindowTicks--;
        if (ch.ahriRWindowTicks === 0) ch.ahriRCharges = 0;
      }
      if (ch.ezrealPassiveTicks > 0) {
        ch.ezrealPassiveTicks--;
        if (ch.ezrealPassiveTicks === 0) {
          ch.ezrealPassiveStacks = 0;
          this.refreshChampionStats(ch);
        }
      }
      if (ch.markedByLeeQTicks > 0) {
        ch.markedByLeeQTicks--;
        if (ch.markedByLeeQTicks === 0) ch.markedByLeeQOwnerId = null;
      }
      if (ch.markedByEzrealWTicks > 0) {
        ch.markedByEzrealWTicks--;
        if (ch.markedByEzrealWTicks === 0) ch.markedByEzrealWOwnerId = null;
      }
      if (ch.markedByLuxPTicks > 0) {
        ch.markedByLuxPTicks--;
        if (ch.markedByLuxPTicks === 0) ch.markedByLuxPOwnerId = null;
      }

      // Garen passive: Perseverance (+3% max HP/s after 6s out of combat)
      if (ch.champion === 'garen' && this.tick - ch.lastDamagedByChampTick > 6 * TICK_RATE && ch.hp < ch.maxHp) {
        if (this.tick % 15 === 0) {
          this.healChampion(ch, Math.round(ch.maxHp * 0.015));
        }
      }

      // Resource regen
      if (ch.resourceType === 'mana' && ch.resource < ch.maxResource) {
        const regen = ch.blueBuffTicks > 0 ? 1.8 : 0.35;
        ch.resource = Math.min(ch.maxResource, ch.resource + regen);
      } else if (ch.resourceType === 'energy' && ch.resource < ch.maxResource) {
        const regen = ch.blueBuffTicks > 0 ? 0.65 : 0.35;
        ch.resource = Math.min(ch.maxResource, ch.resource + regen);
      }

      // Ignite DoT
      if (ch.igniteTicks > 0) {
        ch.igniteTicks--;
        if (ch.igniteTicks % 30 === 0 && ch.igniteSourceId !== null) {
          const src = this.champions.find((x) => x.id === ch.igniteSourceId);
          this.applyDamage(ch.igniteSourceId, src?.team ?? oppositeTeam(ch.team), ch, ch.igniteDps, 'true', false, false, events);
        }
      }
      // Red Buff True-Damage Burn DoT
      if (ch.redBurnTicks > 0) {
        ch.redBurnTicks--;
        if (ch.redBurnTicks % 30 === 0 && ch.redBurnSourceId !== null) {
          const src = this.champions.find((x) => x.id === ch.redBurnSourceId);
          this.applyDamage(ch.redBurnSourceId, src?.team ?? oppositeTeam(ch.team), ch, ch.redBurnDps, 'true', false, false, events);
        }
      }
      if (ch.healMsTicks > 0) ch.healMsTicks--;
      if (ch.exhaustTicks > 0) ch.exhaustTicks--;
      if (ch.ghostTicks > 0) ch.ghostTicks--;

      // Fountain heal
      const f = getTeamFountain(ch.team);
      if (distSq(ch.x, ch.y, f.x, f.y) <= FOUNTAIN_RADIUS * FOUNTAIN_RADIUS) {
        if (this.tick % 10 === 0) {
          const heal = Math.round((ch.maxHp * FOUNTAIN_HEAL_PCT_PER_SEC) / 3);
          ch.hp = Math.min(ch.maxHp, ch.hp + heal);
          if (ch.maxResource > 0) ch.resource = Math.min(ch.maxResource, ch.resource + Math.round(ch.maxResource * 0.06));
        }
      }

      // Recall completion
      if (ch.recallEndTick !== null && this.tick >= ch.recallEndTick) {
        ch.recallEndTick = null;
        ch.x = f.x;
        ch.y = f.y;
        ch.order = 'idle';
        ch.waypoints = [];
        ch.pendingAttack = null;
      }

      // Garen E spin damage ticks (every 10 ticks = 0.33s)
      if (ch.champion === 'garen' && ch.garenESpinTicks > 0) {
        ch.garenESpinTicks--;
        ch.garenETickAccum++;
        if (ch.garenETickAccum >= 10) {
          ch.garenETickAccum = 0;
          const rank = Math.max(1, ch.ranks.e);
          const raw = 12 + rank * 8 + ch.stats.ad * 0.32;
          const hitAny = (u: AnyUnit) => {
            if (!u.alive || (u.kind !== 'monster' && u.team === ch.team) || u.kind === 'structure') return;
            if (dist(ch.x, ch.y, u.x, u.y) <= 210 + u.radius) {
              this.applyDamage(ch.id, ch.team, u, raw, 'physical', true, false, events);
              if (u.kind === 'champion' && u.alive) {
                u.armorShredPct = Math.min(0.25, u.armorShredPct + 0.04);
                u.armorShredTicks = 120;
              }
            }
          };
          for (const e of this.champions) hitAny(e);
          for (const m of this.minions) hitAny(m);
          for (const mo of this.monsters) if (mo.alive) hitAny(mo);
        }
      }
    }
  }

  private updateStructuresTimers(): void {
    let changed = false;
    for (const s of this.structures) {
      if (s.markedByEzrealWTicks > 0) {
        s.markedByEzrealWTicks--;
        if (s.markedByEzrealWTicks === 0) s.markedByEzrealWOwnerId = null;
      }
      if (!s.alive && s.structureKind === 'inhibitor' && this.tick >= s.respawnTick) {
        s.alive = true;
        s.hp = s.maxHp;
        changed = true;
      }
      if (s.alive && s.aggroChampId !== null && this.tick >= s.aggroExpiresTick) {
        s.aggroChampId = null;
      }
    }
    if (changed) this.recomputeInvulnerability();
  }

  private updateMonsterSpawnsAndTimers(_events: SimEvent[]): void {
    for (const mo of this.monsters) {
      if (!mo.alive && this.tick >= mo.respawnTick) {
        mo.alive = true;
        mo.hp = mo.maxHp;
        mo.x = mo.homeX;
        mo.y = mo.homeY;
        mo.aggroTargetId = null;
        mo.cc = emptyCC();
      } else if (mo.alive) {
        this.tickCC(mo.cc);
        if (mo.markedByLeeQTicks > 0) {
          mo.markedByLeeQTicks--;
          if (mo.markedByLeeQTicks === 0) mo.markedByLeeQOwnerId = null;
        }
        if (mo.markedByEzrealWTicks > 0) {
          mo.markedByEzrealWTicks--;
          if (mo.markedByEzrealWTicks === 0) mo.markedByEzrealWOwnerId = null;
        }
        if (mo.markedByLuxPTicks > 0) {
          mo.markedByLuxPTicks--;
          if (mo.markedByLuxPTicks === 0) mo.markedByLuxPOwnerId = null;
        }
      }
    }
  }

  private spawnAllWaves(): void {
    this.waveNumber++;
    const hasCannon = this.waveNumber % 3 === 0;
    const lanes: Lane[] = ['top', 'mid', 'bot'];

    for (const team of ['blue', 'red'] as const) {
      const oppTeam = oppositeTeam(team);
      for (const lane of lanes) {
        const oppInhib = this.structures.find(
          (s) => s.team === oppTeam && s.lane === lane && s.structureKind === 'inhibitor'
        );
        const superSpawn = Boolean(oppInhib && !oppInhib.alive);
        const wps = LANE_WAYPOINTS[lane];
        const startPt = team === 'blue' ? wps[0]! : wps[wps.length - 1]!;
        const nextPt = team === 'blue' ? wps[1]! : wps[wps.length - 2]!;
        const dx = nextPt.x - startPt.x;
        const dy = nextPt.y - startPt.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;

        const roster: MinionKind[] = [];
        if (superSpawn) roster.push('super');
        roster.push('melee', 'melee', 'melee');
        if (hasCannon && !superSpawn) roster.push('cannon');
        roster.push('caster', 'caster', 'caster');

        for (let i = 0; i < roster.length; i++) {
          const kind = roster[i]!;
          const maxHp =
            kind === 'super' ? 1400 : kind === 'cannon' ? 680 : kind === 'melee' ? 420 : 260;
          const damage =
            kind === 'super' ? 90 : kind === 'cannon' ? 38 : kind === 'melee' ? 18 : 26;
          const reach = kind === 'caster' || kind === 'cannon' ? 310 : 120;
          const radius = kind === 'super' ? 24 : kind === 'cannon' ? 21 : 16;

          this.minions.push({
            id: this.allocId(),
            kind: 'minion',
            minionKind: kind,
            team,
            lane,
            waypointIndex: team === 'blue' ? 1 : wps.length - 2,
            x: startPt.x - ux * i * 44,
            y: startPt.y - uy * i * 44,
            facingX: ux,
            facingY: uy,
            radius,
            hp: maxHp,
            maxHp,
            damage,
            reach,
            armor: kind === 'super' ? 30 : 0,
            alive: true,
            targetId: null,
            nextAttackReadyTick: 0,
            pendingAttack: null,
            cc: emptyCC(),
            revealTicksLeft: 0,
            markedByLeeQOwnerId: null,
            markedByLeeQTicks: 0,
            markedByLuxPOwnerId: null,
            markedByLuxPTicks: 0
          });
        }
      }
    }
  }

  private processPendingBeams(events: SimEvent[]): void {
    const remaining: PendingBeam[] = [];
    for (const b of this.pendingBeams) {
      if (this.tick < b.fireTick) {
        remaining.push(b);
        continue;
      }
      if (b.kind === 'lux_r') {
        events.push({
          type: 'beam_fire',
          tick: this.tick,
          team: b.team,
          kind: 'lux_r',
          ox: b.ox,
          oy: b.oy,
          dirX: b.dirX,
          dirY: b.dirY,
          length: b.length,
          halfWidth: b.halfWidth
        });
        const owner = this.champions.find((c) => c.id === b.ownerId);
        const test = (u: AnyUnit) => {
          if (!u.alive || (u.kind !== 'monster' && u.team === b.team) || u.kind === 'structure') return;
          if (circleVsObb(u.x, u.y, u.radius, b.ox, b.oy, b.dirX, b.dirY, b.length, b.halfWidth)) {
            this.applyDamage(b.ownerId, b.team, u, b.damage, 'magic', true, false, events);
            // Lux R detonates & re-applies Illumination
            if (owner && owner.champion === 'lux' && u.alive) {
              if (u.markedByLuxPOwnerId === owner.id && u.markedByLuxPTicks > 0) {
                const pDmg = 30 + owner.level * 12 + owner.stats.ap * 0.25;
                this.applyDamage(owner.id, owner.team, u, pDmg, 'magic', true, false, events);
                events.push({ type: 'vfx', tick: this.tick, kind: 'lux_p_pop', x: u.x, y: u.y, team: b.team });
              }
              u.markedByLuxPOwnerId = owner.id;
              u.markedByLuxPTicks = 6 * TICK_RATE;
            }
          }
        };
        for (const c of this.champions) test(c);
        for (const m of this.minions) test(m);
        for (const mo of this.monsters) if (mo.alive) test(mo);
      } else {
        // Ezreal R: global piercing energy wave
        this.projectiles.push({
          id: this.allocId(),
          kind: 'ezreal_r',
          team: b.team,
          sourceId: b.ownerId,
          x: b.ox,
          y: b.oy,
          dirX: b.dirX,
          dirY: b.dirY,
          speedPerTick: 1700 / TICK_RATE,
          radius: b.halfWidth,
          damage: b.damage,
          damageType: 'magic',
          targetId: null,
          distanceTraveled: 0,
          maxRange: 9500,
          returning: false,
          hitIds: [],
          isAbility: true,
          alive: true
        });
      }
    }
    this.pendingBeams = remaining;
  }

  private applyCommand(cmd: ScheduledCommand, events: SimEvent[]): void {
    const ch = this.champions.find((c) => c.slot === cmd.slot);
    if (!ch) return;

    // Shop / level-up / ping allowed even while recalling or dead (buy only in fountain)
    if (cmd.intent === 'ping' && cmd.pingKind && cmd.x !== undefined && cmd.y !== undefined) {
      this.pings.push({
        id: this.allocId(),
        team: ch.team,
        kind: cmd.pingKind,
        x: clamp(cmd.x, 0, WORLD_SIZE),
        y: clamp(cmd.y, 0, WORLD_SIZE),
        expiresTick: this.tick + 120
      });
      events.push({ type: 'ping', tick: this.tick, team: ch.team, pingKind: cmd.pingKind, x: cmd.x, y: cmd.y });
      return;
    }

    if (cmd.intent === 'level_up' && cmd.ability) {
      this.tryLevelUpAbility(ch, cmd.ability);
      return;
    }

    if (cmd.intent === 'buy_item' && cmd.itemId) {
      this.tryBuyItem(ch, cmd.itemId, events);
      return;
    }

    if (cmd.intent === 'sell_item' && cmd.itemSlot !== undefined) {
      this.trySellItem(ch, cmd.itemSlot);
      return;
    }

    // Practice / Sandbox Mode commands (strictly disabled in normal/multiplayer matches)
    if (
      cmd.intent === 'practice_gold' ||
      cmd.intent === 'practice_level' ||
      cmd.intent === 'practice_refresh' ||
      cmd.intent === 'practice_dummy' ||
      cmd.intent === 'practice_toggle_minions' ||
      cmd.intent === 'practice_teleport'
    ) {
      if (!this.practiceMode) return;
      this.applyPracticeCommand(ch, cmd, events);
      return;
    }

    if (!ch.alive) return;

    const stunned = ch.cc.stunTicks > 0 || ch.cc.airborneTicks > 0 || ch.cc.charmTicks > 0;
    const rooted = ch.cc.rootTicks > 0;
    const silenced = ch.cc.silenceTicks > 0;

    if (cmd.intent === 'recall') {
      if (stunned) return;
      ch.order = 'idle';
      ch.waypoints = [];
      ch.pendingAttack = null;
      ch.recallEndTick = this.tick + (ch.baronBuffTicks > 0 ? BARON_RECALL_TICKS : RECALL_TICKS);
      return;
    }

    if (cmd.intent === 'ward') {
      if (stunned || ch.cd.ward > 0) return;
      const tx = cmd.x ?? ch.x + ch.facingX * 260;
      const ty = cmd.y ?? ch.y + ch.facingY * 260;
      const dx = tx - ch.x;
      const dy = ty - ch.y;
      const d = Math.hypot(dx, dy);
      const distUse = Math.min(d, WARD_PLACE_RANGE);
      const wx = d > 1 ? ch.x + (dx / d) * distUse : ch.x;
      const wy = d > 1 ? ch.y + (dy / d) * distUse : ch.y;
      const safe = resolveWallWard(ch.x, ch.y, wx, wy);
      ch.cd.ward = WARD_COOLDOWN_TICKS;
      this.wards.push({
        id: this.allocId(),
        kind: 'ward',
        team: ch.team,
        ownerId: ch.id,
        x: safe.x,
        y: safe.y,
        expiresTick: this.tick + WARD_DURATION_TICKS,
        alive: true
      });
      events.push({ type: 'cast', tick: this.tick, champId: ch.id, champion: ch.champion, team: ch.team, ability: 'ward', x: safe.x, y: safe.y });
      return;
    }

    if (cmd.intent === 'stop') {
      this.stopOrders(ch);
      return;
    }

    if (cmd.intent === 'move' || cmd.intent === 'attack_move') {
      if (stunned || rooted) return;
      ch.recallEndTick = null;
      const gx = clamp(cmd.x ?? ch.x, ch.radius, WORLD_SIZE - ch.radius);
      const gy = clamp(cmd.y ?? ch.y, ch.radius, WORLD_SIZE - ch.radius);
      ch.order = cmd.intent;
      ch.targetId = null;
      ch.moveGoalX = gx;
      ch.moveGoalY = gy;
      ch.pendingAttack = null;
      ch.waypoints = findRiftPath(ch.x, ch.y, gx, gy);
      return;
    }

    if (cmd.intent === 'attack' && cmd.targetId !== undefined) {
      if (stunned) return;
      const target = this.findUnit(cmd.targetId);
      if (!target || !target.alive || (target.kind !== 'monster' && target.team === ch.team)) return;
      if (target.kind === 'structure' && target.invulnerable) return;
      if (!this.canTarget(ch.team, target)) return;
      if (ch.order !== 'attack' || ch.targetId !== target.id) ch.waypoints = [];
      ch.recallEndTick = null;
      ch.order = 'attack';
      ch.targetId = target.id;
      return;
    }

    if (cmd.intent === 'cast_d' || cmd.intent === 'cast_f') {
      if (stunned || silenced) return;
      const isD = cmd.intent === 'cast_d';
      const spell = isD ? ch.spellD : ch.spellF;
      const cdKey = isD ? 'd' : 'f';
      if (ch.cd[cdKey] > 0) return;
      this.castSummonerSpell(ch, spell, cdKey, cmd, events);
      return;
    }

    if (
      cmd.intent === 'cast_q' ||
      cmd.intent === 'cast_w' ||
      cmd.intent === 'cast_e' ||
      cmd.intent === 'cast_r'
    ) {
      if (stunned || silenced) return;
      ch.recallEndTick = null;
      const key = cmd.intent.slice(-1) as AbilityKey;
      this.castChampionAbility(ch, key, cmd, events);
    }
  }

  private tryLevelUpAbility(ch: ChampionEntity, key: AbilityKey): void {
    if (ch.skillPoints <= 0) return;
    if (key === 'r') {
      const maxRank = ch.level >= 16 ? 3 : ch.level >= 11 ? 2 : ch.level >= 6 ? 1 : 0;
      if (ch.ranks.r >= maxRank) return;
    } else {
      const maxRank = Math.min(5, Math.ceil(ch.level / 2));
      if (ch.ranks[key] >= maxRank) return;
    }
    ch.ranks[key]++;
    ch.skillPoints--;
  }

  private tryBuyItem(ch: ChampionEntity, itemId: string, events: SimEvent[]): void {
    const f = getTeamFountain(ch.team);
    if (ch.alive && distSq(ch.x, ch.y, f.x, f.y) > FOUNTAIN_SHOP_RADIUS * FOUNTAIN_SHOP_RADIUS) return;
    const item = ITEM_BY_ID[itemId];
    if (!item || ch.gold < item.cost) return;

    if (item.consumableHeal) {
      if (ch.hp >= ch.maxHp) return;
      ch.gold -= item.cost;
      this.healChampion(ch, item.consumableHeal, events, true);
      return;
    }

    const emptyIdx = ch.items.indexOf(null);
    if (emptyIdx === -1) return;
    ch.gold -= item.cost;
    ch.items[emptyIdx] = item.id;
    this.refreshChampionStats(ch);
  }

  private trySellItem(ch: ChampionEntity, slotIdx: number): void {
    const f = getTeamFountain(ch.team);
    if (ch.alive && distSq(ch.x, ch.y, f.x, f.y) > FOUNTAIN_SHOP_RADIUS * FOUNTAIN_SHOP_RADIUS) return;
    const itemId = ch.items[slotIdx];
    if (!itemId) return;
    const item = ITEM_BY_ID[itemId];
    ch.items[slotIdx] = null;
    if (item) ch.gold += Math.round(item.cost * 0.7);
    this.refreshChampionStats(ch);
  }

  private applyPracticeCommand(ch: ChampionEntity, cmd: ScheduledCommand, events: SimEvent[]): void {
    switch (cmd.intent) {
      case 'practice_gold':
        ch.gold += 5000;
        events.push({ type: 'gold', tick: this.tick, champId: ch.id, amount: 5000, x: ch.x, y: ch.y });
        break;
      case 'practice_level':
        if (ch.level < 18) {
          const need = (LEVEL_XP[ch.level + 1] ?? ch.xp) - ch.xp;
          this.grantXp(ch, Math.max(1, need), events);
        }
        break;
      case 'practice_refresh':
        ch.cd = { q: 0, w: 0, e: 0, r: 0, d: 0, f: 0, ward: 0 };
        ch.hp = ch.maxHp;
        ch.resource = ch.maxResource;
        ch.shield = 0;
        ch.cc = emptyCC();
        ch.igniteTicks = 0;
        ch.exhaustTicks = 0;
        events.push({ type: 'heal', tick: this.tick, targetId: ch.id, amount: ch.maxHp, x: ch.x, y: ch.y });
        break;
      case 'practice_dummy': {
        const oppTeam = oppositeTeam(ch.team);
        const dummy =
          this.champions.find((c) => c.team === oppTeam && c.isBot && c.role === 'top') ??
          this.champions.find((c) => c.team === oppTeam && c.isBot);
        if (!dummy) break;
        const pos = resolveTerrainWallSlide(cmd.x ?? ch.x + 260, cmd.y ?? ch.y, dummy.radius);
        dummy.alive = true;
        dummy.x = quantize(pos.x);
        dummy.y = quantize(pos.y);
        dummy.maxHp = 10000;
        dummy.hp = 10000;
        dummy.shield = 0;
        dummy.stats = { ...dummy.stats, maxHp: 10000, armor: 50, mr: 50 };
        dummy.cc = emptyCC();
        dummy.order = 'idle';
        dummy.waypoints = [];
        dummy.pendingAttack = null;
        dummy.activeDash = null;
        dummy.targetId = null;
        dummy.playerName = 'Target Dummy';
        break;
      }
      case 'practice_toggle_minions':
        this.disableWaves = !this.disableWaves;
        if (this.disableWaves) this.minions = [];
        break;
      case 'practice_teleport': {
        const dest = resolveTerrainWallSlide(cmd.x ?? 4000, cmd.y ?? 4000, ch.radius);
        ch.x = quantize(dest.x);
        ch.y = quantize(dest.y);
        ch.waypoints = [];
        ch.pendingAttack = null;
        ch.recallEndTick = null;
        events.push({ type: 'vfx', tick: this.tick, kind: 'flash_blink', x: ch.x, y: ch.y, toX: dest.x, toY: dest.y, team: ch.team });
        break;
      }
    }
  }

  private castSummonerSpell(
    ch: ChampionEntity,
    spell: SummonerSpellId,
    cdKey: 'd' | 'f',
    cmd: ScheduledCommand,
    events: SimEvent[]
  ): void {
    const spec = SUMMONER_SPELLS[spell];
    if (spell === 'flash') {
      if (ch.cc.rootTicks > 0) return;
      const tx = cmd.x ?? ch.x + ch.facingX * spec.range;
      const ty = cmd.y ?? ch.y + ch.facingY * spec.range;
      const dx = tx - ch.x;
      const dy = ty - ch.y;
      const len = Math.hypot(dx, dy) || 1;
      const d = Math.min(len, spec.range);
      const oldX = ch.x;
      const oldY = ch.y;
      const dest = resolveWallBlink(ch.x, ch.y, ch.x + (dx / len) * d, ch.y + (dy / len) * d, ch.radius);
      ch.x = dest.x;
      ch.y = dest.y;
      ch.waypoints = [];
      ch.cd[cdKey] = spec.cooldownTicks;
      events.push({ type: 'vfx', tick: this.tick, kind: 'flash_blink', x: oldX, y: oldY, toX: dest.x, toY: dest.y, team: ch.team });
      events.push({ type: 'cast', tick: this.tick, champId: ch.id, champion: ch.champion, team: ch.team, ability: 'flash', x: dest.x, y: dest.y });
    } else if (spell === 'ignite') {
      const target = cmd.targetId ? this.findUnit(cmd.targetId) : this.findClosestEnemyChamp(ch, spec.range);
      if (!target || target.kind !== 'champion' || !target.alive || target.team === ch.team || !this.canTarget(ch.team, target)) return;
      if (dist(ch.x, ch.y, target.x, target.y) > spec.range) return;
      target.igniteTicks = SUMMONER_SPELLS.ignite.durationTicks;
      target.igniteSourceId = ch.id;
      target.igniteDps = 22 + ch.level * 5;
      ch.cd[cdKey] = spec.cooldownTicks;
      events.push({ type: 'vfx', tick: this.tick, kind: 'ignite_cast', x: target.x, y: target.y, team: ch.team });
      events.push({ type: 'cast', tick: this.tick, champId: ch.id, champion: ch.champion, team: ch.team, ability: 'ignite', x: target.x, y: target.y });
    } else if (spell === 'heal') {
      const baseHeal = 90 + ch.level * 18;
      const applyHeal = (u: ChampionEntity) => {
        this.healChampion(u, baseHeal, events, true);
        u.healMsTicks = SUMMONER_SPELLS.heal.msTicks;
        events.push({ type: 'vfx', tick: this.tick, kind: 'heal_burst', x: u.x, y: u.y, team: ch.team });
      };
      applyHeal(ch);
      const ally = this.champions
        .filter((a) => a.alive && a.team === ch.team && a.id !== ch.id && dist(ch.x, ch.y, a.x, a.y) <= spec.range)
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (ally) applyHeal(ally);
      ch.cd[cdKey] = spec.cooldownTicks;
      events.push({ type: 'cast', tick: this.tick, champId: ch.id, champion: ch.champion, team: ch.team, ability: 'heal', x: ch.x, y: ch.y });
    } else if (spell === 'exhaust') {
      const target = cmd.targetId ? this.findUnit(cmd.targetId) : this.findClosestEnemyChamp(ch, spec.range);
      if (!target || target.kind !== 'champion' || !target.alive || target.team === ch.team || !this.canTarget(ch.team, target)) return;
      if (dist(ch.x, ch.y, target.x, target.y) > spec.range) return;
      target.exhaustTicks = SUMMONER_SPELLS.exhaust.durationTicks;
      this.applyTimedCC(target, 'slow', SUMMONER_SPELLS.exhaust.durationTicks, { slowPct: 0.35 });
      ch.cd[cdKey] = spec.cooldownTicks;
      events.push({ type: 'vfx', tick: this.tick, kind: 'exhaust_cast', x: target.x, y: target.y, team: ch.team });
      events.push({ type: 'cast', tick: this.tick, champId: ch.id, champion: ch.champion, team: ch.team, ability: 'exhaust', x: target.x, y: target.y });
    } else if (spell === 'ghost') {
      ch.ghostTicks = SUMMONER_SPELLS.ghost.durationTicks;
      ch.cd[cdKey] = spec.cooldownTicks;
      events.push({ type: 'vfx', tick: this.tick, kind: 'ghost_cast', x: ch.x, y: ch.y, team: ch.team });
      events.push({ type: 'cast', tick: this.tick, champId: ch.id, champion: ch.champion, team: ch.team, ability: 'ghost', x: ch.x, y: ch.y });
    } else if (spell === 'smite') {
      // Target nearest monster or enemy cannon/super minion in range
      let best: JungleMonsterEntity | MinionEntity | null = null;
      let bestDist = spec.range;
      if (cmd.targetId !== undefined) {
        const t = this.findUnit(cmd.targetId);
        if (t && t.alive && (t.kind === 'monster' || (t.kind === 'minion' && t.team !== ch.team))) {
          if (dist(ch.x, ch.y, t.x, t.y) <= spec.range) best = t;
        }
      }
      if (!best) {
        for (const mo of this.monsters) {
          if (!mo.alive) continue;
          const d = dist(ch.x, ch.y, mo.x, mo.y);
          if (d <= bestDist) {
            best = mo;
            bestDist = d;
          }
        }
      }
      if (!best) return;
      ch.cd[cdKey] = spec.cooldownTicks;
      const dmg = 450 + ch.level * 35;
      this.applyDamage(ch.id, ch.team, best, dmg, 'true', true, false, events);
      this.healChampion(ch, 90 + Math.round(ch.maxHp * 0.08), events, true);
      events.push({ type: 'vfx', tick: this.tick, kind: 'smite_bolt', x: best.x, y: best.y, team: ch.team });
      events.push({ type: 'cast', tick: this.tick, champId: ch.id, champion: ch.champion, team: ch.team, ability: 'smite', x: best.x, y: best.y });
    }
  }

  private getAimDir(ch: ChampionEntity, tx?: number, ty?: number): { dx: number; dy: number } {
    if (tx === undefined || ty === undefined) return { dx: ch.facingX, dy: ch.facingY };
    const dx = tx - ch.x;
    const dy = ty - ch.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return { dx: ch.facingX, dy: ch.facingY };
    ch.facingX = dx / len;
    ch.facingY = dy / len;
    return { dx: dx / len, dy: dy / len };
  }

  private castChampionAbility(
    ch: ChampionEntity,
    key: AbilityKey,
    cmd: ScheduledCommand,
    events: SimEvent[]
  ): void {
    const spec = CHAMPION_SPECS[ch.champion];
    const rank = ch.ranks[key];
    if (rank <= 0) return;

    // Special zero-cost recasts!
    if (ch.champion === 'lee_sin' && key === 'q' && ch.leeQMarkTargetId !== null && ch.leeQMarkTicks > 0) {
      const t = this.findUnit(ch.leeQMarkTargetId);
      if (t && t.alive && dist(ch.x, ch.y, t.x, t.y) <= 1050 && ch.cc.rootTicks <= 0) {
        ch.leeQMarkTargetId = null;
        ch.leeQMarkTicks = 0;
        ch.leeFlurryStacks = 2;
        this.refreshChampionStats(ch);
        const dx = t.x - ch.x;
        const dy = t.y - ch.y;
        const d = Math.hypot(dx, dy) || 1;
        ch.activeDash = {
          targetX: t.x,
          targetY: t.y,
          dirX: dx / d,
          dirY: dy / d,
          speedPerTick: 1650 / TICK_RATE,
          ticksLeft: Math.max(1, Math.ceil(d / (1650 / TICK_RATE))),
          passesWalls: true,
          followTargetId: t.id,
          damageOnArrive: {
            targetId: t.id,
            raw: 50 + rank * 28 + ch.stats.ad * 0.9 + (t.maxHp - t.hp) * 0.08,
            type: 'physical'
          }
        };
        events.push({ type: 'vfx', tick: this.tick, kind: 'lee_q2_dash', x: ch.x, y: ch.y, toX: t.x, toY: t.y, team: ch.team });
        events.push({ type: 'cast', tick: this.tick, champId: ch.id, champion: ch.champion, team: ch.team, ability: 'q', x: t.x, y: t.y });
      }
      return;
    }

    if (ch.champion === 'ahri' && key === 'r' && ch.ahriRCharges > 0 && ch.ahriRWindowTicks > 0) {
      if (ch.cc.rootTicks > 0) return;
      this.performAhriRDash(ch, cmd.x, cmd.y, events);
      return;
    }

    if (ch.champion === 'lux' && key === 'e' && ch.luxEMarkActiveZoneId !== null) {
      const zIdx = this.zones.findIndex((z) => z.id === ch.luxEMarkActiveZoneId);
      if (zIdx !== -1) {
        const z = this.zones[zIdx]!;
        this.zones.splice(zIdx, 1);
        this.detonateLuxE(z, events);
        return;
      }
      ch.luxEMarkActiveZoneId = null;
    }

    // Normal cooldown & cost check
    if (ch.cd[key] > 0) return;
    const cost = spec.abilities[key].costs[rank - 1] ?? 0;
    if (ch.resourceType !== 'none' && ch.resource < cost) return;
    ch.resource -= cost;
    ch.cd[key] = computeCooldownTicks(spec.abilities[key].cooldowns[rank - 1] ?? 8, ch.stats.abilityHaste);

    const { dx, dy } = this.getAimDir(ch, cmd.x, cmd.y);

    // Champion-specific kits
    switch (ch.champion) {
      case 'garen': {
        if (key === 'q') {
          ch.cc.slowTicks = 0;
          ch.cc.slowPct = 0;
          ch.garenQBuffTicks = 135;
          ch.garenQMsTicks = 75;
        } else if (key === 'w') {
          ch.shield = Math.round(70 + rank * 25 + ch.maxHp * 0.14);
          ch.shieldTicks = 75;
          ch.garenWTicks = 75;
        } else if (key === 'e') {
          ch.garenESpinTicks = 90;
          ch.garenETickAccum = 9;
          this.zones.push({
            id: this.allocId(),
            kind: 'garen_e',
            team: ch.team,
            ownerId: ch.id,
            x: ch.x,
            y: ch.y,
            radius: 210,
            expiresTick: this.tick + 90
          });
        } else if (key === 'r') {
          const target = cmd.targetId ? this.findUnit(cmd.targetId) : this.findClosestEnemyChamp(ch, 420);
          if (!target || target.kind !== 'champion' || !target.alive || target.team === ch.team || !this.canTarget(ch.team, target) || dist(ch.x, ch.y, target.x, target.y) > 440) {
            ch.cd.r = 0;
            return;
          }
          const missing = target.maxHp - target.hp;
          const raw = 150 * rank + missing * (0.2 + rank * 0.05);
          events.push({ type: 'vfx', tick: this.tick, kind: 'garen_r_sword', x: target.x, y: target.y, team: ch.team });
          this.applyDamage(ch.id, ch.team, target, raw, 'true', true, false, events);
        }
        break;
      }

      case 'lee_sin': {
        ch.leeFlurryStacks = 2;
        this.refreshChampionStats(ch);
        if (key === 'q') {
          this.projectiles.push({
            id: this.allocId(),
            kind: 'lee_q',
            team: ch.team,
            sourceId: ch.id,
            x: ch.x,
            y: ch.y,
            dirX: dx,
            dirY: dy,
            speedPerTick: 1550 / TICK_RATE,
            radius: 24,
            damage: 50 + rank * 28 + ch.stats.ad * 0.9,
            damageType: 'physical',
            targetId: null,
            distanceTraveled: 0,
            maxRange: 850,
            returning: false,
            hitIds: [],
            isAbility: true,
            alive: true
          });
        } else if (key === 'w') {
          // Safeguard: dash to nearest ally/ward toward cursor (or self-shield)
          const tx = cmd.x ?? ch.x;
          const ty = cmd.y ?? ch.y;
          let destX = ch.x;
          let destY = ch.y;
          for (const ally of this.champions) {
            if (ally.id !== ch.id && ally.alive && ally.team === ch.team && dist(ally.x, ally.y, tx, ty) <= 130 && dist(ch.x, ch.y, ally.x, ally.y) <= 560) {
              destX = ally.x;
              destY = ally.y;
              ally.shield = Math.round(80 + rank * 35 + ch.stats.ap * 0.5);
              ally.shieldTicks = 90;
              break;
            }
          }
          for (const w of this.wards) {
            if (w.alive && w.team === ch.team && dist(w.x, w.y, tx, ty) <= 130 && dist(ch.x, ch.y, w.x, w.y) <= 560) {
              destX = w.x;
              destY = w.y;
              break;
            }
          }
          if ((destX !== ch.x || destY !== ch.y) && ch.cc.rootTicks <= 0) {
            const oldX = ch.x;
            const oldY = ch.y;
            const safe = resolveWallBlink(ch.x, ch.y, destX, destY, ch.radius);
            ch.x = safe.x;
            ch.y = safe.y;
            ch.waypoints = [];
            events.push({ type: 'vfx', tick: this.tick, kind: 'lee_w_dash', x: oldX, y: oldY, toX: safe.x, toY: safe.y, team: ch.team });
          }
          ch.shield = Math.round(80 + rank * 35 + ch.stats.ap * 0.5);
          ch.shieldTicks = 90;
          ch.leeWOmniTicks = 90;
        } else if (key === 'e') {
          events.push({ type: 'vfx', tick: this.tick, kind: 'lee_e_slam', x: ch.x, y: ch.y, radius: 275, team: ch.team });
          const dmg = 35 + rank * 35 + ch.stats.ad * 0.85;
          const hit = (u: AnyUnit) => {
            if (!u.alive || (u.kind !== 'monster' && u.team === ch.team) || u.kind === 'structure') return;
            if (dist(ch.x, ch.y, u.x, u.y) <= 275 + u.radius) {
              this.applyDamage(ch.id, ch.team, u, dmg, 'magic', true, false, events);
              this.applyTimedCC(u, 'slow', 75, { slowPct: 0.35 });
              if (u.kind === 'champion' || u.kind === 'minion') u.revealTicksLeft = 90;
            }
          };
          for (const c of this.champions) hit(c);
          for (const m of this.minions) hit(m);
          for (const mo of this.monsters) if (mo.alive) hit(mo);
        } else if (key === 'r') {
          const target = cmd.targetId ? this.findUnit(cmd.targetId) : this.findClosestEnemyChamp(ch, 350);
          if (!target || target.kind !== 'champion' || !target.alive || target.team === ch.team || !this.canTarget(ch.team, target) || dist(ch.x, ch.y, target.x, target.y) > 360) {
            ch.cd.r = 0;
            return;
          }
          const kx = target.x - ch.x;
          const ky = target.y - ch.y;
          const kd = Math.hypot(kx, ky);
          const ux = kd > 1e-2 ? kx / kd : ch.facingX;
          const uy = kd > 1e-2 ? ky / kd : ch.facingY;
          const raw = 175 * rank + ch.stats.ad * 1.4;
          const kick = resolveWallDash(target.x, target.y, target.x + ux * 650, target.y + uy * 650, target.radius);
          const kickDist = Math.hypot(kick.dest.x - target.x, kick.dest.y - target.y);
          events.push({ type: 'vfx', tick: this.tick, kind: 'lee_r_kick', x: target.x, y: target.y, dirX: ux, dirY: uy, team: ch.team });
          this.applyDamage(ch.id, ch.team, target, raw, 'physical', true, false, events);
          target.cc.airborneTicks = 26;
          target.activeDash = {
            targetX: kick.dest.x,
            targetY: kick.dest.y,
            dirX: kickDist > 1 ? (kick.dest.x - target.x) / kickDist : ux,
            dirY: kickDist > 1 ? (kick.dest.y - target.y) / kickDist : uy,
            speedPerTick: 1200 / TICK_RATE,
            ticksLeft: Math.max(1, Math.ceil(kickDist / (1200 / TICK_RATE))),
            passThroughDamage: true,
            passesWalls: kick.crossedWall,
            hitIds: [target.id]
          };
        }
        break;
      }

      case 'ahri': {
        if (key === 'q') {
          this.projectiles.push({
            id: this.allocId(),
            kind: 'ahri_q',
            team: ch.team,
            sourceId: ch.id,
            x: ch.x,
            y: ch.y,
            dirX: dx,
            dirY: dy,
            speedPerTick: 1280 / TICK_RATE,
            radius: 36,
            damage: 30 + rank * 25 + ch.stats.ap * 0.45,
            damageType: 'magic',
            targetId: null,
            distanceTraveled: 0,
            maxRange: 780,
            returning: false,
            hitIds: [],
            isAbility: true,
            alive: true
          });
        } else if (key === 'w') {
          ch.ahriWMsTicks = 60;
          events.push({ type: 'vfx', tick: this.tick, kind: 'ahri_w_cast', x: ch.x, y: ch.y, team: ch.team });
          const targets = this.findFoxFireTargets(ch, 560, 3);
          const boltDmg = 30 + rank * 22 + ch.stats.ap * 0.3;
          for (const t of targets) {
            this.spawnHoming(ch.id, ch.team, ch.x, ch.y, t.id, 1300 / TICK_RATE, 12, boltDmg, 'magic', true);
          }
        } else if (key === 'e') {
          this.projectiles.push({
            id: this.allocId(),
            kind: 'ahri_e',
            team: ch.team,
            sourceId: ch.id,
            x: ch.x,
            y: ch.y,
            dirX: dx,
            dirY: dy,
            speedPerTick: 1380 / TICK_RATE,
            radius: 26,
            damage: 65 + rank * 30 + ch.stats.ap * 0.6,
            damageType: 'magic',
            targetId: null,
            distanceTraveled: 0,
            maxRange: 820,
            returning: false,
            hitIds: [],
            isAbility: true,
            alive: true
          });
        } else if (key === 'r') {
          ch.ahriRCharges = 3;
          ch.ahriRWindowTicks = 300;
          this.performAhriRDash(ch, cmd.x, cmd.y, events);
        }
        break;
      }

      case 'ezreal': {
        if (key === 'q') {
          this.projectiles.push({
            id: this.allocId(),
            kind: 'ezreal_q',
            team: ch.team,
            sourceId: ch.id,
            x: ch.x,
            y: ch.y,
            dirX: dx,
            dirY: dy,
            speedPerTick: 1700 / TICK_RATE,
            radius: 24,
            damage: 25 + rank * 25 + ch.stats.ad * 1.25 + ch.stats.ap * 0.15,
            damageType: 'physical',
            targetId: null,
            distanceTraveled: 0,
            maxRange: 920,
            returning: false,
            hitIds: [],
            isAbility: true,
            alive: true
          });
        } else if (key === 'w') {
          this.projectiles.push({
            id: this.allocId(),
            kind: 'ezreal_w',
            team: ch.team,
            sourceId: ch.id,
            x: ch.x,
            y: ch.y,
            dirX: dx,
            dirY: dy,
            speedPerTick: 1450 / TICK_RATE,
            radius: 30,
            damage: 0,
            damageType: 'magic',
            targetId: null,
            distanceTraveled: 0,
            maxRange: 920,
            returning: false,
            hitIds: [],
            isAbility: true,
            alive: true
          });
        } else if (key === 'e') {
          if (ch.cc.rootTicks > 0) {
            ch.cd.e = 0;
            ch.resource += cost;
            return;
          }
          const oldX = ch.x;
          const oldY = ch.y;
          const dest = resolveWallBlink(ch.x, ch.y, ch.x + dx * 420, ch.y + dy * 420, ch.radius);
          ch.x = dest.x;
          ch.y = dest.y;
          ch.waypoints = [];
          events.push({ type: 'vfx', tick: this.tick, kind: 'ezreal_e_blink', x: oldX, y: oldY, toX: dest.x, toY: dest.y, team: ch.team });
          // Fire homing bolt prioritizing W-marked target
          let boltTarget: AnyUnit | null = null;
          for (const c of this.champions) {
            if (c.alive && c.team !== ch.team && c.markedByEzrealWOwnerId === ch.id && dist(ch.x, ch.y, c.x, c.y) <= 680) {
              boltTarget = c;
              break;
            }
          }
          if (!boltTarget) boltTarget = this.findClosestEnemyChamp(ch, 650);
          if (boltTarget) {
            this.spawnHoming(ch.id, ch.team, ch.x, ch.y, boltTarget.id, 1500 / TICK_RATE, 14, 65 + rank * 42 + ch.stats.ap * 0.75 + ch.stats.ad * 0.5, 'magic', true);
          }
        } else if (key === 'r') {
          const dmg = 260 + rank * 130 + ch.stats.ad * 1.0 + ch.stats.ap * 0.9;
          this.pendingBeams.push({
            ability: 'r',
            ownerId: ch.id,
            team: ch.team,
            ox: ch.x,
            oy: ch.y,
            dirX: dx,
            dirY: dy,
            length: 9500,
            halfWidth: 72,
            fireTick: this.tick + 24,
            damage: dmg,
            kind: 'ezreal_r'
          });
          this.zones.push({
            id: this.allocId(),
            kind: 'ezreal_r_telegraph',
            team: ch.team,
            ownerId: ch.id,
            x: ch.x,
            y: ch.y,
            dirX: dx,
            dirY: dy,
            radius: 72,
            length: 900,
            halfWidth: 72,
            expiresTick: this.tick + 24
          });
        }
        break;
      }

      case 'lux': {
        if (key === 'q') {
          this.projectiles.push({
            id: this.allocId(),
            kind: 'lux_q',
            team: ch.team,
            sourceId: ch.id,
            x: ch.x,
            y: ch.y,
            dirX: dx,
            dirY: dy,
            speedPerTick: 1200 / TICK_RATE,
            radius: 30,
            damage: 60 + rank * 38 + ch.stats.ap * 0.65,
            damageType: 'magic',
            targetId: null,
            distanceTraveled: 0,
            maxRange: 920,
            returning: false,
            hitIds: [],
            isAbility: true,
            alive: true
          });
        } else if (key === 'w') {
          const sh = Math.round(45 + rank * 25 + ch.stats.ap * 0.35);
          ch.shield = Math.max(ch.shield, sh);
          ch.shieldTicks = 75;
          this.projectiles.push({
            id: this.allocId(),
            kind: 'lux_w',
            team: ch.team,
            sourceId: ch.id,
            x: ch.x,
            y: ch.y,
            dirX: dx,
            dirY: dy,
            speedPerTick: 1400 / TICK_RATE,
            radius: 40,
            damage: sh,
            damageType: 'magic',
            targetId: null,
            distanceTraveled: 0,
            maxRange: 820,
            returning: false,
            hitIds: [ch.id],
            isAbility: true,
            alive: true
          });
        } else if (key === 'e') {
          const tx = cmd.x ?? ch.x + dx * 450;
          const ty = cmd.y ?? ch.y + dy * 450;
          const dd = Math.hypot(tx - ch.x, ty - ch.y);
          const useDist = Math.min(dd, 860);
          const zx = dd > 1 ? ch.x + ((tx - ch.x) / dd) * useDist : ch.x + dx * 400;
          const zy = dd > 1 ? ch.y + ((ty - ch.y) / dd) * useDist : ch.y + dy * 400;
          const zone: ZoneEntity = {
            id: this.allocId(),
            kind: 'lux_e',
            team: ch.team,
            ownerId: ch.id,
            x: zx,
            y: zy,
            radius: 260,
            damage: 55 + rank * 42 + ch.stats.ap * 0.8,
            expiresTick: this.tick + 120
          };
          this.zones.push(zone);
          ch.luxEMarkActiveZoneId = zone.id;
        } else if (key === 'r') {
          const dmg = 220 + rank * 125 + ch.stats.ap * 1.1;
          this.pendingBeams.push({
            ability: 'r',
            ownerId: ch.id,
            team: ch.team,
            ox: ch.x,
            oy: ch.y,
            dirX: dx,
            dirY: dy,
            length: 2400,
            halfWidth: 55,
            fireTick: this.tick + 25,
            damage: dmg,
            kind: 'lux_r'
          });
          this.zones.push({
            id: this.allocId(),
            kind: 'lux_r_telegraph',
            team: ch.team,
            ownerId: ch.id,
            x: ch.x,
            y: ch.y,
            dirX: dx,
            dirY: dy,
            radius: 55,
            length: 2400,
            halfWidth: 55,
            expiresTick: this.tick + 25
          });
        }
        break;
      }
    }

    events.push({
      type: 'cast',
      tick: this.tick,
      champId: ch.id,
      champion: ch.champion,
      team: ch.team,
      ability: key,
      x: ch.x,
      y: ch.y,
      dirX: dx,
      dirY: dy
    });
  }

  private performAhriRDash(ch: ChampionEntity, tx: number | undefined, ty: number | undefined, events: SimEvent[]): void {
    const { dx, dy } = this.getAimDir(ch, tx, ty);
    const oldX = ch.x;
    const oldY = ch.y;
    const dest = resolveWallBlink(ch.x, ch.y, ch.x + dx * 450, ch.y + dy * 450, ch.radius);
    ch.x = dest.x;
    ch.y = dest.y;
    ch.waypoints = [];
    ch.ahriRCharges--;
    events.push({ type: 'vfx', tick: this.tick, kind: 'ahri_r_dash', x: oldX, y: oldY, toX: dest.x, toY: dest.y, team: ch.team });
    const rank = Math.max(1, ch.ranks.r);
    const targets = this.findFoxFireTargets(ch, 580, 3);
    const dmg = 50 + rank * 30 + ch.stats.ap * 0.35;
    for (const t of targets) {
      this.spawnHoming(ch.id, ch.team, ch.x, ch.y, t.id, 1380 / TICK_RATE, 13, dmg, 'magic', true);
    }
    events.push({ type: 'cast', tick: this.tick, champId: ch.id, champion: ch.champion, team: ch.team, ability: 'r', x: ch.x, y: ch.y });
  }

  private detonateLuxE(z: ZoneEntity, events: SimEvent[]): void {
    const owner = this.champions.find((c) => c.id === z.ownerId);
    if (owner && owner.luxEMarkActiveZoneId === z.id) owner.luxEMarkActiveZoneId = null;
    events.push({ type: 'vfx', tick: this.tick, kind: 'lux_e_detonate', x: z.x, y: z.y, radius: z.radius, team: z.team });
    const raw = z.damage ?? 100;
    const hit = (u: AnyUnit) => {
      if (!u.alive || (u.kind !== 'monster' && u.team === z.team) || u.kind === 'structure') return;
      if (dist(z.x, z.y, u.x, u.y) <= z.radius + u.radius) {
        this.applyDamage(z.ownerId, z.team, u, raw, 'magic', true, false, events);
        if (owner) {
          u.markedByLuxPOwnerId = owner.id;
          u.markedByLuxPTicks = 6 * TICK_RATE;
        }
      }
    };
    for (const c of this.champions) hit(c);
    for (const m of this.minions) hit(m);
    for (const mo of this.monsters) if (mo.alive) hit(mo);
  }

  private findFoxFireTargets(ch: ChampionEntity, range: number, maxCount: number): AnyUnit[] {
    const champs: ChampionEntity[] = [];
    const others: Array<MinionEntity | JungleMonsterEntity> = [];
    for (const c of this.champions) {
      if (c.alive && c.team !== ch.team && dist(ch.x, ch.y, c.x, c.y) <= range) champs.push(c);
    }
    champs.sort((a, b) => (b.cc.charmTicks > 0 ? 1 : 0) - (a.cc.charmTicks > 0 ? 1 : 0) || dist(ch.x, ch.y, a.x, a.y) - dist(ch.x, ch.y, b.x, b.y));
    const res: AnyUnit[] = [];
    for (const c of champs) if (res.length < maxCount) res.push(c);
    if (res.length < maxCount) {
      for (const m of this.minions) if (m.alive && m.team !== ch.team && dist(ch.x, ch.y, m.x, m.y) <= range) others.push(m);
      for (const mo of this.monsters) if (mo.alive && dist(ch.x, ch.y, mo.x, mo.y) <= range) others.push(mo);
      others.sort((a, b) => dist(ch.x, ch.y, a.x, a.y) - dist(ch.x, ch.y, b.x, b.y));
      for (const o of others) if (res.length < maxCount) res.push(o);
    }
    return res;
  }

  private canTarget(team: Team, unit: AnyUnit): boolean {
    if (unit.kind === 'structure' || unit.kind === 'monster') return true;
    return isPointVisibleToSources(unit.x, unit.y, getBushIdAt(unit.x, unit.y),
      unit.revealTicksLeft, this.collectVisionSources(team));
  }

  private findClosestEnemyChamp(ch: ChampionEntity, range: number): ChampionEntity | null {
    let best: ChampionEntity | null = null;
    let bestD = range;
    for (const e of this.champions) {
      if (!e.alive || e.team === ch.team) continue;
      const d = dist(ch.x, ch.y, e.x, e.y);
      if (d <= bestD && this.canTarget(ch.team, e)) {
        best = e;
        bestD = d;
      }
    }
    return best;
  }

  private spawnHoming(
    sourceId: number,
    team: Team,
    x: number,
    y: number,
    targetId: number,
    speedPerTick: number,
    radius: number,
    damage: number,
    damageType: 'physical' | 'magic' | 'true',
    isAbility: boolean,
    kind: ProjectileEntity['kind'] = 'homing'
  ): void {
    this.projectiles.push({
      id: this.allocId(),
      kind,
      team,
      sourceId,
      x,
      y,
      dirX: 1,
      dirY: 0,
      speedPerTick,
      radius,
      damage,
      damageType,
      targetId,
      distanceTraveled: 0,
      maxRange: 99999,
      returning: false,
      hitIds: [],
      isAbility,
      alive: true
    });
  }

  private updateChampions(events: SimEvent[]): void {
    for (const ch of this.champions) {
      if (!ch.alive) continue;
      const spec = CHAMPION_SPECS[ch.champion];

      // Active dash (Lee Sin Q2 wall-crossing follow dash / R knockback)
      if (ch.activeDash) {
        const dash = ch.activeDash;
        let arrived = false;

        if (dash.followTargetId !== undefined) {
          const ft = this.findUnit(dash.followTargetId);
          if (ft && ft.alive) {
            dash.targetX = ft.x;
            dash.targetY = ft.y;
            const dx = ft.x - ch.x;
            const dy = ft.y - ch.y;
            const d = Math.hypot(dx, dy) || 1;
            dash.dirX = dx / d;
            dash.dirY = dy / d;
            if (d <= dash.speedPerTick + ch.radius + ft.radius) {
              arrived = true;
            }
          }
        }

        if (dash.passesWalls) {
          const isFinal = arrived || dash.ticksLeft <= 1;
          let nx = arrived ? dash.targetX : ch.x + dash.dirX * dash.speedPerTick;
          let ny = arrived ? dash.targetY : ch.y + dash.dirY * dash.speedPerTick;
          // Stand slightly in front of follow-target so immediate follow-up casts (e.g. Lee Sin R) keep direction
          if (arrived && dash.followTargetId !== undefined) {
            const ft = this.findUnit(dash.followTargetId);
            if (ft) {
              const offset = Math.max(24, (ch.radius + ft.radius) * 0.8);
              nx = ft.x - dash.dirX * offset;
              ny = ft.y - dash.dirY * offset;
            }
          }
          if (isFinal) {
            // Land cleanly on valid walkable ground (never inside a wall!)
            const safe = resolveWallBlink(ch.x, ch.y, nx, ny, ch.radius);
            ch.x = quantize(safe.x);
            ch.y = quantize(safe.y);
          } else {
            ch.x = quantize(clamp(nx, ch.radius, WORLD_SIZE - ch.radius));
            ch.y = quantize(clamp(ny, ch.radius, WORLD_SIZE - ch.radius));
          }
        } else {
          const nx = ch.x + dash.dirX * dash.speedPerTick;
          const ny = ch.y + dash.dirY * dash.speedPerTick;
          const res = resolveTerrainWallSlide(nx, ny, ch.radius);
          ch.x = quantize(res.x);
          ch.y = quantize(res.y);
        }

        if (dash.passThroughDamage) {
          for (const other of this.champions) {
            if (other.alive && other.id !== ch.id && other.team === ch.team && !dash.hitIds?.includes(other.id)) {
              if (dist(ch.x, ch.y, other.x, other.y) <= ch.radius + other.radius + 16) {
                dash.hitIds?.push(other.id);
                other.cc.airborneTicks = 28;
                this.applyDamage(ch.id, oppositeTeam(ch.team), other, 180, 'physical', true, false, events);
              }
            }
          }
        }

        dash.ticksLeft--;
        if (arrived || dash.ticksLeft <= 0) {
          if (dash.damageOnArrive) {
            const t = this.findUnit(dash.damageOnArrive.targetId);
            if (t && t.alive) {
              this.applyDamage(ch.id, ch.team, t, dash.damageOnArrive.raw, dash.damageOnArrive.type, true, false, events);
            }
          }
          ch.activeDash = null;
        }
        continue;
      }

      // Hard CC overrides movement & attacks
      if (ch.cc.stunTicks > 0 || ch.cc.airborneTicks > 0) continue;

      if (ch.cc.charmTicks > 0 && ch.cc.charmSourceId !== null) {
        const src = this.champions.find((x) => x.id === ch.cc.charmSourceId);
        if (src && src.alive) {
          const dx = src.x - ch.x;
          const dy = src.y - ch.y;
          const d = Math.hypot(dx, dy) || 1;
          const step = (ch.stats.moveSpeed * 0.45) / TICK_RATE;
          const res = resolveTerrainWallSlide(ch.x + (dx / d) * step, ch.y + (dy / d) * step, ch.radius);
          ch.x = quantize(res.x);
          ch.y = quantize(res.y);
        }
        continue;
      }

      // Keep Garen E zone centered on Garen
      if (ch.champion === 'garen' && ch.garenESpinTicks > 0) {
        const gz = this.zones.find((z) => z.kind === 'garen_e' && z.ownerId === ch.id);
        if (gz) {
          gz.x = ch.x;
          gz.y = ch.y;
        }
      }

      // Pending basic attack
      if (ch.pendingAttack) {
        if (this.tick >= ch.pendingAttack.releaseTick) {
          const t = this.findUnit(ch.pendingAttack.targetId);
          if (t && t.alive && (t.kind === 'monster' || t.team !== ch.team) && !(t.kind === 'structure' && t.invulnerable)) {
            if (dist(ch.x, ch.y, t.x, t.y) <= spec.attackRange + t.radius && this.canTarget(ch.team, t)) {
              this.releaseChampBasic(ch, t, events);
            }
          }
          ch.pendingAttack = null;
        }
        continue;
      }

      // Move speed with authentic LoL soft caps (415 / 490 upper, 220 lower floor)
      const msMult =
        (ch.garenQMsTicks > 0 ? 1.35 : 1) *
        (ch.ahriWMsTicks > 0 ? 1.35 : 1) *
        (ch.healMsTicks > 0 ? 1.3 : 1) *
        (ch.ghostTicks > 0 ? 1.32 : 1) *
        (ch.cc.slowTicks > 0 ? 1 - ch.cc.slowPct : 1);
      const stepSpeed = computeEffectiveMoveSpeed(ch.stats.moveSpeed * msMult) / TICK_RATE;

      // Lux E slow field check
      for (const z of this.zones) {
        if (z.kind === 'lux_e' && z.team !== ch.team && dist(ch.x, ch.y, z.x, z.y) <= z.radius) {
          ch.cc.slowPct = Math.max(ch.cc.slowPct, 0.3);
          ch.cc.slowTicks = Math.max(ch.cc.slowTicks, 15);
        }
      }

      if (ch.order === 'attack_move') {
        const target = this.findNearestEnemyForChamp(ch, spec.attackRange + 120);
        if (target && dist(ch.x, ch.y, target.x, target.y) <= spec.attackRange + target.radius) {
          if (this.tick >= ch.nextAttackReadyTick) {
            this.startChampBasic(ch, target);
          }
          continue;
        }
        if (ch.cc.rootTicks <= 0) this.moveAlongWaypoints(ch, stepSpeed);
      } else if (ch.order === 'move') {
        if (ch.cc.rootTicks <= 0) this.moveAlongWaypoints(ch, stepSpeed);
      } else if (ch.order === 'attack') {
        const t = ch.targetId !== null ? this.findUnit(ch.targetId) : undefined;
        if (!t || !t.alive || (t.kind === 'structure' && t.invulnerable) || !this.canTarget(ch.team, t)) {
          ch.order = 'idle';
          ch.targetId = null;
          continue;
        }
        const reach = spec.attackRange + t.radius;
        if (dist(ch.x, ch.y, t.x, t.y) <= reach) {
          ch.waypoints = [];
          if (this.tick >= ch.nextAttackReadyTick) {
            this.startChampBasic(ch, t);
          }
        } else if (ch.cc.rootTicks <= 0) {
          if (ch.waypoints.length === 0 || distSq(ch.moveGoalX, ch.moveGoalY, t.x, t.y) > 90 * 90) {
            ch.moveGoalX = t.x;
            ch.moveGoalY = t.y;
            ch.waypoints = findRiftPath(ch.x, ch.y, t.x, t.y);
          }
          this.moveAlongWaypoints(ch, stepSpeed, true);
        }
      }
    }
  }

  private moveAlongWaypoints(ch: ChampionEntity, stepSpeed: number, keepOrder = false): void {
    let rem = stepSpeed;
    while (rem > 0.01 && ch.waypoints.length > 0) {
      const wp = ch.waypoints[0]!;
      const dx = wp.x - ch.x;
      const dy = wp.y - ch.y;
      const d = Math.hypot(dx, dy);
      if (d <= rem) {
        const res = resolveTerrainWallSlide(wp.x, wp.y, ch.radius);
        ch.x = res.x;
        ch.y = res.y;
        rem -= d;
        ch.waypoints.shift();
      } else {
        ch.facingX = dx / d;
        ch.facingY = dy / d;
        const res = resolveTerrainWallSlide(ch.x + (dx / d) * rem, ch.y + (dy / d) * rem, ch.radius);
        ch.x = res.x;
        ch.y = res.y;
        rem = 0;
      }
    }
    ch.x = quantize(ch.x);
    ch.y = quantize(ch.y);
    if (!keepOrder && ch.waypoints.length === 0) ch.order = 'idle';
  }

  private startChampBasic(ch: ChampionEntity, target: AnyUnit): void {
    const spec = CHAMPION_SPECS[ch.champion];
    const dx = target.x - ch.x;
    const dy = target.y - ch.y;
    const len = Math.hypot(dx, dy) || 1;
    ch.facingX = dx / len;
    ch.facingY = dy / len;
    ch.pendingAttack = {
      targetId: target.id,
      startTick: this.tick,
      releaseTick: this.tick + spec.attackWindupTicks
    };
  }

  private releaseChampBasic(ch: ChampionEntity, target: AnyUnit, events: SimEvent[]): void {
    const spec = CHAMPION_SPECS[ch.champion];
    const period = Math.max(8, Math.round(TICK_RATE / ch.stats.attackSpeed));
    ch.nextAttackReadyTick = (ch.pendingAttack?.startTick ?? this.tick) + period;

    let dmg = ch.stats.ad;
    // Crit check (175% base, 210% with Infinity Edge)
    if (ch.stats.critChance > 0 && target.kind !== 'structure' && this.rng.nextFloat() < ch.stats.critChance) {
      dmg *= ch.stats.critDamage;
    }

    // Garen Q empowered strike + Silence (subject to Tenacity)
    if (ch.champion === 'garen' && ch.garenQBuffTicks > 0) {
      ch.garenQBuffTicks = 0;
      const qRank = Math.max(1, ch.ranks.q);
      dmg += 25 + qRank * 22 + ch.stats.ad * 0.45;
      if (target.kind === 'champion') this.applyTimedCC(target, 'silence', 45);
      events.push({ type: 'vfx', tick: this.tick, kind: 'garen_q_hit', x: target.x, y: target.y, dirX: ch.facingX, dirY: ch.facingY, team: ch.team, champion: ch.champion });
    }

    // Lee Sin Flurry energy restore
    if (ch.champion === 'lee_sin' && ch.leeFlurryStacks > 0) {
      ch.leeFlurryStacks--;
      ch.resource = Math.min(ch.maxResource, ch.resource + 20);
      if (ch.leeFlurryStacks === 0) this.refreshChampionStats(ch);
    }

    if (spec.ranged) {
      this.spawnHoming(ch.id, ch.team, ch.x, ch.y, target.id, spec.boltSpeed / TICK_RATE, 9, dmg, 'physical', false);
    } else {
      events.push({ type: 'vfx', tick: this.tick, kind: 'melee_slash', x: ch.x, y: ch.y, dirX: ch.facingX, dirY: ch.facingY, team: ch.team, champion: ch.champion });
      this.applyDamage(ch.id, ch.team, target, dmg, 'physical', false, false, events);
    }
  }

  private findNearestEnemyForChamp(ch: ChampionEntity, range: number): AnyUnit | null {
    let best: AnyUnit | null = null;
    let bestD = range;
    const consider = (u: AnyUnit) => {
      if (!u.alive || (u.kind !== 'monster' && u.team === ch.team)) return;
      if (u.kind === 'structure' && u.invulnerable) return;
      const d = dist(ch.x, ch.y, u.x, u.y);
      if (d <= bestD && this.canTarget(ch.team, u)) {
        best = u;
        bestD = d;
      }
    };
    for (const c of this.champions) consider(c);
    for (const m of this.minions) consider(m);
    for (const s of this.structures) consider(s);
    return best;
  }

  private updateMinions(events: SimEvent[]): void {
    const baronTeamBoost = (team: Team) => (team === 'blue' ? this.blueBaronTicks > 0 : this.redBaronTicks > 0);
    for (const m of this.minions) {
      if (!m.alive) continue;
      this.tickCC(m.cc);
      if (m.revealTicksLeft > 0) m.revealTicksLeft--;
      if (m.markedByLeeQTicks > 0) m.markedByLeeQTicks--;
      if (m.markedByLuxPTicks > 0) m.markedByLuxPTicks--;
      if (m.cc.stunTicks > 0 || m.cc.airborneTicks > 0) continue;

      const baron = baronTeamBoost(m.team);
      const reach = m.reach + (baron ? 80 : 0);
      const dmg = m.damage * (baron ? 1.5 : 1);

      let target: AnyUnit | null = null;
      // 1. Enemy minions, 2. Enemy unlocked structures, 3. Enemy champions
      let bestD = reach + 80;
      for (const o of this.minions) {
        if (!o.alive || o.team === m.team) continue;
        const d = dist(m.x, m.y, o.x, o.y);
        if (d <= reach + o.radius && d < bestD) {
          target = o;
          bestD = d;
        }
      }
      if (!target) {
        for (const s of this.structures) {
          if (!s.alive || s.team === m.team || s.invulnerable) continue;
          if (dist(m.x, m.y, s.x, s.y) <= reach + s.radius) {
            target = s;
            break;
          }
        }
      }
      if (!target) {
        for (const c of this.champions) {
          if (!c.alive || c.team === m.team) continue;
          if (dist(m.x, m.y, c.x, c.y) <= reach + c.radius && this.canTarget(m.team, c)) {
            target = c;
            break;
          }
        }
      }

      if (target) {
        m.targetId = target.id;
        if (this.tick >= m.nextAttackReadyTick) {
          m.nextAttackReadyTick = this.tick + 32;
          if (m.minionKind === 'caster' || m.minionKind === 'cannon') {
            this.spawnHoming(m.id, m.team, m.x, m.y, target.id, 900 / TICK_RATE, 6, dmg, 'physical', false, 'minion_bolt');
          } else {
            this.applyDamage(m.id, m.team, target, dmg, 'physical', false, false, events);
          }
        }
      } else if (m.cc.rootTicks <= 0) {
        const wps = LANE_WAYPOINTS[m.lane];
        m.targetId = null;
        let wp = wps[m.waypointIndex];
        if (!wp) continue;
        // Side lanes end outside melee reach of some structures. Close the
        // gap, then continue into the base once an inhibitor has fallen.
        const final = m.waypointIndex === (m.team === 'blue' ? wps.length - 1 : 0);
        let closest = final ? Infinity : 380;
        for (const s of this.structures) {
          if (!s.alive || s.team === m.team || s.invulnerable) continue;
          if (s.lane !== m.lane && !(final && !s.lane)) continue;
          const distance = dist(m.x, m.y, s.x, s.y);
          if (distance < closest) {
            closest = distance;
            wp = s;
          }
        }
        const dx = wp.x - m.x;
        const dy = wp.y - m.y;
        const d = Math.hypot(dx, dy);
        if (d < 60) {
          if (m.team === 'blue' && m.waypointIndex < wps.length - 1) m.waypointIndex++;
          else if (m.team === 'red' && m.waypointIndex > 0) m.waypointIndex--;
        } else {
          const speed = (m.cc.slowTicks > 0 ? 1 - m.cc.slowPct : 1) * 7.2;
          m.facingX = dx / d;
          m.facingY = dy / d;
          m.x = quantize(m.x + (dx / d) * speed);
          m.y = quantize(m.y + (dy / d) * speed);
        }
      }
    }
  }

  private updateTurrets(_events: SimEvent[]): void {
    for (const s of this.structures) {
      if (!s.alive || s.structureKind !== 'turret') continue;

      // Track nearby attacking lane minions for Backdoor Protection (Reinforced Armor)
      for (const m of this.minions) {
        if (m.alive && m.team !== s.team && dist(s.x, s.y, m.x, m.y) <= s.range + m.radius) {
          s.lastMinionNearbyTick = this.tick;
          break;
        }
      }

      let target: AnyUnit | null = null;
      if (s.aggroChampId !== null) {
        const c = this.champions.find((x) => x.id === s.aggroChampId);
        if (c && c.alive && dist(s.x, s.y, c.x, c.y) <= s.range) target = c;
        else {
          s.aggroChampId = null;
          s.consecutiveChampHits = 0;
        }
      }
      if (!target) {
        let bestD = s.range;
        for (const m of this.minions) {
          if (!m.alive || m.team === s.team) continue;
          const d = dist(s.x, s.y, m.x, m.y);
          if (d <= bestD) {
            target = m;
            bestD = d;
          }
        }
      }
      if (!target) {
        let bestD = s.range;
        for (const c of this.champions) {
          if (!c.alive || c.team === s.team) continue;
          const d = dist(s.x, s.y, c.x, c.y);
          if (d <= bestD) {
            target = c;
            bestD = d;
          }
        }
      }

      if (!target || target.kind !== 'champion') s.consecutiveChampHits = 0;
      s.targetId = target ? target.id : null;

      if (target && this.tick >= s.nextShotTick) {
        s.nextShotTick = this.tick + TURRET_PERIOD_TICKS;
        const base = TURRET_BASE_DAMAGE[s.tier ?? 'outer'];
        const ramp = target.kind === 'champion' ? 1 + Math.min(1.2, s.consecutiveChampHits * 0.4) : 1;
        if (target.kind === 'champion') s.consecutiveChampHits++;
        this.spawnHoming(
          s.id,
          s.team,
          s.x,
          s.y,
          target.id,
          TURRET_BOLT_SPEED / TICK_RATE,
          10,
          base * ramp,
          'physical',
          false,
          'turret_bolt'
        );
      }
    }
  }

  private updateMonsters(events: SimEvent[]): void {
    for (const mo of this.monsters) {
      if (!mo.alive || mo.aggroTargetId === null) continue;
      const t = this.champions.find((c) => c.id === mo.aggroTargetId);
      if (!t || !t.alive || dist(mo.homeX, mo.homeY, t.x, t.y) > 580) {
        mo.aggroTargetId = null;
        mo.x = mo.homeX;
        mo.y = mo.homeY;
        mo.hp = Math.min(mo.maxHp, mo.hp + Math.round(mo.maxHp * 0.25));
        continue;
      }
      if (mo.cc.stunTicks > 0 || mo.cc.airborneTicks > 0) continue;
      const d = dist(mo.x, mo.y, t.x, t.y);
      if (d <= mo.radius + t.radius + 75) {
        if (this.tick >= mo.nextAttackReadyTick) {
          mo.nextAttackReadyTick = this.tick + 34;
          this.applyDamage(mo.id, 'red', t, mo.damage, 'physical', false, true, events);
        }
      } else {
        mo.x = quantize(mo.x + ((t.x - mo.x) / d) * 6.5);
        mo.y = quantize(mo.y + ((t.y - mo.y) / d) * 6.5);
      }
    }
  }

  private updateProjectiles(events: SimEvent[]): void {
    for (const p of this.projectiles) {
      if (!p.alive) continue;

      if (p.kind === 'homing' || p.kind === 'minion_bolt' || p.kind === 'turret_bolt') {
        const t = p.targetId !== null ? this.findUnit(p.targetId) : undefined;
        if (!t || !t.alive) {
          p.alive = false;
          continue;
        }
        const dx = t.x - p.x;
        const dy = t.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d <= p.speedPerTick + t.radius) {
          p.alive = false;
          this.applyDamage(p.sourceId, p.team, t, p.damage, p.damageType, p.isAbility, false, events);
        } else {
          p.dirX = dx / d;
          p.dirY = dy / d;
          p.x = quantize(p.x + p.dirX * p.speedPerTick);
          p.y = quantize(p.y + p.dirY * p.speedPerTick);
        }
        continue;
      }

      // Boomerang return step for Ahri Q and Lux W
      if ((p.kind === 'ahri_q' || p.kind === 'lux_w') && p.returning) {
        const owner = this.champions.find((c) => c.id === p.sourceId);
        if (!owner || !owner.alive) {
          p.alive = false;
          continue;
        }
        const dx = owner.x - p.x;
        const dy = owner.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        p.dirX = dx / d;
        p.dirY = dy / d;
        const nx = p.x + p.dirX * p.speedPerTick;
        const ny = p.y + p.dirY * p.speedPerTick;

        if (p.kind === 'ahri_q') {
          this.checkSkillshotHits(p, p.x, p.y, nx, ny, true, events);
        } else {
          for (const ally of this.champions) {
            if (ally.alive && ally.team === p.team && !p.hitIds.includes(ally.id) && segmentVsCircle(p.x, p.y, nx, ny, ally.x, ally.y, ally.radius + p.radius) !== null) {
              p.hitIds.push(ally.id);
              ally.shield = Math.max(ally.shield, p.damage);
              ally.shieldTicks = 75;
            }
          }
        }
        p.x = quantize(nx);
        p.y = quantize(ny);
        if (d <= p.speedPerTick + owner.radius) {
          p.alive = false;
        }
        continue;
      }

      // Linear skillshots pass through walls by default (authentic LoL behavior)
      const nx = p.x + p.dirX * p.speedPerTick;
      const ny = p.y + p.dirY * p.speedPerTick;

      if (nx < -100 || nx > WORLD_SIZE + 100 || ny < -100 || ny > WORLD_SIZE + 100) {
        p.alive = false;
        continue;
      }

      if (p.passesWalls === false) {
        if (segmentHitsTerrainWall(p.x, p.y, nx, ny, p.radius * 0.4)) {
          p.alive = false;
          continue;
        }
      }

      if (p.kind === 'lux_w') {
        for (const ally of this.champions) {
          if (ally.alive && ally.team === p.team && !p.hitIds.includes(ally.id) && segmentVsCircle(p.x, p.y, nx, ny, ally.x, ally.y, ally.radius + p.radius) !== null) {
            p.hitIds.push(ally.id);
            ally.shield = Math.max(ally.shield, p.damage);
            ally.shieldTicks = 75;
          }
        }
      } else {
        this.checkSkillshotHits(p, p.x, p.y, nx, ny, false, events);
      }

      p.x = quantize(nx);
      p.y = quantize(ny);
      p.distanceTraveled += p.speedPerTick;
      if (p.distanceTraveled >= p.maxRange) {
        if (p.kind === 'ahri_q' || p.kind === 'lux_w') {
          p.returning = true;
          p.hitIds = [];
        } else {
          p.alive = false;
        }
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.alive);
  }

  private checkSkillshotHits(
    p: ProjectileEntity,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    isReturn: boolean,
    events: SimEvent[]
  ): void {
    const owner = this.champions.find((c) => c.id === p.sourceId);

    const checkUnit = (u: AnyUnit) => {
      if (!p.alive || !u.alive || (u.kind !== 'monster' && u.team === p.team)) return;
      if (p.hitIds.includes(u.id)) return;
      if (u.kind === 'structure' && (p.kind !== 'ezreal_w' || u.invulnerable)) return;
      if (p.kind === 'ezreal_w' && u.kind === 'minion') return;
      if (segmentVsCircle(x1, y1, x2, y2, u.x, u.y, u.radius + p.radius) === null) return;

      p.hitIds.push(u.id);

      if (p.kind === 'lee_q') {
        p.alive = false;
        this.applyDamage(p.sourceId, p.team, u, p.damage, 'physical', true, false, events);
        if (owner && u.alive && u.kind !== 'structure') {
          owner.leeQMarkTargetId = u.id;
          owner.leeQMarkTicks = 90;
          u.markedByLeeQOwnerId = owner.id;
          u.markedByLeeQTicks = 90;
        }
      } else if (p.kind === 'ahri_q') {
        this.applyDamage(p.sourceId, p.team, u, p.damage, isReturn ? 'true' : 'magic', true, false, events);
      } else if (p.kind === 'ahri_e') {
        p.alive = false;
        this.applyDamage(p.sourceId, p.team, u, p.damage, 'magic', true, false, events);
        if (u.kind !== 'structure' && u.alive) {
          const rank = Math.max(1, owner?.ranks.e ?? 1);
          this.applyTimedCC(u, 'charm', Math.round((1.1 + rank * 0.15) * TICK_RATE), { sourceId: p.sourceId });
        }
      } else if (p.kind === 'ezreal_q') {
        p.alive = false;
        this.applyDamage(p.sourceId, p.team, u, p.damage, 'physical', true, false, events);
        if (owner) {
          owner.cd.q = Math.max(0, owner.cd.q - 45);
          owner.cd.w = Math.max(0, owner.cd.w - 45);
          owner.cd.e = Math.max(0, owner.cd.e - 45);
          owner.cd.r = Math.max(0, owner.cd.r - 45);
        }
      } else if (p.kind === 'ezreal_w') {
        p.alive = false;
        if (u.kind !== 'minion') {
          u.markedByEzrealWOwnerId = p.sourceId;
          u.markedByEzrealWTicks = 120;
        }
      } else if (p.kind === 'ezreal_r') {
        this.applyDamage(p.sourceId, p.team, u, p.damage, 'magic', true, false, events);
      } else if (p.kind === 'lux_q') {
        this.applyDamage(p.sourceId, p.team, u, p.damage, 'magic', true, false, events);
        if (u.kind !== 'structure' && u.alive) {
          this.applyTimedCC(u, 'root', 52); // 1.75s root (subject to Tenacity)
          if (owner) {
            u.markedByLuxPOwnerId = owner.id;
            u.markedByLuxPTicks = 6 * TICK_RATE;
          }
        }
        if (p.hitIds.length >= 2) p.alive = false;
      }

      // Ezreal passive stack on ability hit
      if (owner && owner.champion === 'ezreal' && p.isAbility) {
        owner.ezrealPassiveStacks = Math.min(5, owner.ezrealPassiveStacks + 1);
        owner.ezrealPassiveTicks = 6 * TICK_RATE;
        this.refreshChampionStats(owner);
      }
    };

    for (const c of this.champions) checkUnit(c);
    for (const m of this.minions) checkUnit(m);
    for (const mo of this.monsters) if (mo.alive) checkUnit(mo);
    if (p.kind === 'ezreal_w') {
      for (const s of this.structures) checkUnit(s);
    }
  }

  private applyDamage(
    sourceId: number,
    sourceTeam: Team,
    target: AnyUnit,
    raw: number,
    damageType: 'physical' | 'magic' | 'true',
    isAbility: boolean,
    fromMonster: boolean,
    events: SimEvent[]
  ): void {
    if (!target.alive) return;
    if (target.kind === 'structure' && target.invulnerable) return;

    const srcChamp = !fromMonster ? this.champions.find((c) => c.id === sourceId) : undefined;
    let dmg = raw;

    // Exhaust 35% outgoing damage reduction
    if (srcChamp && srcChamp.exhaustTicks > 0) dmg *= 0.65;

    // Garen W 30% damage reduction
    if (target.kind === 'champion' && target.garenWTicks > 0) dmg *= 0.7;

    // Backdoor Protection (Reinforced Armor): -80% damage (even True Damage) when no enemy minion within turret range (+3s grace)
    if (
      target.kind === 'structure' &&
      target.structureKind === 'turret' &&
      this.tick - target.lastMinionNearbyTick > BACKDOOR_GRACE_TICKS
    ) {
      dmg *= 0.2;
    }

    // 4-step Penetration & Reduction + Resistance Mitigation
    if (damageType !== 'true') {
      let resist = 0;
      if (target.kind === 'champion') {
        resist =
          damageType === 'physical'
            ? computeEffectiveResist(target.stats.armor, 0, target.armorShredPct, srcChamp?.stats.armorPenPct ?? 0, 0)
            : computeEffectiveResist(target.stats.mr, 0, 0, srcChamp?.stats.magicPenPct ?? 0, srcChamp?.stats.magicPenFlat ?? 0);
      } else if (target.kind === 'minion' || target.kind === 'monster') {
        resist =
          damageType === 'physical'
            ? computeEffectiveResist(target.armor, 0, 0, srcChamp?.stats.armorPenPct ?? 0, 0)
            : 0;
      }
      dmg = computeMitigatedDamage(dmg, resist);
    } else {
      dmg = Math.max(1, Math.floor(dmg));
    }

    // Shield absorption
    let remain = dmg;
    if (target.kind === 'champion' && target.shield > 0) {
      const abs = Math.min(target.shield, remain);
      target.shield -= abs;
      remain -= abs;
    }

    target.hp = Math.max(0, target.hp - remain);

    // Direct HP damage cancels Recall (fully shielded 0-HP hits preserve Recall)
    if (target.kind === 'champion' && remain > 0 && target.recallEndTick !== null) {
      target.recallEndTick = null;
    }

    // Reveal attacker in bush on combat + Lifesteal / Omnivamp / Red Buff / Black Cleaver
    if (srcChamp) {
      srcChamp.revealTicksLeft = Math.max(srcChamp.revealTicksLeft, 45);
      // Lifesteal (both melee & ranged physical basic attacks)
      if (!isAbility && damageType === 'physical' && srcChamp.stats.lifeSteal > 0 && target.kind !== 'structure') {
        this.healChampion(srcChamp, Math.round(dmg * srcChamp.stats.lifeSteal));
      }
      // Lee Sin W omnivamp (respects Grievous Wounds)
      if (srcChamp.champion === 'lee_sin' && srcChamp.leeWOmniTicks > 0) {
        this.healChampion(srcChamp, Math.round(dmg * 0.15));
      }
      // Red Buff on-hit slow + True Damage burn (both melee & ranged)
      if (!isAbility && srcChamp.redBuffTicks > 0 && target.kind !== 'structure' && target.alive) {
        const slowPct = CHAMPION_SPECS[srcChamp.champion].ranged ? 0.1 : 0.2;
        this.applyTimedCC(target, 'slow', 60, { slowPct });
        if (target.kind === 'champion') {
          target.redBurnTicks = 90;
          target.redBurnSourceId = srcChamp.id;
          target.redBurnDps = 8 + srcChamp.level * 2;
        }
      }
      // Black Cleaver % Armor Shred (5% per physical hit, max 25%)
      if (damageType === 'physical' && target.kind === 'champion' && target.alive && srcChamp.items.includes('black_cleaver')) {
        target.armorShredPct = Math.min(0.25, target.armorShredPct + 0.05);
        target.armorShredTicks = 180;
      }
    }

    if (target.kind === 'monster' && srcChamp) {
      target.aggroTargetId = srcChamp.id;
    }

    // Trigger Ezreal W Essence Flux detonation (with proper MR mitigation & shield absorption!)
    if (srcChamp && target.kind !== 'minion' && target.markedByEzrealWOwnerId === srcChamp.id && target.markedByEzrealWTicks > 0) {
      target.markedByEzrealWOwnerId = null;
      target.markedByEzrealWTicks = 0;
      const wRank = Math.max(1, srcChamp.ranks.w);
      const rawW = 70 + wRank * 55 + srcChamp.stats.ad * 0.6 + srcChamp.stats.ap * 0.8;
      srcChamp.resource = Math.min(srcChamp.maxResource, srcChamp.resource + 60);
      if (target.alive) {
        const effMr =
          target.kind === 'champion'
            ? computeEffectiveResist(target.stats.mr, 0, 0, srcChamp.stats.magicPenPct, srcChamp.stats.magicPenFlat)
            : 0;
        let popDmg = computeMitigatedDamage(rawW, effMr);
        if (target.kind === 'champion' && target.shield > 0) {
          const abs = Math.min(target.shield, popDmg);
          target.shield -= abs;
          popDmg -= abs;
        }
        target.hp = Math.max(0, target.hp - popDmg);
        events.push({ type: 'damage', tick: this.tick, sourceId, targetId: target.id, amount: popDmg, damageType: 'magic', x: target.x, y: target.y });
      }
      events.push({ type: 'vfx', tick: this.tick, kind: 'ezreal_w_pop', x: target.x, y: target.y, team: srcChamp.team });
    }

    // Trigger Lux Illumination on basic attack
    if (srcChamp && !isAbility && target.kind !== 'structure' && target.markedByLuxPOwnerId === srcChamp.id && target.markedByLuxPTicks > 0) {
      target.markedByLuxPOwnerId = null;
      target.markedByLuxPTicks = 0;
      const pDmg = 30 + srcChamp.level * 12 + srcChamp.stats.ap * 0.25;
      if (target.alive) {
        const effMr =
          target.kind === 'champion'
            ? computeEffectiveResist(target.stats.mr, 0, 0, srcChamp.stats.magicPenPct, srcChamp.stats.magicPenFlat)
            : 0;
        let popDmg = computeMitigatedDamage(pDmg, effMr);
        if (target.kind === 'champion' && target.shield > 0) {
          const abs = Math.min(target.shield, popDmg);
          target.shield -= abs;
          popDmg -= abs;
        }
        target.hp = Math.max(0, target.hp - popDmg);
        events.push({ type: 'damage', tick: this.tick, sourceId, targetId: target.id, amount: popDmg, damageType: 'magic', x: target.x, y: target.y });
      }
      events.push({ type: 'vfx', tick: this.tick, kind: 'lux_p_pop', x: target.x, y: target.y, team: srcChamp.team });
    }

    events.push({ type: 'damage', tick: this.tick, sourceId, targetId: target.id, amount: remain, damageType, x: target.x, y: target.y });

    // Record assist & turret aggro
    if (srcChamp && target.kind === 'champion' && srcChamp.team !== target.team) {
      target.lastDamagedByChampTick = this.tick;
      target.lastDamagers = target.lastDamagers.filter((d) => this.tick - d.tick < 300);
      if (!target.lastDamagers.some((d) => d.champId === srcChamp.id)) {
        target.lastDamagers.push({ champId: srcChamp.id, tick: this.tick });
      }
      for (const s of this.structures) {
        if (s.alive && s.structureKind === 'turret' && s.team === target.team) {
          if (dist(s.x, s.y, srcChamp.x, srcChamp.y) <= s.range && dist(s.x, s.y, target.x, target.y) <= s.range) {
            s.aggroExpiresTick = this.tick + TURRET_AGGRO_TICKS;
            if (s.aggroChampId !== srcChamp.id) {
              s.aggroChampId = srcChamp.id;
              s.consecutiveChampHits = 0;
              events.push({ type: 'turret_aggro', tick: this.tick, turretId: s.id, targetId: srcChamp.id });
            }
          }
        }
      }
    }

    if (target.hp <= 0) {
      this.handleKill(sourceId, sourceTeam, target, events);
    }
  }

  private grantXp(ch: ChampionEntity, amount: number, events?: SimEvent[]): void {
    ch.xp += amount;
    let leveled = false;
    while (ch.level < 18 && ch.xp >= (LEVEL_XP[ch.level + 1] ?? 999999)) {
      ch.level++;
      ch.skillPoints++;
      this.refreshChampionStats(ch);
      leveled = true;
    }
    if (leveled && events) {
      events.push({ type: 'vfx', tick: this.tick, kind: 'level_up', x: ch.x, y: ch.y, team: ch.team, champion: ch.champion });
    }
  }

  private handleKill(killerId: number, killerTeam: Team, victim: AnyUnit, events: SimEvent[]): void {
    victim.alive = false;
    const killerChamp = this.champions.find((c) => c.id === killerId);

    if (victim.kind === 'champion') {
      victim.deaths++;
      victim.respawnTick = this.tick + respawnTicksForLevel(victim.level);
      victim.pendingAttack = null;
      victim.activeDash = null;
      victim.order = 'idle';
      victim.waypoints = [];
      victim.recallEndTick = null;
      // Transfer active Blue / Red Buffs to killer champion before clearing
      if (killerChamp && killerChamp.alive) {
        if (victim.blueBuffTicks > 0) killerChamp.blueBuffTicks = Math.max(killerChamp.blueBuffTicks, BUFF_DURATION_TICKS);
        if (victim.redBuffTicks > 0) killerChamp.redBuffTicks = Math.max(killerChamp.redBuffTicks, BUFF_DURATION_TICKS);
      }

      victim.blueBuffTicks = 0;
      victim.redBuffTicks = 0;
      victim.redBurnTicks = 0;

      // Dynamic kill gold based on death streak + Shutdown Bounty on 3+ kill streak
      const baseGoldTable = [300, 274, 220, 176, 150];
      const baseKillGold = baseGoldTable[Math.min(4, victim.deathStreak)]!;
      const shutdownBonus = victim.killStreak >= 3 ? Math.min(700, 150 * (victim.killStreak - 2)) : 0;
      victim.killStreak = 0;
      victim.deathStreak++;

      if (killerTeam === 'blue') this.blueKills++;
      else this.redKills++;

      const firstBlood = !this.firstBloodClaimed;
      this.firstBloodClaimed = true;
      let multiKill = 1;

      if (killerChamp) {
        killerChamp.kills++;
        killerChamp.killStreak++;
        killerChamp.deathStreak = 0;
        killerChamp.gold += baseKillGold + shutdownBonus + (firstBlood ? 100 : 0);
        this.grantXp(killerChamp, XP_REWARDS.championBase + victim.level * XP_REWARDS.championPerLevel, events);
        if (this.tick - killerChamp.lastKillTick < 300) killerChamp.multiKillCount++;
        else killerChamp.multiKillCount = 1;
        killerChamp.lastKillTick = this.tick;
        multiKill = killerChamp.multiKillCount;

        // Ghost extends by +4s on champion kill
        if (killerChamp.ghostTicks > 0) killerChamp.ghostTicks += 120;

        // Ahri Passive burst heal & R +1 charge!
        if (killerChamp.champion === 'ahri') {
          this.healChampion(killerChamp, Math.round(80 + killerChamp.level * 12 + killerChamp.stats.ap * 0.35), events, true);
          if (killerChamp.ahriRWindowTicks > 0) {
            killerChamp.ahriRCharges = Math.min(3, killerChamp.ahriRCharges + 1);
          }
        }
      }

      // Authentic 50% Assist Pool split evenly across eligible assisters
      const assisters: ChampionEntity[] = [];
      for (const d of victim.lastDamagers) {
        if (d.champId === killerChamp?.id) continue;
        const asst = this.champions.find((c) => c.id === d.champId);
        if (asst && asst.team === killerTeam) assisters.push(asst);
      }
      if (assisters.length > 0) {
        const assistGoldEach = Math.round((baseKillGold * 0.5) / assisters.length);
        for (const asst of assisters) {
          asst.assists++;
          asst.gold += assistGoldEach;
          this.grantXp(asst, 90, events);
        }
      }
      victim.lastDamagers = [];

      events.push({
        type: 'kill_champ',
        tick: this.tick,
        killerName: killerChamp?.playerName ?? 'Turret',
        killerChamp: killerChamp?.champion ?? victim.champion,
        killerTeam,
        victimChamp: victim.champion,
        victimTeam: victim.team,
        firstBlood,
        multiKill,
        bountyGold: shutdownBonus
      });
    } else if (victim.kind === 'minion') {
      const gold = GOLD_REWARDS[victim.minionKind];
      const xp = XP_REWARDS[victim.minionKind];
      if (killerChamp) {
        killerChamp.cs++;
        killerChamp.gold += gold;
        events.push({ type: 'gold', tick: this.tick, champId: killerChamp.id, amount: gold, x: victim.x, y: victim.y });
        if (killerChamp.champion === 'ahri') {
          killerChamp.ahriPassiveCount++;
          if (killerChamp.ahriPassiveCount >= 6) {
            killerChamp.ahriPassiveCount = 0;
            killerChamp.hp = Math.min(killerChamp.maxHp, killerChamp.hp + Math.round(45 + killerChamp.level * 6));
          }
        }
      }
      for (const c of this.champions) {
        if (c.alive && c.team === killerTeam && dist(c.x, c.y, victim.x, victim.y) <= XP_RANGE) {
          this.grantXp(c, xp, events);
        }
      }
    } else if (victim.kind === 'monster') {
      const isDragon = victim.campKind === 'dragon';
      const isBaron = victim.campKind === 'baron';
      const isBuff = victim.campKind === 'blue_buff' || victim.campKind === 'red_buff';
      victim.respawnTick = this.tick + (isDragon ? DRAGON_RESPAWN_TICKS : isBaron ? BARON_RESPAWN_TICKS : CAMP_RESPAWN_TICKS);

      if (killerChamp) {
        killerChamp.cs++;
        const gold = isBaron ? GOLD_REWARDS.baron : isDragon ? GOLD_REWARDS.dragon : isBuff ? GOLD_REWARDS.buffCamp : GOLD_REWARDS.smallCamp;
        killerChamp.gold += gold;
        this.grantXp(killerChamp, isBaron ? XP_REWARDS.baron : isDragon ? XP_REWARDS.dragon : isBuff ? XP_REWARDS.buffCamp : XP_REWARDS.smallCamp, events);
        if (victim.campKind === 'blue_buff') killerChamp.blueBuffTicks = BUFF_DURATION_TICKS;
        if (victim.campKind === 'red_buff') killerChamp.redBuffTicks = BUFF_DURATION_TICKS;
      }

      if (isDragon) {
        if (killerTeam === 'blue') this.blueDragons++;
        else this.redDragons++;
        for (const c of this.champions) if (c.team === killerTeam) this.refreshChampionStats(c);
        events.push({ type: 'objective', tick: this.tick, team: killerTeam, kind: 'dragon', x: victim.x, y: victim.y });
      } else if (isBaron) {
        if (killerTeam === 'blue') this.blueBaronTicks = BARON_BUFF_TICKS;
        else this.redBaronTicks = BARON_BUFF_TICKS;
        for (const c of this.champions) {
          if (c.team === killerTeam) {
            c.baronBuffTicks = BARON_BUFF_TICKS;
            c.gold += 200;
            this.refreshChampionStats(c);
          }
        }
        events.push({ type: 'objective', tick: this.tick, team: killerTeam, kind: 'baron', x: victim.x, y: victim.y });
      }
    } else if (victim.kind === 'structure') {
      if (victim.structureKind === 'inhibitor') {
        victim.respawnTick = this.tick + INHIB_RESPAWN_TICKS;
        events.push({ type: 'objective', tick: this.tick, team: killerTeam, kind: 'inhibitor', x: victim.x, y: victim.y });
      } else if (victim.structureKind === 'turret') {
        for (const c of this.champions) if (c.team === killerTeam) c.gold += GOLD_REWARDS.turret;
        events.push({ type: 'objective', tick: this.tick, team: killerTeam, kind: 'turret', x: victim.x, y: victim.y });
      }
      this.recomputeInvulnerability();
    }
  }

  private cleanupAndCheckEnd(events: SimEvent[]): void {
    this.minions = this.minions.filter((m) => m.alive);
    const blueNexus = this.structures.find((s) => s.team === 'blue' && s.structureKind === 'nexus');
    const redNexus = this.structures.find((s) => s.team === 'red' && s.structureKind === 'nexus');
    if (redNexus && !redNexus.alive) this.matchResult = 'blue_win';
    else if (blueNexus && !blueNexus.alive) this.matchResult = 'red_win';
    if (this.matchResult !== 'ongoing') {
      events.push({ type: 'match_end', tick: this.tick, result: this.matchResult });
    }
  }

  private collectVisionSources(team: Team): VisionSource[] {
    const out: VisionSource[] = [];
    for (const c of this.champions) {
      if (c.alive && c.team === team) {
        out.push({ x: c.x, y: c.y, radius: VISION_RADIUS.champion, bushId: getBushIdAt(c.x, c.y) });
      }
    }
    for (const m of this.minions) {
      if (m.alive && m.team === team) {
        out.push({ x: m.x, y: m.y, radius: VISION_RADIUS.minion, bushId: getBushIdAt(m.x, m.y) });
      }
    }
    for (const s of this.structures) {
      if (s.alive && s.team === team) {
        out.push({ x: s.x, y: s.y, radius: VISION_RADIUS.structure, bushId: null });
      }
    }
    for (const w of this.wards) {
      if (w.alive && w.team === team) {
        out.push({ x: w.x, y: w.y, radius: VISION_RADIUS.ward, bushId: getBushIdAt(w.x, w.y) });
      }
    }
    return out;
  }

  public getTeamSnapshot(team: Team, includeEvents = true): RiftSnapshot {
    const sources = this.collectVisionSources(team);
    const visibleEnemyIds = new Set<number>();

    const champions: ChampionView[] = [];
    for (const c of this.champions) {
      const isAlly = c.team === team;
      const bushId = getBushIdAt(c.x, c.y);
      const vis = isAlly || !c.alive || isPointVisibleToSources(c.x, c.y, bushId, c.revealTicksLeft, sources);
      if (!vis) continue;
      if (!isAlly) visibleEnemyIds.add(c.id);
      champions.push({
        id: c.id,
        slot: c.slot,
        team: c.team,
        role: c.role,
        champion: c.champion,
        isBot: c.isBot,
        playerName: c.playerName,
        x: c.x,
        y: c.y,
        facingX: c.facingX,
        facingY: c.facingY,
        radius: c.radius,
        level: c.level,
        xp: c.xp,
        skillPoints: isAlly ? c.skillPoints : 0,
        ranks: isAlly ? { ...c.ranks } : { q: 0, w: 0, e: 0, r: 0 },
        hp: c.hp,
        maxHp: c.maxHp,
        resource: c.resource,
        maxResource: c.maxResource,
        resourceType: c.resourceType,
        shield: c.shield,
        stats: c.stats,
        alive: c.alive,
        respawnTick: c.respawnTick,
        kills: c.kills,
        deaths: c.deaths,
        assists: c.assists,
        cs: c.cs,
        gold: isAlly ? c.gold : 0,
        items: [...c.items],
        spellD: c.spellD,
        spellF: c.spellF,
        cd: isAlly ? { ...c.cd } : { q: 0, w: 0, e: 0, r: 0, d: 0, f: 0, ward: 0 },
        recalling: c.recallEndTick !== null,
        inBush: bushId !== null,
        garenESpinning: c.garenESpinTicks > 0,
        charmed: c.cc.charmTicks > 0,
        stunned: c.cc.stunTicks > 0,
        rooted: c.cc.rootTicks > 0,
        silenced: c.cc.silenceTicks > 0,
        airborne: c.cc.airborneTicks > 0,
        blueBuff: c.blueBuffTicks > 0,
        redBuff: c.redBuffTicks > 0,
        baronBuff: c.baronBuffTicks > 0,
        leeQMarkActive: isAlly && c.leeQMarkTargetId !== null && c.leeQMarkTicks > 0,
        ahriRCharges: isAlly ? c.ahriRCharges : 0,
        luxEActive: isAlly && c.luxEMarkActiveZoneId !== null,
        garenQActive: c.garenQBuffTicks > 0,
        garenWActive: c.garenWTicks > 0,
        ignited: c.igniteTicks > 0,
        exhausted: c.exhaustTicks > 0,
        ghosting: c.ghostTicks > 0,
        markedByLeeQ: c.markedByLeeQOwnerId !== null && c.markedByLeeQTicks > 0,
        markedByEzrealW: c.markedByEzrealWOwnerId !== null && c.markedByEzrealWTicks > 0,
        markedByLuxP: c.markedByLuxPOwnerId !== null && c.markedByLuxPTicks > 0,
        dashing: c.activeDash !== null
      });
    }

    const minions: MinionView[] = [];
    for (const m of this.minions) {
      if (!m.alive) continue;
      if (m.team !== team && !isPointVisibleToSources(m.x, m.y, getBushIdAt(m.x, m.y), m.revealTicksLeft, sources)) continue;
      minions.push({
        id: m.id,
        lane: m.lane,
        minionKind: m.minionKind,
        team: m.team,
        x: m.x,
        y: m.y,
        radius: m.radius,
        hp: m.hp,
        maxHp: m.maxHp,
        alive: m.alive
      });
    }

    const structures: StructureView[] = this.structures.map((s) => ({
      id: s.id,
      structureKind: s.structureKind,
      tier: s.tier,
      team: s.team,
      lane: s.lane,
      x: s.x,
      y: s.y,
      radius: s.radius,
      hp: s.hp,
      maxHp: s.maxHp,
      alive: s.alive,
      invulnerable: s.invulnerable,
      range: s.range,
      targetId: s.targetId !== null && (s.team === team || champions.some(c => c.id === s.targetId)) ? s.targetId : null
    }));

    const monsters: MonsterView[] = this.monsters.map((mo) => ({
      id: mo.id,
      campId: mo.campId,
      campKind: mo.campKind,
      x: mo.x,
      y: mo.y,
      radius: mo.radius,
      hp: mo.hp,
      maxHp: mo.maxHp,
      alive: mo.alive,
      respawnTick: mo.respawnTick
    }));

    const wards: WardView[] = this.wards
      .filter((w) => w.team === team)
      .map((w) => ({ id: w.id, team: w.team, x: w.x, y: w.y, expiresTick: w.expiresTick }));

    const projectiles: ProjectileView[] = this.projectiles
      .filter((p) => p.team === team || p.kind === 'ezreal_r' || isPointVisibleToSources(p.x, p.y, getBushIdAt(p.x, p.y), 0, sources))
      .map((p) => ({
        id: p.id,
        kind: p.kind,
        team: p.team,
        x: p.x,
        y: p.y,
        dirX: p.dirX,
        dirY: p.dirY,
        radius: p.radius,
        returning: p.returning
      }));

    const zones: ZoneView[] = this.zones
      .filter(z => z.team === team || z.kind !== 'garen_e' || visibleEnemyIds.has(z.ownerId))
      .map((z) => ({
        id: z.id,
        kind: z.kind,
        team: z.team,
        x: z.x,
        y: z.y,
        dirX: z.dirX,
        dirY: z.dirY,
        radius: z.radius,
        length: z.length,
        halfWidth: z.halfWidth,
        expiresTick: z.expiresTick
      }));

    const pings = this.pings.filter((p) => p.team === team);

    const events = includeEvents
      ? this.lastTickEvents.filter((ev) => {
          if (ev.type === 'ping') return ev.team === team;
          if (ev.type === 'cast') return ev.team === team || (visibleEnemyIds.has(ev.champId)
            && isPointVisibleToSources(ev.x, ev.y, getBushIdAt(ev.x, ev.y), 0, sources));
          if (ev.type === 'gold') return champions.some(c => c.team === team && c.id === ev.champId);
          if (ev.type === 'heal' || ev.type === 'turret_aggro') return champions.some(c => c.id === ev.targetId);
          if (ev.type === 'damage') {
            const targetIsVis =
              this.champions.some((c) => c.id === ev.targetId && (c.team === team || visibleEnemyIds.has(c.id))) ||
              minions.some((m) => m.id === ev.targetId) ||
              this.structures.some((s) => s.id === ev.targetId) ||
              this.monsters.some((mo) => mo.id === ev.targetId && isPointVisibleToSources(ev.x, ev.y, getBushIdAt(ev.x, ev.y), 0, sources));
            return targetIsVis;
          }
          if (ev.type === 'vfx') {
            return ev.team === team || isPointVisibleToSources(ev.x, ev.y, getBushIdAt(ev.x, ev.y), 0, sources);
          }
          return true;
        })
      : [];

    return {
      tick: this.tick,
      matchResult: this.matchResult,
      blueKills: this.blueKills,
      redKills: this.redKills,
      blueDragons: this.blueDragons,
      redDragons: this.redDragons,
      blueBaronTicks: this.blueBaronTicks,
      redBaronTicks: this.redBaronTicks,
      lastSeq: { ...this.lastSeq },
      champions,
      minions,
      structures,
      monsters,
      wards,
      projectiles,
      zones,
      pings,
      visionSources: sources,
      events,
      practiceMode: this.practiceMode,
      wavesEnabled: !this.disableWaves
    };
  }
}

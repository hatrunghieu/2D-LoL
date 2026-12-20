import {
  BRIN_Q,
  computePhysicalDamage,
  HERO_SPECS,
  oppositeTeam,
  SCRAP_DAMAGE_PER_UPGRADE,
  SELA_Q,
  TEAM_SPAWN,
  TIDE_LANES,
  TOWER_RANGE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type HeroId,
  type SlotId,
  type Team
} from './constants.js';
import { clamp, dist } from './geometry.js';
import { SeededRng } from './rng.js';
import type { MinionView, PlayerCommand, StructureView, TeamSnapshot } from './types.js';

/**
 * Simple, readable, deterministic duel bot operating strictly on TeamSnapshot
 * observations (no omniscient cheating). Priority order matches FIRST_MATCH.md.
 */
export class BotController {
  public readonly slot: SlotId;
  public readonly team: Team;
  public readonly heroId: HeroId;
  public readonly decisionOffset: number;
  public lastReason = 'init';
  public debugStuckLogs: Array<{ tick: number; startX: number; startY: number; goalX: number; goalY: number }> = [];

  private rng: SeededRng;
  private seq = 0;
  private recoveringToSpawn = false;
  private lastIntent: PlayerCommand['intent'] | null = null;
  private lastCheckTick = 0;
  private lastCheckX = 0;
  private lastCheckY = 0;
  private lastMoveGoalX = 0;
  private lastMoveGoalY = 0;
  private retryActive = false;

  constructor(slot: SlotId, team: Team, heroId: HeroId, decisionOffset: number, rngSeed: number) {
    this.slot = slot;
    this.team = team;
    this.heroId = heroId;
    this.decisionOffset = decisionOffset % 6;
    this.rng = new SeededRng(rngSeed);
  }

  private emit(intent: PlayerCommand['intent'], extra?: { x?: number; y?: number; targetId?: number }): PlayerCommand {
    this.lastIntent = intent;
    this.seq++;
    return {
      slot: this.slot,
      seq: this.seq,
      intent,
      ...extra
    };
  }

  public decide(obs: TeamSnapshot, tick: number): PlayerCommand | null {
    const me = obs.heroes.find((h) => h.slot === this.slot);
    if (!me || !me.alive) {
      this.recoveringToSpawn = false;
      this.lastIntent = null;
      this.lastReason = 'dead';
      return null;
    }

    const spec = HERO_SPECS[this.heroId];
    const spawn = TEAM_SPAWN[this.team];
    const enemyTeam = oppositeTeam(this.team);
    const enemyHero = obs.heroes.find((h) => h.team === enemyTeam && h.alive);
    const enemyTower = obs.structures.find((s) => s.team === enemyTeam && s.structureKind === 'tower' && s.alive);
    const enemyEngine = obs.structures.find((s) => s.team === enemyTeam && s.structureKind === 'engine' && s.alive);
    const ownTower = obs.structures.find((s) => s.team === this.team && s.structureKind === 'tower' && s.alive);

    const enemyMinions = obs.minions.filter((m) => m.alive && m.team === enemyTeam);
    const allyMinions = obs.minions.filter((m) => m.alive && m.team === this.team);

    const hpRatio = me.hp / me.maxHp;
    const targetedByTower = enemyTower ? enemyTower.targetId === me.id || enemyTower.aggroHeroId === me.id : false;

    const myBasicDmg = computePhysicalDamage(
      spec.basic.damage + me.upgrades * SCRAP_DAMAGE_PER_UPGRADE,
      0
    );

    const waveUnderEnemyTower = (struct: StructureView): boolean => {
      const aliveAlliesNear = allyMinions.filter((m) => dist(m.x, m.y, struct.x, struct.y) <= TOWER_RANGE - 20);
      return aliveAlliesNear.length >= 1;
    };

    const inEnemyTowerRange = enemyTower
      ? dist(me.x, me.y, enemyTower.x, enemyTower.y) <= TOWER_RANGE + 25
      : false;

    const isUnsafePoint = (x: number, y: number): boolean => {
      if (!enemyTower) return false;
      if (waveUnderEnemyTower(enemyTower)) return false;
      return dist(x, y, enemyTower.x, enemyTower.y) <= TOWER_RANGE + 40;
    };

    // -------------------------------------------------------------------------
    // Unstuck check (ONLY when executing continuous 'move' orders for 60 ticks)
    // -------------------------------------------------------------------------
    if (this.lastIntent !== 'move') {
      this.lastCheckTick = tick;
      this.lastCheckX = me.x;
      this.lastCheckY = me.y;
      this.retryActive = false;
    } else if (tick - this.lastCheckTick >= 60) {
      const moved = dist(me.x, me.y, this.lastCheckX, this.lastCheckY);
      const goalDist = dist(me.x, me.y, this.lastMoveGoalX, this.lastMoveGoalY);
      if (moved < 20 && goalDist > 80 && me.pendingCast === null && !me.sliding) {
        if (this.retryActive) {
          this.debugStuckLogs.push({
            tick,
            startX: me.x,
            startY: me.y,
            goalX: this.lastMoveGoalX,
            goalY: this.lastMoveGoalY
          });
          this.retryActive = false;
        } else {
          this.retryActive = true;
          const activeStrip = TIDE_LANES[obs.activeTide];
          const detourY = me.y < 1200 ? activeStrip.y1 + 60 : 1200;
          this.lastCheckTick = tick;
          this.lastCheckX = me.x;
          this.lastCheckY = me.y;
          this.lastReason = 'unstuck_replan';
          return this.emit('move', {
            x: clamp(this.lastMoveGoalX, 80, WORLD_WIDTH - 80),
            y: clamp(detourY, 120, WORLD_HEIGHT - 120)
          });
        }
      } else {
        this.retryActive = false;
      }
      this.lastCheckTick = tick;
      this.lastCheckX = me.x;
      this.lastCheckY = me.y;
    }

    // -------------------------------------------------------------------------
    // Priority 1: Low HP or tower aggro -> retreat (except free kills/finishes)
    // -------------------------------------------------------------------------
    if (targetedByTower && enemyTower) {
      this.lastReason = 'retreat_tower_aggro';
      const dir = this.team === 'west' ? -1 : 1;
      const rx = clamp(enemyTower.x + dir * (TOWER_RANGE + 140), 120, WORLD_WIDTH - 120);
      this.lastMoveGoalX = rx;
      this.lastMoveGoalY = 1200;
      return this.emit('move', { x: rx, y: 1200 });
    }

    const canFinishKill =
      enemyHero !== undefined &&
      !isUnsafePoint(enemyHero.x, enemyHero.y) &&
      dist(me.x, me.y, enemyHero.x, enemyHero.y) <= spec.basic.reach + 150 &&
      enemyHero.hp <= myBasicDmg * 2 + 95 &&
      me.hp > 140;

    const canFinishEngine =
      enemyHero === undefined &&
      enemyEngine !== undefined &&
      !enemyEngine.locked &&
      !enemyEngine.backdoorProtected &&
      me.hp > 180;

    const enemyDeadPushOk = enemyHero === undefined && me.hp > 180;
    const convertKillToEngine =
      enemyHero === undefined &&
      enemyEngine !== undefined &&
      !enemyEngine.locked &&
      me.hp > 220;

    if (hpRatio < 0.25 && !canFinishKill && !canFinishEngine && !enemyDeadPushOk) {
      this.recoveringToSpawn = true;
    }
    if (this.recoveringToSpawn && (canFinishKill || canFinishEngine || convertKillToEngine)) {
      this.recoveringToSpawn = false;
    }
    if (this.recoveringToSpawn) {
      if (hpRatio >= 0.8) {
        this.recoveringToSpawn = false;
      } else {
        this.lastReason = 'retreat_heal';
        this.lastMoveGoalX = spawn.x;
        this.lastMoveGoalY = spawn.y;
        return this.emit('move', { x: spawn.x, y: spawn.y });
      }
    }

    // Never cancel an in-flight basic attack when not retreating
    if (me.pendingAttack !== null) {
      this.lastReason = 'finish_attack';
      return null;
    }

    // -------------------------------------------------------------------------
    // Priority 2: Last hit, lethal chase, push structures, hero trading
    // -------------------------------------------------------------------------
    // 2a. Available last hit in reach (and not suicide-diving tower)
    const killable = enemyMinions
      .filter((m) => m.hp <= myBasicDmg && dist(me.x, me.y, m.x, m.y) <= spec.basic.reach + 60 && !isUnsafePoint(m.x, m.y))
      .sort((a, b) => {
        const da = dist(me.x, me.y, a.x, a.y);
        const db = dist(me.x, me.y, b.x, b.y);
        if (Math.abs(da - db) > 1e-3) return da - db;
        return this.rng.nextFloat() < 0.5 ? -1 : 1;
      });
    if (killable[0]) {
      this.lastReason = 'last_hit';
      return this.emit('attack', { targetId: killable[0].id });
    }

    // 2b. Lethal / Low-HP chase to secure kill and open an uncontested push
    if (enemyHero) {
      const dHero = dist(me.x, me.y, enemyHero.x, enemyHero.y);
      const enemyInTower = enemyTower ? dist(enemyHero.x, enemyHero.y, enemyTower.x, enemyTower.y) <= TOWER_RANGE + 15 : false;
      const qRange = this.heroId === 'brin' ? BRIN_Q.length - 10 : SELA_Q.range - 40;
      const lowHpTarget = enemyHero.hp / enemyHero.maxHp < 0.35;

      if (lowHpTarget && hpRatio >= 0.35 && !enemyInTower && !inEnemyTowerRange && dHero <= 950) {
        if (this.heroId === 'brin' && me.wCooldown === 0 && dHero <= 280) {
          this.lastReason = 'brin_w_shield';
          return this.emit('cast_w', { x: me.x, y: me.y });
        }
        if (me.qCooldown === 0 && dHero <= qRange) {
          this.lastReason = 'cast_q_chase';
          return this.emit('cast_q', { x: enemyHero.x, y: enemyHero.y });
        }
        this.lastReason = 'chase_kill';
        return this.emit('attack', { targetId: enemyHero.id });
      }
    }

    // 2c. Push structures decisively whenever a friendly wave supports it
    if (enemyTower && waveUnderEnemyTower(enemyTower) && !targetedByTower) {
      this.lastReason = 'push_tower';
      this.lastMoveGoalX = enemyTower.x;
      this.lastMoveGoalY = enemyTower.y;
      return this.emit('attack', { targetId: enemyTower.id });
    }

    if (enemyEngine && !enemyEngine.locked && (!enemyEngine.backdoorProtected || enemyEngine.hp <= 220)) {
      const nearbyEnemies = enemyMinions.filter((m) => dist(me.x, me.y, m.x, m.y) <= 260);
      if (nearbyEnemies.length >= 2 && me.qCooldown === 0) {
        const front = nearbyEnemies[0]!;
        this.lastReason = 'cast_q_engine_clear';
        return this.emit('cast_q', { x: front.x, y: front.y });
      }
      this.lastReason = 'push_engine';
      this.lastMoveGoalX = enemyEngine.x;
      this.lastMoveGoalY = enemyEngine.y;
      return this.emit('attack', { targetId: enemyEngine.id });
    }

    // 2d. Normal hero trading (outside hostile tower range unless lethal finish)
    if (enemyHero) {
      const dHero = dist(me.x, me.y, enemyHero.x, enemyHero.y);
      const enemyInTower = enemyTower ? dist(enemyHero.x, enemyHero.y, enemyTower.x, enemyTower.y) <= TOWER_RANGE + 15 : false;
      const lethalFinish = enemyHero.hp <= 150;
      const canPokeHero = (!inEnemyTowerRange && !enemyInTower) || lethalFinish;
      const tankingBigWave =
        enemyMinions.filter((m) => dist(m.x, m.y, me.x, me.y) <= 300).length >= 4 &&
        allyMinions.filter((m) => dist(m.x, m.y, me.x, me.y) <= 380).length === 0;

      // Sela W: slide away when Brin gets within 200
      if (this.heroId === 'sela' && me.wCooldown === 0 && dHero <= 200) {
        const dx = me.x - enemyHero.x;
        const dy = me.y - enemyHero.y;
        const len = Math.hypot(dx, dy) || 1;
        const wx = clamp(me.x + (dx / len) * 240, 100, WORLD_WIDTH - 100);
        const wy = clamp(me.y + (dy / len) * 240, 100, WORLD_HEIGHT - 100);
        this.lastReason = 'sela_w_kite';
        return this.emit('cast_w', { x: wx, y: wy });
      }

      // Brin W: shield when trading close
      if (this.heroId === 'brin' && me.wCooldown === 0 && dHero <= 280) {
        this.lastReason = 'brin_w_shield';
        return this.emit('cast_w', { x: me.x, y: me.y });
      }

      // Cast Q if ready and enemy hero in Q range without drawing tower aggro
      const qRange = this.heroId === 'brin' ? BRIN_Q.length - 10 : SELA_Q.range - 40;
      if (me.qCooldown === 0 && dHero <= qRange && canPokeHero) {
        this.lastReason = 'cast_q_hero';
        return this.emit('cast_q', { x: enemyHero.x, y: enemyHero.y });
      }

      // Basic attack / engage exposed enemy hero outside hostile tower range
      const engageRange = this.heroId === 'brin' ? 380 : spec.basic.reach + 40;
      if (dHero <= engageRange && canPokeHero && !tankingBigWave) {
        this.lastReason = 'attack_hero';
        return this.emit('attack', { targetId: enemyHero.id });
      }
    }

    // -------------------------------------------------------------------------
    // Priority 3: Clear wave (with Q/W when clustered & safe) or follow wave
    // -------------------------------------------------------------------------
    const dir = this.team === 'west' ? 1 : -1;
    const safeEnemyMinions: MinionView[] = enemyMinions.filter((m) => !isUnsafePoint(m.x, m.y));
    if (safeEnemyMinions.length > 0) {
      safeEnemyMinions.sort((a, b) => dist(me.x, me.y, a.x, a.y) - dist(me.x, me.y, b.x, b.y));
      const target = safeEnemyMinions[0]!;

      if (
        this.heroId === 'brin' &&
        me.wCooldown === 0 &&
        safeEnemyMinions.length >= 3 &&
        hpRatio < 0.75 &&
        dist(me.x, me.y, target.x, target.y) <= 220
      ) {
        this.lastReason = 'brin_w_wave';
        return this.emit('cast_w', { x: me.x, y: me.y });
      }

      const qWaveRange = this.heroId === 'brin' ? BRIN_Q.length - 20 : SELA_Q.range - 120;
      if (
        me.qCooldown === 0 &&
        safeEnemyMinions.length >= 2 &&
        dist(me.x, me.y, target.x, target.y) <= qWaveRange &&
        !inEnemyTowerRange
      ) {
        this.lastReason = 'cast_q_wave';
        return this.emit('cast_q', { x: target.x, y: target.y });
      }
      this.lastReason = 'attack_minion';
      this.lastMoveGoalX = target.x;
      this.lastMoveGoalY = target.y;
      return this.emit('attack', { targetId: target.id });
    }

    // Otherwise follow friendly wave or advance carefully toward lane center / safe tower edge
    if (allyMinions.length > 0) {
      const front = allyMinions.reduce((best, m) =>
        dir === 1 ? (m.x > best.x ? m : best) : m.x < best.x ? m : best
      );
      let gx = front.x - dir * 110;
      if (enemyTower && !waveUnderEnemyTower(enemyTower)) {
        const safeLimit = enemyTower.x - dir * (TOWER_RANGE + 110);
        gx = dir === 1 ? Math.min(gx, safeLimit) : Math.max(gx, safeLimit);
      }
      this.lastReason = 'follow_wave';
      this.lastMoveGoalX = gx;
      this.lastMoveGoalY = 1200;
      return this.emit('move', { x: gx, y: 1200 });
    }

    // No minions on map yet: stage near own tower / center line
    let targetX = 3200 - dir * 180;
    if (enemyTower) {
      const safeLimit = enemyTower.x - dir * (TOWER_RANGE + 140);
      targetX = dir === 1 ? Math.min(targetX, safeLimit) : Math.max(targetX, safeLimit);
    } else if (ownTower) {
      targetX = ownTower.x + dir * 240;
    }
    this.lastReason = 'advance_lane';
    this.lastMoveGoalX = targetX;
    this.lastMoveGoalY = 1200;
    return this.emit('move', { x: targetX, y: 1200 });
  }
}

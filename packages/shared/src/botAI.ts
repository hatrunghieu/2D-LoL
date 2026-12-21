import { CHAMPION_SPECS } from './champions.js';
import {
  FOUNTAIN_SHOP_RADIUS,
  getTeamFountain,
  JINX_FISHBONES_RANGE_BONUS,
  oppositeTeam,
  RFC_RANGE_BONUS,
  THRESH_BOX_RADIUS,
  TICK_RATE,
  TURRET_RANGE,
  YASUO_Q3_RANGE,
  type BotDifficulty,
  type ChampionId,
  type Lane,
  type Role,
  type SlotId,
  type Team
} from './constants.js';
import { dist } from './geometry.js';
import { computePurchasePlan, ITEM_BY_ID, RECOMMENDED_ITEMS } from './items.js';
import { LANE_WAYPOINTS } from './riftMap.js';
import type { AbilityKey, PlayerCommand, RiftSnapshot } from './types.js';

const STARTER_IDS = new Set(['dorans_blade', 'dorans_ring', 'dorans_shield', 'jungle_blade', 'support_atlas']);

/**
 * Role-aware 5v5 Summoner's Rift Bot AI with Easy / Normal / Hard difficulties:
 * - Component-aware shopping (auto-deducts owned components & sells Doran's starters when 6/6 full)
 * - Bespoke combos for all 10 champions (incl. Yasuo Wind Wall, Darius dunk reset, Yi Q/R, Jinx Switcheroo, Thresh hook/lantern)
 * - Hard bots sidestep incoming skillshots and lead-aim projectiles using enemy velocity estimates
 * - Junglers clear Blue/Wolves/Raptors/Red, contest Dragon/Baron, and Smite objectives
 */
export class RiftBotAI {
  public readonly slot: SlotId;
  public readonly team: Team;
  public readonly role: Role;
  public readonly champion: ChampionId;
  public readonly difficulty: BotDifficulty;
  private seq = 0;
  private campIndex = 0;
  private recallingLow = false;
  private offset: number;
  private lastEnemyPos = new Map<number, { x: number; y: number; tick: number }>();

  constructor(
    slot: SlotId,
    team: Team,
    role: Role,
    champion: ChampionId,
    offset: number,
    difficulty: BotDifficulty = 'normal'
  ) {
    this.slot = slot;
    this.team = team;
    this.role = role;
    this.champion = champion;
    this.offset = offset;
    this.difficulty = difficulty;
  }

  private emit(intent: PlayerCommand['intent'], extra?: Partial<PlayerCommand>): PlayerCommand {
    this.seq++;
    return { slot: this.slot, seq: this.seq, intent, ...extra };
  }

  public shouldThink(tick: number): boolean {
    const cadence = this.difficulty === 'hard' ? 6 : this.difficulty === 'normal' ? 10 : 16;
    return (tick + this.offset) % cadence === 0;
  }

  private aimAt(
    me: { x: number; y: number },
    enemy: { id: number; x: number; y: number },
    tick: number,
    projectileSpeed = 1450
  ): { x: number; y: number } {
    if (this.difficulty === 'easy') return { x: enemy.x, y: enemy.y };
    const prev = this.lastEnemyPos.get(enemy.id);
    if (!prev || tick <= prev.tick || tick - prev.tick > 30) return { x: enemy.x, y: enemy.y };
    const dt = (tick - prev.tick) / TICK_RATE;
    const vx = (enemy.x - prev.x) / dt;
    const vy = (enemy.y - prev.y) / dt;
    const d = dist(me.x, me.y, enemy.x, enemy.y);
    const travel = Math.min(this.difficulty === 'hard' ? 0.35 : 0.18, d / Math.max(400, projectileSpeed));
    return { x: enemy.x + vx * travel, y: enemy.y + vy * travel };
  }

  private findIncomingSkillshot(
    me: { x: number; y: number; radius: number },
    obs: RiftSnapshot
  ): { x: number; y: number; dx: number; dy: number } | null {
    for (const p of obs.projectiles) {
      if (p.team === this.team || p.kind === 'homing' || p.kind === 'lux_w') continue;
      const toMeX = me.x - p.x;
      const toMeY = me.y - p.y;
      const d = Math.hypot(toMeX, toMeY);
      if (d > 680 || d < 10) continue;
      const dirLen = Math.hypot(p.dirX, p.dirY) || 1;
      const dx = p.dirX / dirLen;
      const dy = p.dirY / dirLen;
      const fwd = toMeX * dx + toMeY * dy;
      if (fwd < 0 || fwd > 620) continue;
      const perp = Math.abs(toMeX * -dy + toMeY * dx);
      if (perp <= me.radius + p.radius + 55) {
        return { x: p.x, y: p.y, dx, dy };
      }
    }
    return null;
  }

  public decide(obs: RiftSnapshot, tick: number): PlayerCommand[] {
    const out: PlayerCommand[] = [];
    const me = obs.champions.find((c) => c.slot === this.slot);
    if (!me) return out;
    // A replacement bot continues the slot's existing command stream.
    this.seq = Math.max(this.seq, obs.lastSeq[this.slot] ?? 0);

    const enemyTeam = oppositeTeam(this.team);
    const enemyChamps = obs.champions.filter((c) => c.alive && c.team === enemyTeam);
    // Compute aim positions before updating cached velocities
    const aims = new Map<number, { x: number; y: number }>();
    for (const e of enemyChamps) {
      aims.set(e.id, this.aimAt(me, e, tick));
    }
    for (const e of enemyChamps) {
      this.lastEnemyPos.set(e.id, { x: e.x, y: e.y, tick });
    }

    // 1. Auto-level abilities (R > Q > E > W)
    if (me.skillPoints > 0) {
      const priority: AbilityKey[] = this.champion === 'darius' ? ['r', 'q', 'e', 'w'] : this.champion === 'thresh' ? ['r', 'q', 'e', 'w'] : ['r', 'q', 'e', 'w'];
      for (const k of priority) {
        const maxR =
          k === 'r'
            ? me.level >= 16
              ? 3
              : me.level >= 11
                ? 2
                : me.level >= 6
                  ? 1
                  : 0
            : Math.min(5, Math.ceil(me.level / 2));
        if (me.ranks[k] < maxR) {
          out.push(this.emit('level_up', { ability: k }));
          break;
        }
      }
    }

    // 2. Component-aware shopping in fountain (auto-deducts recipes & sells starter when 6/6 full)
    const fountain = getTeamFountain(this.team);
    const inFountain = !me.alive || dist(me.x, me.y, fountain.x, fountain.y) <= FOUNTAIN_SHOP_RADIUS;
    if (inFountain) {
      const build = RECOMMENDED_ITEMS[this.champion];
      for (const id of build) {
        if (me.items.includes(id)) continue;
        const spec = ITEM_BY_ID[id];
        if (!spec) continue;
        const plan = computePurchasePlan(me.items, id);
        if (plan.ok && me.gold >= plan.cost) {
          out.push(this.emit('buy_item', { itemId: id }));
          break;
        }
        // Full 6/6 inventory? Sell a starter item to make room for a Legendary
        if (!plan.ok && plan.reason === 'Inventory full' && spec.tier === 'legendary') {
          const starterSlot = me.items.findIndex((x) => x !== null && STARTER_IDS.has(x));
          if (starterSlot !== -1) {
            const sellVal = Math.round((ITEM_BY_ID[me.items[starterSlot]!]?.cost ?? 0) * 0.7);
            if (me.gold + sellVal >= spec.cost) {
              out.push(this.emit('sell_item', { itemSlot: starterSlot }));
              break;
            }
          }
        }
        // If we cannot afford the full legendary yet, buy an affordable missing component on Normal/Hard
        if (this.difficulty !== 'easy' && spec.recipe && spec.recipe.length > 0) {
          let boughtComp = false;
          for (const cid of spec.recipe) {
            if (me.items.includes(cid)) continue;
            const cPlan = computePurchasePlan(me.items, cid);
            if (cPlan.ok && me.gold >= cPlan.cost) {
              out.push(this.emit('buy_item', { itemId: cid }));
              boughtComp = true;
              break;
            }
          }
          if (boughtComp) break;
        }
      }
    }

    if (!me.alive) {
      this.recallingLow = false;
      return out;
    }

    if (me.recalling) return out;
    if (me.stasis) return out;

    const hpRatio = me.hp / me.maxHp;

    // 2b. Active defensive items (Zhonya's Hourglass & Locket of the Iron Solari)
    const zhonyaSlot = me.items.findIndex((id) => id === 'zhonyas');
    if (zhonyaSlot !== -1 && hpRatio < 0.22 && enemyChamps.some((e) => dist(me.x, me.y, e.x, e.y) < 520)) {
      out.push(this.emit('use_item', { itemSlot: zhonyaSlot }));
    }
    const locketSlot = me.items.findIndex((id) => id === 'locket');
    if (locketSlot !== -1 && me.locketCd <= 0 && hpRatio < 0.45 && enemyChamps.some((e) => dist(me.x, me.y, e.x, e.y) < 620)) {
      out.push(this.emit('use_item', { itemSlot: locketSlot }));
    }

    // 2c. Incoming skillshot reaction (Yasuo Wind Wall or Hard-bot sidestep)
    const incoming = this.findIncomingSkillshot(me, obs);
    if (incoming) {
      if (this.champion === 'yasuo' && me.ranks.w > 0 && me.cd.w === 0 && this.difficulty !== 'easy') {
        out.push(this.emit('cast_w', { x: incoming.x, y: incoming.y }));
      } else if (this.difficulty === 'hard' && hpRatio < 0.95) {
        const px = -incoming.dy;
        const py = incoming.dx;
        const sign = (me.x - incoming.x) * px + (me.y - incoming.y) * py >= 0 ? 1 : -1;
        out.push(this.emit('move', { x: me.x + px * sign * 170, y: me.y + py * sign * 170 }));
        return out;
      }
    }

    // 3. Retreat & heal if critically low (use Recall when safely away from enemies)
    const threats = enemyChamps.filter((e) => dist(me.x, me.y, e.x, e.y) < 920);
    const losingFight = threats.some((e) => e.hp / e.maxHp > hpRatio + 0.2);
    if (hpRatio < 0.24 || (hpRatio < 0.38 && losingFight)) this.recallingLow = true;
    if (this.recallingLow) {
      if (hpRatio >= 0.85) {
        this.recallingLow = false;
      } else {
        if (!threats.length && !inFountain) {
          out.push(this.emit('recall'));
          return out;
        }
        if (!inFountain && threats.some((e) => dist(me.x, me.y, e.x, e.y) < 400)) {
          if (me.spellD === 'flash' && me.cd.d === 0) out.push(this.emit('cast_d', fountain));
          else if (me.spellF === 'flash' && me.cd.f === 0) out.push(this.emit('cast_f', fountain));
        }
        out.push(this.emit('move', { x: fountain.x, y: fountain.y }));
        return out;
      }
    }

    // Check turret aggro
    const enemyTurrets = obs.structures.filter((s) => s.alive && s.team === enemyTeam && s.structureKind === 'turret');
    const aggroTurret = enemyTurrets.find((t) => t.targetId === me.id);
    if (aggroTurret) {
      const dx = fountain.x - me.x;
      const dy = fountain.y - me.y;
      const d = Math.hypot(dx, dy) || 1;
      out.push(this.emit('move', { x: me.x + (dx / d) * 320, y: me.y + (dy / d) * 320 }));
      return out;
    }

    const spec = CHAMPION_SPECS[this.champion];
    const enemyMinions = obs.minions.filter((m) => m.alive && m.team === enemyTeam);
    const allyMinions = obs.minions.filter((m) => m.alive && m.team === this.team);

    // Regroup under a friendly tower instead of returning alone into a duo.
    if (threats.length >= 2) {
      const allies = obs.champions.filter((c) => c.alive && c.team === this.team && dist(me.x, me.y, c.x, c.y) < 850);
      const cover = obs.structures
        .filter((s) => s.team === this.team && s.alive && s.structureKind === 'turret')
        .sort((a, b) => dist(me.x, me.y, a.x, a.y) - dist(me.x, me.y, b.x, b.y))[0];
      if (threats.length > allies.length && cover && dist(me.x, me.y, cover.x, cover.y) > 230) {
        out.push(this.emit('move', { x: cover.x, y: cover.y }));
        return out;
      }
    }

    const underUnsafeTurret = (x: number, y: number): boolean => {
      for (const t of enemyTurrets) {
        if (dist(x, y, t.x, t.y) <= TURRET_RANGE + 20) {
          const minionsInside = allyMinions.some((m) => dist(m.x, m.y, t.x, t.y) <= TURRET_RANGE - 20);
          if (!minionsInside) return true;
        }
      }
      return false;
    };

    // Thresh W lantern save for low-HP nearby ally
    if (this.champion === 'thresh' && me.ranks.w > 0 && me.cd.w === 0) {
      const hurtAlly = obs.champions.find(
        (a) => a.alive && a.team === this.team && a.id !== me.id && a.hp / a.maxHp < 0.35 && dist(me.x, me.y, a.x, a.y) <= 700
      );
      if (hurtAlly) out.push(this.emit('cast_w', { x: hurtAlly.x, y: hurtAlly.y }));
    }

    // 4. Opportunistic enemy champion combo when safe
    const nearEnemy = enemyChamps
      .filter((e) => !underUnsafeTurret(e.x, e.y) && dist(me.x, me.y, e.x, e.y) <= 840)
      .sort((a, b) => dist(me.x, me.y, a.x, a.y) - dist(me.x, me.y, b.x, b.y))[0];

    if (nearEnemy && !underUnsafeTurret(me.x, me.y)) {
      const d = dist(me.x, me.y, nearEnemy.x, nearEnemy.y);
      const enemyHpRatio = nearEnemy.hp / nearEnemy.maxHp;
      const aim = aims.get(nearEnemy.id) ?? { x: nearEnemy.x, y: nearEnemy.y };

      // Smart Summoner Spell usage (Heal / Ignite / Exhaust / Ghost)
      for (const [spell, cdKey, intent] of [
        [me.spellD, 'd', 'cast_d'],
        [me.spellF, 'f', 'cast_f']
      ] as const) {
        if (me.cd[cdKey] > 0) continue;
        if (spell === 'heal' && hpRatio < 0.35 && d <= 650) {
          out.push(this.emit(intent));
        } else if (spell === 'ignite' && enemyHpRatio < 0.35 && d <= 500) {
          out.push(this.emit(intent, { targetId: nearEnemy.id }));
        } else if (spell === 'exhaust' && hpRatio < 0.65 && d <= 480) {
          out.push(this.emit(intent, { targetId: nearEnemy.id }));
        } else if (spell === 'ghost' && hpRatio > 0.5 && enemyHpRatio < 0.45 && d >= 320 && d <= 700) {
          out.push(this.emit(intent));
        }
      }

      if (this.champion === 'garen') {
        if (me.ranks.r > 0 && me.cd.r === 0 && enemyHpRatio < 0.35 && d <= 400) {
          out.push(this.emit('cast_r', { targetId: nearEnemy.id }));
          return out;
        }
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= 450) out.push(this.emit('cast_q', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.w > 0 && me.cd.w === 0 && d <= 320 && hpRatio < 0.8) out.push(this.emit('cast_w'));
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= 210) out.push(this.emit('cast_e'));
      } else if (this.champion === 'darius') {
        if (me.ranks.r > 0 && me.cd.r === 0 && d <= spec.abilities.r.range + 25 && (enemyHpRatio < 0.32 || ((nearEnemy.dariusBleed ?? 0) >= 4 && enemyHpRatio < 0.48))) {
          out.push(this.emit('cast_r', { targetId: nearEnemy.id }));
          return out;
        }
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= spec.abilities.e.range + 15 && d > 170) out.push(this.emit('cast_e', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.w > 0 && me.cd.w === 0 && d <= spec.abilities.w.range + 20) out.push(this.emit('cast_w'));
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= spec.abilities.q.range + 25) out.push(this.emit('cast_q'));
      } else if (this.champion === 'ahri') {
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= 750) out.push(this.emit('cast_e', { x: aim.x, y: aim.y }));
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= 720) out.push(this.emit('cast_q', { x: aim.x, y: aim.y }));
        if (me.ranks.w > 0 && me.cd.w === 0 && d <= spec.abilities.w.range) out.push(this.emit('cast_w'));
      } else if (this.champion === 'yasuo') {
        if (me.ranks.r > 0 && me.cd.r === 0 && nearEnemy.airborne && d <= spec.abilities.r.range) {
          out.push(this.emit('cast_r', { targetId: nearEnemy.id }));
          return out;
        }
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= (me.yasuoQ3Ready ? YASUO_Q3_RANGE - 60 : spec.abilities.q.range + 10)) {
          out.push(this.emit('cast_q', { x: aim.x, y: aim.y }));
        }
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= spec.abilities.e.range + 10 && d > 140 && hpRatio > 0.45) {
          out.push(this.emit('cast_e', { targetId: nearEnemy.id }));
        }
      } else if (this.champion === 'ezreal') {
        if (me.ranks.w > 0 && me.cd.w === 0 && d <= 800) out.push(this.emit('cast_w', { x: aim.x, y: aim.y }));
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= 820) out.push(this.emit('cast_q', { x: aim.x, y: aim.y }));
        if (me.ranks.e > 0 && me.cd.e === 0 && d < 260) {
          out.push(this.emit('cast_e', { x: me.x + (me.x - nearEnemy.x), y: me.y + (me.y - nearEnemy.y) }));
        }
      } else if (this.champion === 'jinx') {
        if (me.ranks.q > 0 && me.cd.q === 0) {
          const wantFishbones = d > spec.attackRange && me.resource > 80;
          if (wantFishbones !== Boolean(me.jinxFishbones)) out.push(this.emit('cast_q'));
        }
        if (me.ranks.w > 0 && me.cd.w === 0 && d <= 900) out.push(this.emit('cast_w', { x: aim.x, y: aim.y }));
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= spec.abilities.e.range) out.push(this.emit('cast_e', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.r > 0 && me.cd.r === 0 && enemyHpRatio < 0.3 && d > 360) {
          out.push(this.emit('cast_r', { x: aim.x, y: aim.y }));
        }
      } else if (this.champion === 'lux') {
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= 820) out.push(this.emit('cast_q', { x: aim.x, y: aim.y }));
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= 780) out.push(this.emit('cast_e', { x: aim.x, y: aim.y }));
        if (me.ranks.r > 0 && me.cd.r === 0 && enemyHpRatio < 0.4 && d <= 1600) {
          out.push(this.emit('cast_r', { x: aim.x, y: aim.y }));
        }
        if (me.ranks.w > 0 && me.cd.w === 0 && hpRatio < 0.7) out.push(this.emit('cast_w', { x: nearEnemy.x, y: nearEnemy.y }));
      } else if (this.champion === 'thresh') {
        if (me.threshQRecast && hpRatio > 0.55) {
          out.push(this.emit('cast_q'));
        } else if (me.ranks.q > 0 && me.cd.q === 0 && d <= 780) {
          out.push(this.emit('cast_q', { x: aim.x, y: aim.y }));
        }
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= spec.abilities.e.range + 10) out.push(this.emit('cast_e', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.r > 0 && me.cd.r === 0 && d <= THRESH_BOX_RADIUS - 10 && enemyHpRatio < 0.85) out.push(this.emit('cast_r'));
      } else if (this.champion === 'lee_sin') {
        if (me.leeQMarkActive) {
          out.push(this.emit('cast_q'));
        } else if (me.ranks.q > 0 && me.cd.q === 0 && d <= 750) {
          out.push(this.emit('cast_q', { x: aim.x, y: aim.y }));
        }
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= spec.abilities.e.range - 15) out.push(this.emit('cast_e'));
        if (me.ranks.w > 0 && me.cd.w === 0 && hpRatio < 0.75) out.push(this.emit('cast_w', { x: me.x, y: me.y }));
      } else if (this.champion === 'master_yi') {
        if (me.ranks.r > 0 && me.cd.r === 0 && d <= 520 && hpRatio > 0.45) out.push(this.emit('cast_r'));
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= 300) out.push(this.emit('cast_e'));
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= spec.abilities.q.range) out.push(this.emit('cast_q', { targetId: nearEnemy.id }));
        if (me.ranks.w > 0 && me.cd.w === 0 && hpRatio < 0.4) out.push(this.emit('cast_w'));
      }

      const effectiveReach =
        spec.attackRange +
        (this.champion === 'jinx' && me.jinxFishbones ? JINX_FISHBONES_RANGE_BONUS : 0) +
        (me.rfcReady ? RFC_RANGE_BONUS : 0);
      if (d <= effectiveReach + 140) {
        out.push(this.emit('attack', { targetId: nearEnemy.id }));
        return out;
      }
    }

    // 5. Jungler route (Lee Sin, Master Yi, etc.)
    if (this.role === 'jungle' && tick < 12 * 60 * 30) {
      const side = this.team === 'blue' ? '_b' : '_r';
      const order = [`blue_sentinel${side}`, `gromp${side}`, `wolves${side}`, `raptors${side}`, `red_bramble${side}`, `krugs${side}`, 'scuttler_top', 'scuttler_bot', 'dragon', 'baron'];
      for (let i = 0; i < order.length; i++) {
        const cid = order[(this.campIndex + i) % order.length]!;
        const mo = obs.monsters.find((m) => m.campId === cid && m.alive);
        if (mo) {
          if (mo.campKind === 'baron' && me.level < 10) continue;
          if (mo.campKind === 'dragon' && me.level < 5) continue;
          const d = dist(me.x, me.y, mo.x, mo.y);
          if (d <= 650) {
            if (this.champion === 'lee_sin') {
              if (me.leeQMarkActive) out.push(this.emit('cast_q'));
              else if (me.ranks.q > 0 && me.cd.q === 0) out.push(this.emit('cast_q', { x: mo.x, y: mo.y }));
              if (me.ranks.e > 0 && me.cd.e === 0 && d <= 260) out.push(this.emit('cast_e'));
              if (me.ranks.w > 0 && me.cd.w === 0 && hpRatio < 0.8) out.push(this.emit('cast_w', { x: me.x, y: me.y }));
            } else if (this.champion === 'master_yi') {
              if (me.ranks.q > 0 && me.cd.q === 0) out.push(this.emit('cast_q', { targetId: mo.id }));
              if (me.ranks.e > 0 && me.cd.e === 0 && d <= 220) out.push(this.emit('cast_e'));
              if (me.ranks.w > 0 && me.cd.w === 0 && hpRatio < 0.55) out.push(this.emit('cast_w'));
            }
            if (me.spellF === 'smite' && me.cd.f === 0 && mo.hp <= 450 + me.level * 35 && d <= 470) {
              out.push(this.emit('cast_f', { targetId: mo.id }));
            } else if (me.spellD === 'smite' && me.cd.d === 0 && mo.hp <= 450 + me.level * 35 && d <= 470) {
              out.push(this.emit('cast_d', { targetId: mo.id }));
            }
            out.push(this.emit('attack', { targetId: mo.id }));
            return out;
          } else {
            out.push(this.emit('move', { x: mo.x, y: mo.y }));
            return out;
          }
        }
      }
      this.campIndex = (this.campIndex + 1) % 4;
    }

    // 6. Push unlocked enemy structures when wave supports it
    const enemyStructs = obs.structures
      .filter((s) => s.alive && s.team === enemyTeam && !s.invulnerable)
      .sort((a, b) => dist(me.x, me.y, a.x, a.y) - dist(me.x, me.y, b.x, b.y));
    const pushTarget = enemyStructs.find((s) => {
      if (s.structureKind !== 'turret') return dist(me.x, me.y, s.x, s.y) <= 950;
      const waveHere = allyMinions.some((m) => dist(m.x, m.y, s.x, s.y) <= TURRET_RANGE - 20);
      return waveHere && dist(me.x, me.y, s.x, s.y) <= 900;
    });
    if (pushTarget) {
      out.push(this.emit('attack', { targetId: pushTarget.id }));
      return out;
    }

    // 7. Last hit / farm nearest safe minion in lane
    const lane: Lane = this.role === 'top' ? 'top' : this.role === 'mid' ? 'mid' : 'bot';
    const safeMinions = enemyMinions
      .filter((m) => !underUnsafeTurret(m.x, m.y) && dist(me.x, me.y, m.x, m.y) <= 820)
      .sort((a, b) => a.hp - b.hp);
    if (safeMinions[0]) {
      out.push(this.emit('attack', { targetId: safeMinions[0].id }));
      return out;
    }

    // Follow the leading wave past the midpoint. Stage just behind it so
    // minions enter turret range first, and fall back when the wave dies.
    const wps = LANE_WAYPOINTS[lane];
    const blue = this.team === 'blue';
    const anchor = wps[blue ? Math.floor((wps.length - 1) / 2) : Math.ceil((wps.length - 1) / 2)]!;
    const progress = (p: { x: number; y: number }) => (blue ? 1 : -1) * (p.x - p.y);
    let front: (typeof allyMinions)[number] | undefined;
    for (const m of allyMinions) {
      if (m.lane === lane && (!front || progress(m) > progress(front))) front = m;
    }
    if (front && (progress(front) > progress(anchor) || underUnsafeTurret(anchor.x, anchor.y))) {
      const gap = dist(me.x, me.y, front.x, front.y);
      const setback = spec.ranged ? 245 : 115;
      if (gap > setback) {
        out.push(
          this.emit('move', {
            x: front.x + ((me.x - front.x) * setback) / gap,
            y: front.y + ((me.y - front.y) * setback) / gap
          })
        );
      } else {
        out.push(this.emit('stop'));
      }
      return out;
    }
    out.push(this.emit('move', { x: anchor.x, y: anchor.y }));
    return out;
  }
}

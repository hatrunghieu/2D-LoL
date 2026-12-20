import { CHAMPION_SPECS } from './champions.js';
import {
  FOUNTAIN_SHOP_RADIUS,
  getTeamFountain,
  oppositeTeam,
  TURRET_RANGE,
  type ChampionId,
  type Lane,
  type Role,
  type SlotId,
  type Team
} from './constants.js';
import { dist } from './geometry.js';
import { ITEM_BY_ID, RECOMMENDED_ITEMS } from './items.js';
import { LANE_WAYPOINTS } from './riftMap.js';
import type { AbilityKey, PlayerCommand, RiftSnapshot } from './types.js';

/**
 * Role-aware 5v5 Summoner's Rift Bot AI:
 * - Laners (Top/Mid/ADC/Support) farm waves, last-hit, execute champion combos, respect turrets, recall & shop
 * - Jungler (Lee Sin) clears Blue/Wolves/Raptors/Red, contests Dragon/Baron, uses Smite, and ganks lanes
 */
export class RiftBotAI {
  public readonly slot: SlotId;
  public readonly team: Team;
  public readonly role: Role;
  public readonly champion: ChampionId;
  private seq = 0;
  private campIndex = 0;
  private recallingLow = false;
  private offset: number;

  constructor(slot: SlotId, team: Team, role: Role, champion: ChampionId, offset: number) {
    this.slot = slot;
    this.team = team;
    this.role = role;
    this.champion = champion;
    this.offset = offset;
  }

  private emit(intent: PlayerCommand['intent'], extra?: Partial<PlayerCommand>): PlayerCommand {
    this.seq++;
    return { slot: this.slot, seq: this.seq, intent, ...extra };
  }

  public shouldThink(tick: number): boolean {
    return (tick + this.offset) % 10 === 0;
  }

  public decide(obs: RiftSnapshot, tick: number): PlayerCommand[] {
    const out: PlayerCommand[] = [];
    const me = obs.champions.find((c) => c.slot === this.slot);
    if (!me) return out;
    // A replacement bot continues the slot's existing command stream.
    this.seq = Math.max(this.seq, obs.lastSeq[this.slot] ?? 0);

    // 1. Auto-level abilities (R > Q > E > W)
    if (me.skillPoints > 0) {
      const priority: AbilityKey[] = ['r', 'q', 'e', 'w'];
      for (const k of priority) {
        const maxR = k === 'r' ? (me.level >= 16 ? 3 : me.level >= 11 ? 2 : me.level >= 6 ? 1 : 0) : Math.min(5, Math.ceil(me.level / 2));
        if (me.ranks[k] < maxR) {
          out.push(this.emit('level_up', { ability: k }));
          break;
        }
      }
    }

    // 2. Auto-buy recommended items in fountain
    const fountain = getTeamFountain(this.team);
    const inFountain = !me.alive || dist(me.x, me.y, fountain.x, fountain.y) <= FOUNTAIN_SHOP_RADIUS;
    if (inFountain) {
      const build = RECOMMENDED_ITEMS[this.champion];
      for (const id of build) {
        if (me.items.includes(id)) continue;
        const spec = ITEM_BY_ID[id];
        if (spec && me.gold >= spec.cost && me.items.includes(null)) {
          out.push(this.emit('buy_item', { itemId: id }));
          break;
        }
      }
    }

    if (!me.alive) {
      this.recallingLow = false;
      return out;
    }

    if (me.recalling && me.hp / me.maxHp < 0.3) return out;

    const enemyTeam = oppositeTeam(this.team);
    const hpRatio = me.hp / me.maxHp;
    const enemyChamps = obs.champions.filter((c) => c.alive && c.team === enemyTeam);

    // 3. Retreat & heal if critically low (use Recall when safely away from enemies)
    if (hpRatio < 0.24) this.recallingLow = true;
    if (this.recallingLow) {
      if (hpRatio >= 0.85) {
        this.recallingLow = false;
      } else {
        const threatClose = enemyChamps.some((e) => dist(me.x, me.y, e.x, e.y) < 900);
        if (!threatClose && !inFountain && !me.recalling) {
          out.push(this.emit('recall'));
          return out;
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
    const threats = enemyChamps.filter(e => dist(me.x, me.y, e.x, e.y) < 920);
    if (threats.length >= 2) {
      const allies = obs.champions.filter(c => c.alive && c.team === this.team && dist(me.x, me.y, c.x, c.y) < 850);
      const cover = obs.structures
        .filter(s => s.team === this.team && s.alive && s.structureKind === 'turret')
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

    // 4. Opportunistic enemy champion combo when safe
    const nearEnemy = enemyChamps
      .filter((e) => !underUnsafeTurret(e.x, e.y) && dist(me.x, me.y, e.x, e.y) <= 780)
      .sort((a, b) => dist(me.x, me.y, a.x, a.y) - dist(me.x, me.y, b.x, b.y))[0];

    if (nearEnemy && !underUnsafeTurret(me.x, me.y)) {
      const d = dist(me.x, me.y, nearEnemy.x, nearEnemy.y);
      const enemyHpRatio = nearEnemy.hp / nearEnemy.maxHp;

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
        if (me.ranks.r > 0 && me.cd.r === 0 && nearEnemy.hp / nearEnemy.maxHp < 0.35 && d <= 400) {
          out.push(this.emit('cast_r', { targetId: nearEnemy.id }));
          return out;
        }
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= 450) out.push(this.emit('cast_q', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.w > 0 && me.cd.w === 0 && d <= 320 && hpRatio < 0.8) out.push(this.emit('cast_w'));
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= 210) out.push(this.emit('cast_e'));
      } else if (this.champion === 'ahri') {
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= 750) out.push(this.emit('cast_e', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= 720) out.push(this.emit('cast_q', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.w > 0 && me.cd.w === 0 && d <= 520) out.push(this.emit('cast_w'));
      } else if (this.champion === 'ezreal') {
        if (me.ranks.w > 0 && me.cd.w === 0 && d <= 800) out.push(this.emit('cast_w', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= 820) out.push(this.emit('cast_q', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.e > 0 && me.cd.e === 0 && d < 260) {
          out.push(this.emit('cast_e', { x: me.x + (me.x - nearEnemy.x), y: me.y + (me.y - nearEnemy.y) }));
        }
      } else if (this.champion === 'lux') {
        if (me.ranks.q > 0 && me.cd.q === 0 && d <= 820) out.push(this.emit('cast_q', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= 780) out.push(this.emit('cast_e', { x: nearEnemy.x, y: nearEnemy.y }));
        if (me.ranks.r > 0 && me.cd.r === 0 && nearEnemy.hp / nearEnemy.maxHp < 0.4 && d <= 1600) {
          out.push(this.emit('cast_r', { x: nearEnemy.x, y: nearEnemy.y }));
        }
        if (me.ranks.w > 0 && me.cd.w === 0 && hpRatio < 0.7) out.push(this.emit('cast_w', { x: nearEnemy.x, y: nearEnemy.y }));
      } else if (this.champion === 'lee_sin') {
        if (me.leeQMarkActive) {
          out.push(this.emit('cast_q'));
        } else if (me.ranks.q > 0 && me.cd.q === 0 && d <= 750) {
          out.push(this.emit('cast_q', { x: nearEnemy.x, y: nearEnemy.y }));
        }
        if (me.ranks.e > 0 && me.cd.e === 0 && d <= 260) out.push(this.emit('cast_e'));
        if (me.ranks.w > 0 && me.cd.w === 0 && hpRatio < 0.75) out.push(this.emit('cast_w', { x: me.x, y: me.y }));
      }

      if (d <= spec.attackRange + 140) {
        out.push(this.emit('attack', { targetId: nearEnemy.id }));
        return out;
      }
    }

    // 5. Jungler route (Lee Sin)
    if (this.role === 'jungle' && tick < 12 * 60 * 30) {
      const side = this.team === 'blue' ? '_b' : '_r';
      const order = [`blue_sentinel${side}`, `wolves${side}`, `raptors${side}`, `red_bramble${side}`, 'dragon', 'baron'];
      for (let i = 0; i < order.length; i++) {
        const cid = order[(this.campIndex + i) % order.length]!;
        const mo = obs.monsters.find((m) => m.campId === cid && m.alive);
        if (mo) {
          // Solo jungler only fights small/buff camps (or dragon after lv 5)
          if (mo.campKind === 'baron' && me.level < 10) continue;
          if (mo.campKind === 'dragon' && me.level < 5) continue;
          const d = dist(me.x, me.y, mo.x, mo.y);
          if (d <= 650) {
            if (me.leeQMarkActive) out.push(this.emit('cast_q'));
            else if (me.ranks.q > 0 && me.cd.q === 0) out.push(this.emit('cast_q', { x: mo.x, y: mo.y }));
            if (me.ranks.e > 0 && me.cd.e === 0 && d <= 260) out.push(this.emit('cast_e'));
            if (me.ranks.w > 0 && me.cd.w === 0 && hpRatio < 0.8) out.push(this.emit('cast_w', { x: me.x, y: me.y }));
            if (me.spellF === 'smite' && me.cd.f === 0 && mo.hp <= 450 + me.level * 35 && d <= 470) {
              out.push(this.emit('cast_f', { targetId: mo.id }));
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
    const lane: Lane =
      this.role === 'top' ? 'top' : this.role === 'mid' ? 'mid' : 'bot';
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
    const progress = (p: {x: number; y: number}) => (blue ? 1 : -1) * (p.x - p.y);
    let front: typeof allyMinions[number] | undefined;
    for (const m of allyMinions) {
      if (m.lane === lane && (!front || progress(m) > progress(front))) front = m;
    }
    if (front && (progress(front) > progress(anchor) || underUnsafeTurret(anchor.x, anchor.y))) {
      const gap = dist(me.x, me.y, front.x, front.y);
      const setback = spec.ranged ? 245 : 115;
      if (gap > setback) {
        out.push(this.emit('move', {
          x: front.x + (me.x - front.x) * setback / gap,
          y: front.y + (me.y - front.y) * setback / gap
        }));
      } else {
        out.push(this.emit('stop'));
      }
      return out;
    }
    out.push(this.emit('move', { x: anchor.x, y: anchor.y }));
    return out;
  }
}

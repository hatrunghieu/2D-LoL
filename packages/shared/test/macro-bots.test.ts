import { describe, expect, it } from 'vitest';
import {
  createDefault5v5Slots,
  RiftBotAI,
  RiftSimulation,
  TURRET_PLATE_GOLD,
  TURRET_PLATING_END_TICK
} from '../src/index.js';

describe('Macro Depth & Bot Difficulty (Phase D)', () => {
  it('awards Turret Plating gold pre-14:00 and drops remaining plates at 14:00', () => {
    const sim = new RiftSimulation({
      seed: 42,
      slots: createDefault5v5Slots('blue', 'ezreal', 3),
      disableBots: true
    });
    const outer = sim.structures.find(
      (s) => s.team === 'red' && s.structureKind === 'turret' && s.tier === 'outer'
    )!;
    expect(outer.plates).toBe(5);

    const ez = sim.getChampionBySlot(3);
    const goldBefore = ez.gold;
    // Place turret with recent allied minion nearby so backdoor -80% reduction doesn't block the plate break
    outer.lastMinionNearbyTick = sim.tick;
    const events: any[] = [];
    (sim as any).applyDamage(ez.id, 'blue', outer, outer.maxHp * 0.22, 'true', false, false, events);
    expect(outer.plates).toBeLessThan(5);
    expect(ez.gold).toBeGreaterThanOrEqual(goldBefore + TURRET_PLATE_GOLD);

    // At 14:00 plating falls off
    sim.tick = TURRET_PLATING_END_TICK;
    sim.step();
    expect(outer.plates).toBe(0);
  });

  it('tracks Elemental Dragons and advances nextDragonElement', () => {
    const sim = new RiftSimulation({
      seed: 77,
      slots: createDefault5v5Slots('blue', 'ezreal', 3),
      disableBots: true
    });
    const snap0 = sim.getTeamSnapshot('blue');
    expect(snap0.nextDragonElement).toBeDefined();
    expect(snap0.blueDragonElements).toEqual([]);

    const drake = sim.monsters.find((m) => m.campKind === 'dragon')!;
    const ez = sim.getChampionBySlot(3);
    const events: any[] = [];
    drake.alive = true;
    drake.hp = 10;
    (sim as any).applyDamage(ez.id, 'blue', drake, 500, 'true', false, false, events);
    expect(sim.blueDragons).toBe(1);
    expect(sim.blueDragonElements.length).toBe(1);
  });

  it('escapes a losing duel, then lets a safe recall finish', () => {
    const sim = new RiftSimulation({
      seed: 12,
      slots: createDefault5v5Slots('blue', 'ezreal', 3, 'flash', 'heal'),
      disableBots: true
    });
    const bot = new RiftBotAI(3, 'blue', 'adc', 'ezreal', 0);
    const me = sim.getChampionBySlot(3);
    const enemy = sim.getChampionBySlot(8);
    me.hp = me.maxHp * 0.35;
    me.x = me.y = enemy.y = 4000;
    enemy.x = 4200;
    const escape = bot.decide(sim.getTeamSnapshot('blue'), 10);
    expect(escape.some((cmd) => cmd.intent === 'cast_d')).toBe(true);
    expect(escape.at(-1)?.intent).toBe('move');
    enemy.x = 7000;
    expect(bot.decide(sim.getTeamSnapshot('blue'), 20).at(-1)?.intent).toBe('recall');
    me.recallEndTick = 240;
    expect(bot.decide(sim.getTeamSnapshot('blue'), 30).some((cmd) => cmd.intent === 'move')).toBe(false);
  });

  it('scales Bot AI think cadence by difficulty and sidesteps skillshots on Hard', () => {
    const easy = new RiftBotAI(0, 'blue', 'top', 'garen', 0, 'easy');
    const norm = new RiftBotAI(0, 'blue', 'top', 'garen', 0, 'normal');
    const hard = new RiftBotAI(0, 'blue', 'top', 'garen', 0, 'hard');
    expect(easy.shouldThink(16)).toBe(true);
    expect(easy.shouldThink(6)).toBe(false);
    expect(norm.shouldThink(10)).toBe(true);
    expect(hard.shouldThink(6)).toBe(true);

    const sim = new RiftSimulation({
      seed: 88,
      slots: createDefault5v5Slots('blue', 'garen', 0),
      disableBots: true
    });
    const snap = sim.getTeamSnapshot('blue');
    const me = snap.champions.find((c) => c.slot === 0)!;
    me.hp = Math.floor(me.maxHp * 0.8);
    me.x = 5000;
    me.y = 5000;
    snap.projectiles.push({
      id: 777,
      kind: 'ezreal_q',
      team: 'red',
      x: 4700,
      y: 5000,
      dirX: 1,
      dirY: 0,
      radius: 25
    });
    const cmds = hard.decide(snap, 30);
    expect(cmds.some((c) => c.intent === 'move')).toBe(true);
  });
});

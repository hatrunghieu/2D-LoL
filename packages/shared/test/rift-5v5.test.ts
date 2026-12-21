import { describe, expect, it } from 'vitest';
import { createDefault5v5Slots, RiftSimulation, WORLD_SIZE } from '../src/index.js';

describe("5v5 Summoner's Rift soak & Nexus win", () => {
  it('runs 6,000 ticks of 5v5 all-bot match without crashes or invalid coordinates', () => {
    const sim = new RiftSimulation({
      seed: 2026,
      slots: createDefault5v5Slots('blue', 'ahri', null)
    });

    for (let i = 0; i < 6000 && sim.matchResult === 'ongoing'; i++) {
      sim.step();
      if (i % 150 === 0) {
        for (const c of sim.champions) {
          expect(Number.isFinite(c.x)).toBe(true);
          expect(Number.isFinite(c.y)).toBe(true);
          expect(Number.isFinite(c.hp)).toBe(true);
          expect(c.x).toBeGreaterThanOrEqual(0);
          expect(c.x).toBeLessThanOrEqual(WORLD_SIZE);
          expect(c.y).toBeGreaterThanOrEqual(0);
          expect(c.y).toBeLessThanOrEqual(WORLD_SIZE);
        }
      }
    }

    // Bots should have leveled up, bought items, farmed minions, and fought
    expect(sim.champions.some((c) => c.level >= 2)).toBe(true);
    expect(sim.champions.some((c) => c.items.some((i) => i !== null))).toBe(true);
    expect(sim.champions.reduce((sum, c) => sum + c.cs, 0)).toBeGreaterThan(0);
  });

  it('ends match cleanly with blue_win when red Nexus falls', () => {
    const sim = new RiftSimulation({
      seed: 10,
      slots: createDefault5v5Slots('blue', 'garen', null),
      disableBots: true
    });
    expect(sim.getTeamSnapshot('blue').champions).toHaveLength(5);
    const redNexus = sim.structures.find((s) => s.team === 'red' && s.structureKind === 'nexus')!;
    redNexus.invulnerable = false;
    redNexus.hp = 0;
    redNexus.alive = false;
    sim.step();
    expect(sim.matchResult).toBe('blue_win');
    for (const team of ['blue', 'red'] as const) {
      const final = sim.getTeamSnapshot(team);
      expect(final.champions).toHaveLength(10);
      for (const c of final.champions) expect(c.gold).toBe(sim.getChampionBySlot(c.slot).gold);
    }
  });
});

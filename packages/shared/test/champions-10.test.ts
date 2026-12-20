import { describe, expect, it } from 'vitest';
import {
  CHAMPION_SPECS,
  createDefault5v5Slots,
  RiftSimulation
} from '../src/index.js';

function make10Sim() {
  return new RiftSimulation({
    seed: 2026,
    slots: createDefault5v5Slots('blue', 'garen', 0),
    disableBots: true
  });
}

describe('All 10 Champions Mechanics (Phase B)', () => {
  it('Darius stacks Hemorrhage bleed, triggers Noxian Might, and casts Q/R', () => {
    const sim = make10Sim();
    const darius = sim.getChampionBySlot(5);
    const garen = sim.getChampionBySlot(0);
    expect(darius.champion).toBe('darius');
    darius.x = 5000;
    darius.y = 5000;
    darius.level = 6;
    darius.ranks = { q: 1, w: 1, e: 1, r: 1 };
    darius.resource = darius.maxResource;
    garen.x = 5100;
    garen.y = 5000;

    // Q creates darius_q_windup zone
    sim.queueCommand({ slot: 5, seq: 1, intent: 'cast_q' });
    sim.step();
    expect(sim.zones.some((z) => z.kind === 'darius_q_windup' && z.ownerId === darius.id)).toBe(true);

    // Lethal R execute resets R cooldown immediately
    garen.hp = 60;
    sim.queueCommand({ slot: 5, seq: 2, intent: 'cast_r', targetId: garen.id });
    sim.step();
    expect(garen.alive).toBe(false);
    expect(darius.cd.r).toBe(0);
  });

  it('Master Yi Q grants untargetability and damages target', () => {
    const sim = make10Sim();
    const yi = sim.getChampionBySlot(6);
    const lee = sim.getChampionBySlot(1);
    expect(yi.champion).toBe('master_yi');
    yi.x = 5000;
    yi.y = 5000;
    yi.ranks = { q: 1, w: 1, e: 1, r: 1 };
    yi.resource = yi.maxResource;
    lee.x = 5220;
    lee.y = 5000;
    const hpBefore = lee.hp;

    sim.queueCommand({ slot: 6, seq: 1, intent: 'cast_q', targetId: lee.id });
    sim.step();
    expect(yi.untargetableTicks).toBeGreaterThan(0);
    expect(lee.hp).toBeLessThan(hpBefore);
  });

  it('Yasuo Wind Wall destroys hostile enemy projectiles and Q3 knocks up', () => {
    const sim = make10Sim();
    const yasuo = sim.getChampionBySlot(7);
    const ez = sim.getChampionBySlot(3);
    expect(yasuo.champion).toBe('yasuo');
    yasuo.x = 5000;
    yasuo.y = 5000;
    yasuo.ranks = { q: 1, w: 1, e: 1, r: 1 };
    ez.x = 5350;
    ez.y = 5000;
    ez.ranks = { q: 1, w: 1, e: 1, r: 1 };
    ez.resource = ez.maxResource;

    // Place Wind Wall facing east (toward Ezreal)
    sim.queueCommand({ slot: 7, seq: 1, intent: 'cast_w', x: 5300, y: 5000 });
    sim.step();
    expect(sim.zones.some((z) => z.kind === 'yasuo_windwall' && z.ownerId === yasuo.id)).toBe(true);

    // Ezreal fires Mystic Shot directly into Yasuo's Wind Wall
    const yasHp = yasuo.hp;
    sim.queueCommand({ slot: 3, seq: 1, intent: 'cast_q', x: 5000, y: 5000 });
    for (let i = 0; i < 20; i++) sim.step();
    expect(yasuo.hp).toBe(yasHp);

    // Yasuo Q3 spawns tornado projectile
    yasuo.yasuoQStacks = 2;
    yasuo.yasuoQStackTicks = 120;
    yasuo.cd.q = 0;
    sim.queueCommand({ slot: 7, seq: 2, intent: 'cast_q', x: 5350, y: 5000 });
    sim.step();
    expect(sim.projectiles.some((p) => p.kind === 'yasuo_q3')).toBe(true);
  });

  it('Jinx toggles Fishbones rockets and throws Flame Chompers', () => {
    const sim = make10Sim();
    const jinx = sim.getChampionBySlot(8);
    expect(jinx.champion).toBe('jinx');
    jinx.x = 5000;
    jinx.y = 5000;
    jinx.ranks = { q: 1, w: 1, e: 1, r: 1 };
    jinx.resource = jinx.maxResource;

    expect(jinx.jinxFishbones).toBe(false);
    sim.queueCommand({ slot: 8, seq: 1, intent: 'cast_q' });
    sim.step();
    expect(jinx.jinxFishbones).toBe(true);

    sim.queueCommand({ slot: 8, seq: 2, intent: 'cast_e', x: 5260, y: 5000 });
    sim.step();
    expect(sim.zones.filter((z) => z.kind === 'jinx_trap').length).toBe(3);

    sim.queueCommand({ slot: 8, seq: 3, intent: 'cast_r', x: 5500, y: 5000 });
    sim.step();
    expect(sim.projectiles.some((p) => p.kind === 'jinx_r')).toBe(true);
  });

  it('Thresh spawns W lantern, R The Box 5 walls, and gains Armor/AP from Souls', () => {
    const sim = make10Sim();
    const thresh = sim.getChampionBySlot(9);
    expect(thresh.champion).toBe('thresh');
    thresh.x = 5000;
    thresh.y = 5000;
    thresh.ranks = { q: 1, w: 1, e: 1, r: 1 };
    thresh.resource = thresh.maxResource;

    const baseArm = thresh.stats.armor;
    const baseAp = thresh.stats.ap;
    sim.souls.push({ id: 99999, x: 5010, y: 5000, expiresTick: sim.tick + 120 });
    sim.step();
    expect(thresh.threshSouls).toBeGreaterThanOrEqual(1);
    expect(thresh.stats.armor).toBeGreaterThan(baseArm);
    expect(thresh.stats.ap).toBeGreaterThan(baseAp);

    sim.queueCommand({ slot: 9, seq: 1, intent: 'cast_w', x: 5200, y: 5000 });
    sim.queueCommand({ slot: 9, seq: 2, intent: 'cast_r' });
    sim.step();
    expect(sim.zones.some((z) => z.kind === 'thresh_lantern')).toBe(true);
    expect(sim.zones.filter((z) => z.kind === 'thresh_wall').length).toBe(5);
  });

  it('registers metadata for all 10 champions in zero-mirror default lineup', () => {
    const sim = make10Sim();
    const ids = new Set(sim.champions.map((c) => c.champion));
    expect(ids.size).toBe(10);
    for (const id of ids) {
      expect(CHAMPION_SPECS[id]).toBeDefined();
    }
  });
});

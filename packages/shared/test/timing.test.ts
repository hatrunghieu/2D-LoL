import { describe, expect, it } from 'vitest';
import {
  BRIN_W,
  computePhysicalDamage,
  HERO_SPECS,
  MIST_PATCH,
  REEFS,
  SELA_Q,
  SELA_W,
  Simulation,
  TIDE_LANES,
  TOWER_AGGRO_TICKS
} from '../src/index.js';

function createDuel(seed = 42): Simulation {
  return new Simulation({
    seed,
    slots: [
      { team: 'west', hero: 'brin', isBot: false },
      { team: 'east', hero: 'sela', isBot: false }
    ],
    disableBots: true,
    disableWaveSpawner: { west: true, east: true }
  });
}

function advanceTo(sim: Simulation, targetTick: number): void {
  while (sim.tick < targetTick) sim.step();
}

describe('Combat timing and mechanics', () => {
  it('computes exact integer physical damage formula', () => {
    expect(computePhysicalDamage(HERO_SPECS.brin.basic.damage, HERO_SPECS.sela.armor)).toBe(57);
    expect(computePhysicalDamage(HERO_SPECS.sela.basic.damage, HERO_SPECS.brin.armor)).toBe(43);
    expect(computePhysicalDamage(100, -10)).toBe(100);
  });

  it('Brin basic at tick 100 stopped at tick 105 deals zero damage', () => {
    const sim = createDuel();
    const brin = sim.getHeroBySlot(0);
    const sela = sim.getHeroBySlot(1);
    brin.x = 3000;
    brin.y = 1200;
    sela.x = 3120; // within 150 reach
    sela.y = 1200;

    advanceTo(sim, 100);
    sim.queueCommand({ slot: 0, seq: 1, intent: 'attack', targetId: sela.id }, 100);
    advanceTo(sim, 105);
    sim.queueCommand({ slot: 0, seq: 2, intent: 'stop' }, 105);
    advanceTo(sim, 120);

    expect(sela.hp).toBe(sela.maxHp);
    expect(brin.nextAttackReadyTick).toBeLessThanOrEqual(100);
  });

  it('Brin basic at tick 100 stopped at tick 107 deals 57 at 106 and blocks windup before 127', () => {
    const sim = createDuel();
    const brin = sim.getHeroBySlot(0);
    const sela = sim.getHeroBySlot(1);
    brin.x = 3000;
    brin.y = 1200;
    sela.x = 3120;
    sela.y = 1200;

    advanceTo(sim, 100);
    sim.queueCommand({ slot: 0, seq: 1, intent: 'attack', targetId: sela.id }, 100);
    let hitTick: number | null = null;
    while (sim.tick < 107) {
      const evs = sim.step();
      if (evs.some((e) => e.type === 'damage' && e.targetId === sela.id)) {
        hitTick = sim.tick - 1;
      }
    }
    expect(hitTick).toBe(106);
    expect(sela.hp).toBe(sela.maxHp - 57);

    // Stop at 107
    sim.queueCommand({ slot: 0, seq: 2, intent: 'stop' }, 107);
    sim.step();

    // Try attacking again at tick 126 -> should NOT start windup until 127
    advanceTo(sim, 126);
    sim.queueCommand({ slot: 0, seq: 3, intent: 'attack', targetId: sela.id }, 126);
    sim.step(); // tick 126
    expect(brin.pendingAttack).toBeNull();
    expect(brin.nextAttackReadyTick).toBe(127);

    sim.step(); // tick 127
    expect(brin.pendingAttack).not.toBeNull();
    expect(brin.pendingAttack!.startTick).toBe(127);
  });

  it('Sela Q blocked by reef refunds 90 ticks exactly once', () => {
    const sim = createDuel();
    const sela = sim.getHeroBySlot(1);
    const northReef = REEFS[0]!;
    sela.x = 3200;
    sela.y = northReef.y2 + 120; // below north reef, aim straight north into it

    sim.queueCommand({ slot: 1, seq: 1, intent: 'cast_q', x: 3200, y: northReef.y1 }, 0);
    expect(sim.tick).toBe(0);

    let refundEvents = 0;
    for (let i = 0; i < 40; i++) {
      const evs = sim.step();
      refundEvents += evs.filter((e) => e.type === 'reef_refund' && e.heroId === sela.id).length;
    }

    expect(refundEvents).toBe(1);
    // Cast happens in Phase 2 of tick 0, so Phase 1 decrements run on ticks 1..39 (39 ticks elapsed)
    expect(sela.qCooldown).toBe(HERO_SPECS.sela.qCooldownTicks - 39 - SELA_Q.reefRefundTicks);
  });

  it('Sela W crossing active tide refunds 90 ticks and stops at reef wall', () => {
    const sim = createDuel();
    const sela = sim.getHeroBySlot(1);
    const northTide = TIDE_LANES.north;
    // Place just south of active north tide strip (tick 0 = north active)
    sela.x = 2600;
    sela.y = northTide.y1 + 60;

    sim.queueCommand({ slot: 1, seq: 1, intent: 'cast_w', x: 2800, y: northTide.y1 + 60 }, 0);
    let refunds = 0;
    for (let i = 0; i < 10; i++) {
      const evs = sim.step();
      refunds += evs.filter((e) => e.type === 'tide_refund' && e.heroId === sela.id).length;
    }
    expect(refunds).toBe(1);
    // Cast happens in Phase 2 of tick 0, so Phase 1 decrements run on ticks 1..9 (9 ticks elapsed)
    expect(sela.wCooldown).toBe(HERO_SPECS.sela.wCooldownTicks - 9 - SELA_W.tideRefundTicks);

    // Now test wall stop against north reef
    sela.wCooldown = 0;
    const northReef = REEFS[0]!;
    sela.x = 3200;
    sela.y = northReef.y2 + 80;
    sim.queueCommand({ slot: 1, seq: 2, intent: 'cast_w', x: 3200, y: northReef.y1 }, 10);
    for (let i = 0; i < 10; i++) sim.step();
    expect(sela.y).toBeGreaterThanOrEqual(northReef.y2 + sela.radius - 0.5);
  });

  it('Brin W grants 100 shield inside ring and removes it when leaving', () => {
    const sim = createDuel();
    const brin = sim.getHeroBySlot(0);
    brin.x = 2400;
    brin.y = 1200;

    sim.queueCommand({ slot: 0, seq: 1, intent: 'cast_w', x: 2400, y: 1200 }, 0);
    sim.step();
    expect(brin.shield).toBe(BRIN_W.shield);
    expect(sim.zones.length).toBe(1);

    // Walk out of 185u ring
    sim.queueCommand({ slot: 0, seq: 2, intent: 'move', x: 2700, y: 1200 }, 1);
    for (let i = 0; i < 25; i++) sim.step();
    expect(brin.shield).toBe(0);
    expect(sim.zones.length).toBe(0);
  });

  it('Tower switches aggro to enemy hero damaging defending hero in range and applies backdoor reduction', () => {
    const sim = createDuel();
    const brin = sim.getHeroBySlot(0);
    const sela = sim.getHeroBySlot(1);
    const westTower = sim.getStructure('west', 'tower');

    // Backdoor reduction without minions: Brin basic (68 raw) * 0.2 = 13.6 -> floor 13
    const eastTower = sim.getStructure('east', 'tower');
    brin.x = eastTower.x - 100;
    brin.y = 1200;
    sim.queueCommand({ slot: 0, seq: 1, intent: 'attack', targetId: eastTower.id }, 0);
    for (let i = 0; i < 10; i++) sim.step();
    expect(eastTower.maxHp - eastTower.hp).toBe(Math.floor(HERO_SPECS.brin.basic.damage * 0.2));

    // Tower aggro test: Sela attacks Brin inside West tower range
    brin.x = westTower.x + 200;
    brin.y = 1200;
    sela.x = westTower.x + 350;
    sela.y = 1200;
    sim.queueCommand({ slot: 1, seq: 1, intent: 'attack', targetId: brin.id }, sim.tick);
    const startTick = sim.tick;
    let aggroTriggered = false;
    for (let i = 0; i < 25; i++) {
      const evs = sim.step();
      if (evs.some((e) => e.type === 'tower_aggro' && e.targetHeroId === sela.id)) {
        aggroTriggered = true;
      }
    }
    expect(aggroTriggered).toBe(true);
    expect(westTower.aggroHeroId).toBe(sela.id);
    expect(westTower.aggroExpiresTick).toBeGreaterThanOrEqual(startTick + TOWER_AGGRO_TICKS);
  });

  it('Mist patch conceals enemy hero from opposing TeamSnapshot including events', () => {
    const sim = createDuel();
    const east = sim.getHeroBySlot(1);
    east.x = (MIST_PATCH.x1 + MIST_PATCH.x2) / 2;
    east.y = (MIST_PATCH.y1 + MIST_PATCH.y2) / 2;

    sim.step();
    const westView = sim.getTeamView('west');
    expect(westView.heroes.find((h) => h.team === 'east')).toBeUndefined();
    const serialized = JSON.stringify(westView);
    expect(serialized).not.toContain(`"slot":1`);
  });
});

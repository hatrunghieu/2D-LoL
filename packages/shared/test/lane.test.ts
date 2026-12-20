import { describe, expect, it } from 'vitest';
import { Simulation, WAVE_FIRST_TICK } from '../src/index.js';

describe('Headless lane & wave invariants', () => {
  it('first waves meet after 266 movement steps with no interference', () => {
    const sim = new Simulation({
      seed: 123,
      slots: [
        { team: 'west', hero: 'brin', isBot: false },
        { team: 'east', hero: 'sela', isBot: false }
      ],
      disableBots: true
    });

    // Run until first wave spawns at tick 240 and minions move
    let meetTick: number | null = null;
    while (sim.tick < 600) {
      sim.step();
      const westFront = sim.minions.filter((m) => m.team === 'west').sort((a, b) => b.x - a.x)[0];
      const eastFront = sim.minions.filter((m) => m.team === 'east').sort((a, b) => a.x - b.x)[0];
      if (westFront && eastFront && eastFront.x - westFront.x <= 144) {
        meetTick = sim.tick - 1;
        break;
      }
    }

    expect(meetTick).not.toBeNull();
    // Spawn on tick 240 + 266 movement steps (inclusive of tick 240 step -> tick 505/506)
    const steps = meetTick! - WAVE_FIRST_TICK + 1;
    expect(steps).toBe(266);
  });

  it('disabling east wave spawner causes west to destroy tower before engine and win', () => {
    const sim = new Simulation({
      seed: 1,
      slots: [
        { team: 'west', hero: 'brin', isBot: false },
        { team: 'east', hero: 'sela', isBot: false }
      ],
      disableBots: true,
      disableWaveSpawner: { east: true }
    });

    let towerDestroyedTick: number | null = null;
    while (sim.matchResult === 'ongoing' && sim.tick < 10000) {
      const evs = sim.step();
      if (evs.some((e) => e.type === 'tower_destroyed' && e.team === 'east')) {
        towerDestroyedTick = sim.tick - 1;
      }
    }

    expect(towerDestroyedTick).not.toBeNull();
    expect(sim.getStructure('east', 'tower').alive).toBe(false);
    expect(sim.getStructure('east', 'engine').alive).toBe(false);
    expect(sim.matchResult).toBe('west_win');
    expect(towerDestroyedTick!).toBeLessThan(sim.tick - 1);
  });

  it('mirroring disabled spawner flips the winner cleanly', () => {
    const sim = new Simulation({
      seed: 1,
      slots: [
        { team: 'west', hero: 'brin', isBot: false },
        { team: 'east', hero: 'sela', isBot: false }
      ],
      disableBots: true,
      disableWaveSpawner: { west: true }
    });

    let towerDestroyedTick: number | null = null;
    while (sim.matchResult === 'ongoing' && sim.tick < 10000) {
      const evs = sim.step();
      if (evs.some((e) => e.type === 'tower_destroyed' && e.team === 'west')) {
        towerDestroyedTick = sim.tick - 1;
      }
    }

    expect(towerDestroyedTick).not.toBeNull();
    expect(sim.getStructure('west', 'tower').alive).toBe(false);
    expect(sim.getStructure('west', 'engine').alive).toBe(false);
    expect(sim.matchResult).toBe('east_win');
    expect(towerDestroyedTick!).toBeLessThan(sim.tick - 1);
  });
});

import { describe, expect, it } from 'vitest';
import { MAX_SIM_TICKS_SOAK, Simulation, WORLD_HEIGHT, WORLD_WIDTH } from '../src/index.js';

describe('Bot duel regression (10 seeded swapped matches)', () => {
  const seeds = [101, 202, 303, 404, 505];

  for (const seed of seeds) {
    for (const swap of [false, true]) {
      const label = `seed=${seed} (${swap ? 'east:brin vs west:sela' : 'west:brin vs east:sela'})`;
      it(`completes cleanly under 20 min soak ceiling without invalid state: ${label}`, () => {
        const sim = new Simulation({
          seed,
          slots: swap
            ? [
                { team: 'west', hero: 'sela', isBot: true },
                { team: 'east', hero: 'brin', isBot: true }
              ]
            : [
                { team: 'west', hero: 'brin', isBot: true },
                { team: 'east', hero: 'sela', isBot: true }
              ]
        });

        while (sim.matchResult === 'ongoing' && sim.tick < MAX_SIM_TICKS_SOAK) {
          sim.step();

          if (sim.tick % 60 === 0) {
            for (const h of sim.heroes) {
              expect(Number.isFinite(h.x)).toBe(true);
              expect(Number.isFinite(h.y)).toBe(true);
              expect(Number.isFinite(h.hp)).toBe(true);
              expect(h.x).toBeGreaterThanOrEqual(0);
              expect(h.x).toBeLessThanOrEqual(WORLD_WIDTH);
              expect(h.y).toBeGreaterThanOrEqual(0);
              expect(h.y).toBeLessThanOrEqual(WORLD_HEIGHT);
            }
          }
        }

        expect(sim.matchResult, `Match ${label} timed out at tick ${sim.tick}`).not.toBe('ongoing');
        expect(sim.tick).toBeLessThanOrEqual(MAX_SIM_TICKS_SOAK);
        for (const h of sim.heroes) {
          expect(Number.isFinite(h.scrap)).toBe(true);
          expect(h.upgrades).toBeLessThanOrEqual(5);
        }
      });
    }
  }
});

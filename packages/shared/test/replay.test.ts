import { describe, expect, it } from 'vitest';
import { MAX_SIM_TICKS_SOAK, REEFS, runReplay, Simulation, TIDE_LANES } from '../src/index.js';

describe('Deterministic replay & canonical hash parity', () => {
  it('replays a scripted match (move, Q/W, reef hit, tide slide) with identical hashes every 30 ticks', () => {
    const sim = new Simulation({
      seed: 4242,
      slots: [
        { team: 'west', hero: 'brin', isBot: false },
        { team: 'east', hero: 'sela', isBot: false }
      ],
      disableBots: true
    });

    const brin = sim.getHeroBySlot(0);
    const sela = sim.getHeroBySlot(1);
    const northTide = TIDE_LANES.north;
    const northReef = REEFS[0]!;

    sim.queueCommand({ slot: 0, seq: 1, intent: 'move', x: 3000, y: 1200 }, 5);
    sim.queueCommand({ slot: 1, seq: 1, intent: 'move', x: 2600, y: northTide.y1 + 60 }, 5);
    sim.queueCommand({ slot: 0, seq: 2, intent: 'cast_w', x: 3000, y: 1200 }, 260);
    sim.queueCommand({ slot: 0, seq: 3, intent: 'cast_q', x: 3300, y: 1200 }, 270);
    sim.queueCommand({ slot: 1, seq: 2, intent: 'cast_w', x: 2820, y: northTide.y1 + 60 }, 280);
    sim.queueCommand({ slot: 1, seq: 3, intent: 'cast_q', x: northReef.x1 + 50, y: northReef.y2 - 20 }, 310);

    for (let i = 0; i < 600; i++) sim.step();
    expect(brin.alive).toBe(true);
    expect(sela.alive).toBe(true);

    const replay = sim.exportReplay();
    expect(replay.commands.length).toBeGreaterThanOrEqual(4);
    expect(replay.checkpoints.length).toBeGreaterThanOrEqual(20);

    const verification = runReplay(replay);
    expect(verification.reason).toBeUndefined();
    expect(verification.ok).toBe(true);
    expect(verification.result).toBe(replay.result);
  });

  it('replays a full bot duel with identical hashes every 30 ticks', () => {
    const sim = new Simulation({
      seed: 777,
      slots: [
        { team: 'west', hero: 'brin', isBot: true },
        { team: 'east', hero: 'sela', isBot: true }
      ]
    });

    while (sim.matchResult === 'ongoing' && sim.tick < MAX_SIM_TICKS_SOAK) {
      sim.step();
    }
    expect(sim.matchResult).not.toBe('ongoing');

    const replay = sim.exportReplay();
    expect(replay.commands.length).toBeGreaterThan(20);
    expect(replay.checkpoints.length).toBeGreaterThan(10);

    const verification = runReplay(replay);
    expect(verification.reason).toBeUndefined();
    expect(verification.ok).toBe(true);
    expect(verification.result).toBe(replay.result);
  });
});

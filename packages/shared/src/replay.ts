import { RULES_VERSION } from './constants.js';
import { Simulation } from './simulation.js';
import type { MatchResult, ReplayData, ScheduledCommand } from './types.js';

export interface ReplayVerificationResult {
  ok: boolean;
  reason?: string;
  firstDivergentTick?: number;
  expectedHash?: string;
  actualHash?: string;
  result: MatchResult;
  finalTick: number;
}

/**
 * Re-executes a recorded match with bots disabled, feeding recorded commands
 * on their exact assigned ticks and comparing canonical state hashes every 30 ticks.
 */
export function runReplay(replay: ReplayData): ReplayVerificationResult {
  if (replay.rulesVersion !== RULES_VERSION) {
    return {
      ok: false,
      reason: `Rules version mismatch: expected ${RULES_VERSION}, got ${replay.rulesVersion}`,
      result: 'ongoing',
      finalTick: 0
    };
  }

  const sim = new Simulation({
    seed: replay.seed,
    slots: [
      { ...replay.slots[0] },
      { ...replay.slots[1] }
    ],
    disableBots: true
  });

  // Group commands by tick
  const cmdsByTick = new Map<number, ScheduledCommand[]>();
  for (const c of replay.commands) {
    const arr = cmdsByTick.get(c.tick);
    if (arr) arr.push(c);
    else cmdsByTick.set(c.tick, [c]);
  }

  const checkpointByTick = new Map<number, string>();
  for (const cp of replay.checkpoints) {
    checkpointByTick.set(cp.tick, cp.hash);
  }

  const maxTick = Math.max(replay.finalTick, 0);
  for (let t = 0; t <= maxTick && sim.matchResult === 'ongoing'; t++) {
    const tickCmds = cmdsByTick.get(t);
    if (tickCmds) {
      for (const c of tickCmds) {
        sim.queueCommand(
          {
            slot: c.slot,
            seq: c.seq,
            intent: c.intent,
            x: c.x,
            y: c.y,
            targetId: c.targetId
          },
          t
        );
      }
    }
    sim.step();

    const expected = checkpointByTick.get(t);
    if (expected !== undefined) {
      const actual = sim.computeCanonicalHash();
      if (actual !== expected) {
        return {
          ok: false,
          reason: `Hash divergence at tick ${t}`,
          firstDivergentTick: t,
          expectedHash: expected,
          actualHash: actual,
          result: sim.matchResult,
          finalTick: t
        };
      }
    }
  }

  const actualFinalHash = sim.computeCanonicalHash();
  if (sim.matchResult !== replay.result) {
    return {
      ok: false,
      reason: `Result mismatch: expected ${replay.result}, got ${sim.matchResult}`,
      result: sim.matchResult,
      finalTick: Math.max(0, sim.tick - 1)
    };
  }
  if (actualFinalHash !== replay.finalHash) {
    return {
      ok: false,
      reason: `Final hash mismatch`,
      firstDivergentTick: Math.max(0, sim.tick - 1),
      expectedHash: replay.finalHash,
      actualHash: actualFinalHash,
      result: sim.matchResult,
      finalTick: Math.max(0, sim.tick - 1)
    };
  }

  return {
    ok: true,
    result: sim.matchResult,
    finalTick: Math.max(0, sim.tick - 1)
  };
}

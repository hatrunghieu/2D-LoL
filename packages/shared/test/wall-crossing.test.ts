import { describe, expect, it } from 'vitest';
import {
  BARON_PIT,
  createDefault5v5Slots,
  hasBodyClearance,
  HERO_RADIUS,
  isWalkableWorld,
  resolveWallBlink,
  resolveWallDash,
  resolveWallWard,
  RiftSimulation,
  segmentHitsTerrainWall,
  type Vec2
} from '../src/index.js';

/** Locate a real thin wall near the Baron pit with clear hero ground on both sides. */
function findCrossableWall(): { a: Vec2; b: Vec2; mid: Vec2; thickness: number } {
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
    [0.7071, -0.7071],
    [-0.7071, -0.7071]
  ];
  for (const [dx, dy] of dirs) {
    let enterDist = -1;
    for (let d = 40; d <= 520; d += 12) {
      const px = BARON_PIT.x + dx * d;
      const py = BARON_PIT.y + dy * d;
      const clear = hasBodyClearance(px, py, HERO_RADIUS);
      if (enterDist < 0 && !clear) {
        enterDist = d;
      } else if (enterDist >= 0 && clear) {
        const a = { x: BARON_PIT.x + dx * Math.max(0, enterDist - 40), y: BARON_PIT.y + dy * Math.max(0, enterDist - 40) };
        const b = { x: px + dx * 20, y: py + dy * 20 };
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (
          hasBodyClearance(a.x, a.y, HERO_RADIUS) &&
          hasBodyClearance(b.x, b.y, HERO_RADIUS) &&
          segmentHitsTerrainWall(a.x, a.y, b.x, b.y, 2) &&
          Math.hypot(b.x - a.x, b.y - a.y) <= 440
        ) {
          return { a, b, mid, thickness: d - enterDist };
        }
        enterDist = -1;
      }
    }
  }
  throw new Error('Could not find a crossable wall near BARON_PIT');
}

function sandbox() {
  return new RiftSimulation({
    seed: 99,
    slots: createDefault5v5Slots('blue', 'lee_sin', null),
    disableBots: true,
    disableWaves: true,
    disableJungle: true
  });
}

describe('Optimized wall-crossing mechanics on real Summoner\'s Rift terrain', () => {
  it('allows skillshots (Ezreal Q, Lux Q, Ahri E, Lee Sin Q1) to pass through walls and hit targets beyond', () => {
    const wall = findCrossableWall();
    const cases: Array<{ slot: number; ability: 'q' | 'e' }> = [
      { slot: 3, ability: 'q' }, // Ezreal Q
      { slot: 4, ability: 'q' }, // Lux Q
      { slot: 2, ability: 'e' }, // Ahri E
      { slot: 1, ability: 'q' }  // Lee Sin Q1
    ];

    for (const tc of cases) {
      const sim = sandbox();
      const caster = sim.getChampionBySlot(tc.slot);
      const enemy = sim.getChampionBySlot(5);
      caster.x = wall.a.x;
      caster.y = wall.a.y;
      enemy.x = wall.b.x;
      enemy.y = wall.b.y;
      caster.level = 2;
      caster.skillPoints = 1;
      sim.queueCommand({ slot: tc.slot, seq: 1, intent: 'level_up', ability: tc.ability });
      sim.queueCommand({
        slot: tc.slot,
        seq: 2,
        intent: tc.ability === 'q' ? 'cast_q' : 'cast_e',
        x: enemy.x,
        y: enemy.y
      });
      for (let i = 0; i < 30; i++) sim.step();
      expect(enemy.hp, `slot ${tc.slot} ${tc.ability} should hit across wall`).toBeLessThan(enemy.maxHp);
    }
  });

  it('lets Lee Sin Q2 dash through a wall to hit and land safely on clear ground', () => {
    const wall = findCrossableWall();
    const sim = sandbox();
    const lee = sim.getChampionBySlot(1);
    const enemy = sim.getChampionBySlot(5);
    lee.x = wall.a.x;
    lee.y = wall.a.y;
    enemy.x = wall.b.x;
    enemy.y = wall.b.y;
    lee.level = 2;
    lee.skillPoints = 1;
    sim.queueCommand({ slot: 1, seq: 1, intent: 'level_up', ability: 'q' });
    sim.queueCommand({ slot: 1, seq: 2, intent: 'cast_q', x: enemy.x, y: enemy.y });
    for (let i = 0; i < 20; i++) sim.step();
    expect(lee.leeQMarkTargetId).toBe(enemy.id);

    const hpAfterQ1 = enemy.hp;
    sim.queueCommand({ slot: 1, seq: 3, intent: 'cast_q' });
    for (let i = 0; i < 20; i++) sim.step();

    expect(enemy.hp).toBeLessThan(hpAfterQ1);
    expect(hasBodyClearance(lee.x, lee.y, lee.radius)).toBe(true);
    expect(Math.hypot(lee.x - enemy.x, lee.y - enemy.y)).toBeLessThan(120);
  });

  it('resolves Flash/blink >50% wall hops cleanly and prevents getting stuck or snapping backwards', () => {
    const wall = findCrossableWall();
    // Aiming to far side lands cleanly with body clearance
    const across = resolveWallBlink(wall.a.x, wall.a.y, wall.b.x, wall.b.y, HERO_RADIUS);
    expect(hasBodyClearance(across.x, across.y, HERO_RADIUS)).toBe(true);
    expect(Math.hypot(across.x - wall.b.x, across.y - wall.b.y)).toBeLessThan(80);

    // Extremely thick wall (outside map corner) stops neatly without teleporting backwards or invalid coords
    const thick = resolveWallBlink(BARON_PIT.x, BARON_PIT.y, BARON_PIT.x - 1600, BARON_PIT.y - 1600, HERO_RADIUS, 200);
    expect(hasBodyClearance(thick.x, thick.y, HERO_RADIUS)).toBe(true);
    const dot = (thick.x - BARON_PIT.x) * -1 + (thick.y - BARON_PIT.y) * -1;
    expect(dot).toBeGreaterThanOrEqual(-1);
  });

  it('lets Lee Sin R knock an enemy cleanly across a thin wall onto walkable ground', () => {
    const wall = findCrossableWall();
    const res = resolveWallDash(wall.a.x, wall.a.y, wall.b.x, wall.b.y, HERO_RADIUS);
    expect(res.crossedWall).toBe(true);
    expect(hasBodyClearance(res.dest.x, res.dest.y, HERO_RADIUS)).toBe(true);
    expect(Math.hypot(res.dest.x - wall.b.x, res.dest.y - wall.b.y)).toBeLessThan(80);

    const sim = sandbox();
    const lee = sim.getChampionBySlot(1);
    const enemy = sim.getChampionBySlot(5);
    const ux = (wall.b.x - wall.a.x) / (Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y) || 1);
    const uy = (wall.b.y - wall.a.y) / (Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y) || 1);
    enemy.x = wall.a.x;
    enemy.y = wall.a.y;
    lee.x = wall.a.x - ux * 55;
    lee.y = wall.a.y - uy * 55;
    lee.level = 6;
    lee.skillPoints = 1;
    sim.queueCommand({ slot: 1, seq: 1, intent: 'level_up', ability: 'r' });
    sim.queueCommand({ slot: 1, seq: 2, intent: 'cast_r', targetId: enemy.id });
    for (let i = 0; i < 30; i++) sim.step();

    expect(hasBodyClearance(enemy.x, enemy.y, enemy.radius)).toBe(true);
    expect(Math.hypot(enemy.x - wall.a.x, enemy.y - wall.a.y)).toBeGreaterThan(150);
  });

  it('slides wards placed inside walls onto walkable ground (Scarra ward)', () => {
    const wall = findCrossableWall();
    const wardPos = resolveWallWard(wall.a.x, wall.a.y, wall.mid.x, wall.mid.y);
    expect(isWalkableWorld(wardPos.x, wardPos.y)).toBe(true);
  });
});

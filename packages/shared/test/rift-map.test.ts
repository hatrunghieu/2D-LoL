import { describe, expect, it } from 'vitest';
import {
  BARON_PIT,
  BLUE_FOUNTAIN,
  DRAGON_PIT,
  findRiftPath,
  getBushIdAt,
  GRID_DIM,
  HERO_RADIUS,
  isPointVisibleToSources,
  isWalkableWorld,
  JUNGLE_CAMPS,
  LANE_WAYPOINTS,
  RED_FOUNTAIN,
  resolveTerrainWallSlide,
  resolveWallBlink,
  RIFT_BUSHES,
  RIFT_STRUCTURES,
  TERRAIN_GRID
} from '../src/index.js';

describe("Exact Summoner's Rift terrain & vision", () => {
  it('loads 200x200 terrain grid with connected Blue/Red fountains, 3 lanes, Baron & Dragon pits', () => {
    expect(GRID_DIM).toBe(200);
    expect(TERRAIN_GRID.length).toBe(40000);
    expect(isWalkableWorld(BLUE_FOUNTAIN.x, BLUE_FOUNTAIN.y)).toBe(true);
    expect(isWalkableWorld(RED_FOUNTAIN.x, RED_FOUNTAIN.y)).toBe(true);
    expect(isWalkableWorld(4000, 4000)).toBe(true);
    expect(isWalkableWorld(BARON_PIT.x, BARON_PIT.y)).toBe(true);
    expect(isWalkableWorld(DRAGON_PIT.x, DRAGON_PIT.y)).toBe(true);

    // Path across entire Rift from Blue fountain to Red fountain
    const path = findRiftPath(BLUE_FOUNTAIN.x, BLUE_FOUNTAIN.y, RED_FOUNTAIN.x, RED_FOUNTAIN.y);
    expect(path.length).toBeGreaterThanOrEqual(1);
    const last = path[path.length - 1]!;
    expect(Math.hypot(last.x - RED_FOUNTAIN.x, last.y - RED_FOUNTAIN.y)).toBeLessThan(120);
  });

  it('places all 22 turrets, 6 inhibitors, 2 nexuses, and 10 jungle camps on walkable terrain', () => {
    expect(RIFT_STRUCTURES.filter((s) => s.kind === 'turret').length).toBe(22);
    expect(RIFT_STRUCTURES.filter((s) => s.kind === 'inhibitor').length).toBe(6);
    expect(RIFT_STRUCTURES.filter((s) => s.kind === 'nexus').length).toBe(2);
    for (const s of RIFT_STRUCTURES) {
      expect(isWalkableWorld(s.x, s.y), `${s.team} ${s.kind} at (${s.x},${s.y})`).toBe(true);
    }
    for (const c of JUNGLE_CAMPS) {
      expect(isWalkableWorld(c.x, c.y), `camp ${c.campId} at (${c.x},${c.y})`).toBe(true);
    }
  });

  it('resolveWallBlink snaps out of Baron pit back wall onto walkable terrain', () => {
    // Upper-left of Baron pit sits inside the curved solid wall
    const dest = resolveWallBlink(BARON_PIT.x, BARON_PIT.y, BARON_PIT.x - 240, BARON_PIT.y - 240, 30);
    expect(isWalkableWorld(dest.x, dest.y)).toBe(true);
  });

  it('walks from both fountains to every camp and lane waypoint with body clearance', () => {
    const goals = [...JUNGLE_CAMPS, ...Object.values(LANE_WAYPOINTS).flat()];
    for (const start of [BLUE_FOUNTAIN, RED_FOUNTAIN]) {
      for (const goal of goals) {
        const path = findRiftPath(start.x, start.y, goal.x, goal.y);
        let pos = start;
        for (let tick = 0; tick < 1800 && path.length; tick++) {
          const next = path[0]!;
          const dx = next.x - pos.x, dy = next.y - pos.y;
          const distance = Math.hypot(dx, dy);
          const scale = Math.min(1, 11 / (distance || 1));
          pos = resolveTerrainWallSlide(pos.x + dx * scale, pos.y + dy * scale, HERO_RADIUS);
          if (distance <= 11) path.shift();
        }
        const label = `from ${start.x},${start.y} to ${goal.x},${goal.y}`;
        expect(path, label).toHaveLength(0);
        expect(Math.hypot(pos.x - goal.x, pos.y - goal.y), label).toBeLessThan(90);
      }
    }
  });

  it('enforces bush concealment unless observer shares the same bush', () => {
    const b = RIFT_BUSHES[0]!;
    const bx = (b.rect.x1 + b.rect.x2) / 2;
    const by = (b.rect.y1 + b.rect.y2) / 2;
    const bushId = getBushIdAt(bx, by);
    expect(bushId).toBe(b.id);
    expect(isPointVisibleToSources(bx, by, bushId, 0, [{ x: b.rect.x2 + 40, y: by, radius: 950, bushId: null }])).toBe(false);
    expect(isPointVisibleToSources(bx, by, bushId, 0, [{ x: bx + 10, y: by, radius: 650, bushId }])).toBe(true);
  });
});

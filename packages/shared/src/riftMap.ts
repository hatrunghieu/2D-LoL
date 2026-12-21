import {
  GRID_CELL,
  GRID_DIM,
  HERO_RADIUS,
  WORLD_SIZE,
  type Lane,
  type Rect,
  type Team,
  type Vec2
} from './constants.js';
import { clamp, distSq, pointInRect } from './geometry.js';
import {
  decodeTerrainGrid,
  EXTRACTED_BARON_PIT,
  EXTRACTED_DRAGON_PIT
} from './riftTerrainData.js';
import type { CampKind, TurretTier, VisionSource } from './types.js';

export const TERRAIN_WALL = 0;
export const TERRAIN_GROUND = 1;
export const TERRAIN_RIVER = 2;
export const TERRAIN_BLUE_BASE = 3;
export const TERRAIN_RED_BASE = 4;
export const TERRAIN_BLUE_FOUNTAIN = 5;
export const TERRAIN_RED_FOUNTAIN = 6;

/** Exact 200x200 terrain grid decoded from Summoner's_Rift_Minimap.webp. */
export const TERRAIN_GRID: Uint8Array = decodeTerrainGrid();

export function getTerrainCell(cx: number, cy: number): number {
  if (cx < 0 || cy < 0 || cx >= GRID_DIM || cy >= GRID_DIM) return TERRAIN_WALL;
  return TERRAIN_GRID[cy * GRID_DIM + cx] ?? TERRAIN_WALL;
}

export function getTerrainAtWorld(wx: number, wy: number): number {
  return getTerrainCell(Math.floor(wx / GRID_CELL), Math.floor(wy / GRID_CELL));
}

export function isCellBlocked(cx: number, cy: number): boolean {
  return getTerrainCell(cx, cy) === TERRAIN_WALL;
}

export function isWalkableWorld(wx: number, wy: number): boolean {
  return getTerrainAtWorld(wx, wy) !== TERRAIN_WALL;
}

/** Find nearest walkable cell center (spiral search). */
function findNearestWalkableCell(cx: number, cy: number, maxRad = 20): { cx: number; cy: number } {
  const scx = clamp(cx, 0, GRID_DIM - 1);
  const scy = clamp(cy, 0, GRID_DIM - 1);
  if (!isCellBlocked(scx, scy)) return { cx: scx, cy: scy };
  for (let rad = 1; rad <= maxRad; rad++) {
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
        const nx = clamp(scx + dx, 0, GRID_DIM - 1);
        const ny = clamp(scy + dy, 0, GRID_DIM - 1);
        if (!isCellBlocked(nx, ny)) return { cx: nx, cy: ny };
      }
    }
  }
  return { cx: 100, cy: 100 };
}

export function snapToWalkable(wx: number, wy: number): Vec2 {
  if (isWalkableWorld(wx, wy)) return { x: wx, y: wy };
  const c = findNearestWalkableCell(Math.floor(wx / GRID_CELL), Math.floor(wy / GRID_CELL));
  return { x: c.cx * GRID_CELL + GRID_CELL / 2, y: c.cy * GRID_CELL + GRID_CELL / 2 };
}

/** Exact conversion from Riot API Map 11 coords (14900x14900, y-up) to 8000x8000 y-down. */
function riotToWorld(rx: number, ry: number): Vec2 {
  const wx = (rx / 14900) * WORLD_SIZE;
  const wy = (1 - ry / 14900) * WORLD_SIZE;
  return snapToWalkable(Math.round(wx), Math.round(wy));
}

export function mirrorPoint(p: Vec2): Vec2 {
  return { x: WORLD_SIZE - p.x, y: WORLD_SIZE - p.y };
}

/** Kept empty for compatibility; actual collision uses exact 200x200 TERRAIN_GRID. */
export const RIFT_WALLS: readonly Rect[] = [];

export const DRAGON_PIT: Vec2 = snapToWalkable(EXTRACTED_DRAGON_PIT.x, EXTRACTED_DRAGON_PIT.y);
export const BARON_PIT: Vec2 = snapToWalkable(EXTRACTED_BARON_PIT.x, EXTRACTED_BARON_PIT.y);

/** Curved Summoner's Rift lane waypoints tracing Top/Mid/Bot lanes cleanly. */
export const LANE_WAYPOINTS: Readonly<Record<Lane, readonly Vec2[]>> = {
  top: [
    snapToWalkable(600, 6250),
    snapToWalkable(620, 5050),
    snapToWalkable(540, 3550),
    snapToWalkable(540, 2250),
    snapToWalkable(680, 1280),
    snapToWalkable(1280, 680),
    snapToWalkable(2250, 540),
    snapToWalkable(3600, 540),
    snapToWalkable(5100, 580),
    snapToWalkable(6350, 600)
  ],
  mid: [
    snapToWalkable(1400, 6600),
    snapToWalkable(2050, 5950),
    snapToWalkable(3100, 4880),
    snapToWalkable(4000, 4000),
    snapToWalkable(4900, 3120),
    snapToWalkable(5950, 2050),
    snapToWalkable(6600, 1400)
  ],
  bot: [
    snapToWalkable(1750, 7400),
    snapToWalkable(2900, 7420),
    snapToWalkable(4400, 7460),
    snapToWalkable(5750, 7460),
    snapToWalkable(6720, 7320),
    snapToWalkable(7320, 6720),
    snapToWalkable(7460, 5750),
    snapToWalkable(7440, 4400),
    snapToWalkable(7400, 2900),
    snapToWalkable(7380, 1750)
  ]
};

export interface StructurePlacement {
  team: Team;
  kind: 'turret' | 'inhibitor' | 'nexus';
  lane?: Lane;
  tier?: TurretTier;
  x: number;
  y: number;
}

function makeStruct(
  team: Team,
  kind: 'turret' | 'inhibitor' | 'nexus',
  rx: number,
  ry: number,
  lane?: Lane,
  tier?: TurretTier
): StructurePlacement {
  const p = riotToWorld(rx, ry);
  return { team, kind, lane, tier, x: p.x, y: p.y };
}

/** Exact Riot API Map 11 coordinates for all 22 turrets, 6 inhibitors, and 2 nexuses. */
export const RIFT_STRUCTURES: readonly StructurePlacement[] = [
  // Blue Base & Nexus
  makeStruct('blue', 'nexus', 1560, 1620),
  makeStruct('blue', 'turret', 1748, 2270, undefined, 'nexus_turret'),
  makeStruct('blue', 'turret', 2177, 1807, undefined, 'nexus_turret'),

  // Blue Top
  makeStruct('blue', 'inhibitor', 1171, 3571, 'top'),
  makeStruct('blue', 'turret', 1169, 4287, 'top', 'inhib_turret'),
  makeStruct('blue', 'turret', 1512, 6699, 'top', 'inner'),
  makeStruct('blue', 'turret', 981, 10441, 'top', 'outer'),

  // Blue Mid
  makeStruct('blue', 'inhibitor', 3203, 3208, 'mid'),
  makeStruct('blue', 'turret', 3651, 3696, 'mid', 'inhib_turret'),
  makeStruct('blue', 'turret', 5048, 4812, 'mid', 'inner'),
  makeStruct('blue', 'turret', 5846, 6396, 'mid', 'outer'),

  // Blue Bot
  makeStruct('blue', 'inhibitor', 3452, 1236, 'bot'),
  makeStruct('blue', 'turret', 4281, 1253, 'bot', 'inhib_turret'),
  makeStruct('blue', 'turret', 6919, 1483, 'bot', 'inner'),
  makeStruct('blue', 'turret', 10504, 1029, 'bot', 'outer'),

  // Red Base & Nexus
  makeStruct('red', 'nexus', 13260, 13200),
  makeStruct('red', 'turret', 12611, 13084, undefined, 'nexus_turret'),
  makeStruct('red', 'turret', 13052, 12612, undefined, 'nexus_turret'),

  // Red Top
  makeStruct('red', 'inhibitor', 11261, 13676, 'top'),
  makeStruct('red', 'turret', 10481, 13650, 'top', 'inhib_turret'),
  makeStruct('red', 'turret', 7943, 13411, 'top', 'inner'),
  makeStruct('red', 'turret', 4318, 13875, 'top', 'outer'),

  // Red Mid
  makeStruct('red', 'inhibitor', 11598, 11667, 'mid'),
  makeStruct('red', 'turret', 11134, 11207, 'mid', 'inhib_turret'),
  makeStruct('red', 'turret', 9767, 10113, 'mid', 'inner'),
  makeStruct('red', 'turret', 8955, 8510, 'mid', 'outer'),

  // Red Bot
  makeStruct('red', 'inhibitor', 13604, 11316, 'bot'),
  makeStruct('red', 'turret', 13624, 10572, 'bot', 'inhib_turret'),
  makeStruct('red', 'turret', 13327, 8226, 'bot', 'inner'),
  makeStruct('red', 'turret', 13866, 4505, 'bot', 'outer')
];

export interface CampDef {
  campId: string;
  campKind: CampKind;
  teamSide: Team | 'neutral';
  x: number;
  y: number;
  maxHp: number;
  damage: number;
  armor: number;
  radius: number;
}

function makeCamp(
  campId: string,
  campKind: CampKind,
  teamSide: Team | 'neutral',
  rx: number,
  ry: number,
  maxHp: number,
  damage: number,
  armor: number,
  radius: number
): CampDef {
  const p = riotToWorld(rx, ry);
  return { campId, campKind, teamSide, x: p.x, y: p.y, maxHp, damage, armor, radius };
}

export const JUNGLE_CAMPS: readonly CampDef[] = [
  // Blue-side jungle (Riot API coords mapped & snapped cleanly to walkable clearings)
  makeCamp('blue_sentinel_b', 'blue_buff', 'blue', 3870, 7890, 1350, 55, 18, 38),
  makeCamp('gromp_b', 'gromp', 'blue', 2110, 8450, 1050, 52, 16, 32),
  makeCamp('wolves_b', 'wolves', 'blue', 3800, 6450, 820, 40, 10, 30),
  makeCamp('raptors_b', 'raptors', 'blue', 7050, 5350, 820, 44, 10, 30),
  makeCamp('red_bramble_b', 'red_buff', 'blue', 7760, 4010, 1350, 58, 18, 38),
  makeCamp('krugs_b', 'krugs', 'blue', 8400, 2700, 1100, 48, 16, 32),

  // Red-side jungle
  makeCamp('blue_sentinel_r', 'blue_buff', 'red', 11030, 7010, 1350, 55, 18, 38),
  makeCamp('gromp_r', 'gromp', 'red', 12700, 6450, 1050, 52, 16, 32),
  makeCamp('wolves_r', 'wolves', 'red', 11050, 8450, 820, 40, 10, 30),
  makeCamp('raptors_r', 'raptors', 'red', 7850, 9550, 820, 44, 10, 30),
  makeCamp('red_bramble_r', 'red_buff', 'red', 7100, 10890, 1350, 58, 18, 38),
  makeCamp('krugs_r', 'krugs', 'red', 6400, 12150, 1100, 48, 16, 32),

  // River Scuttlers (grant speed & vision shrine on kill)
  makeCamp('scuttler_top', 'scuttler', 'neutral', 4400, 9600, 780, 0, 12, 26),
  makeCamp('scuttler_bot', 'scuttler', 'neutral', 10500, 5170, 780, 0, 12, 26),

  // Epic Objectives at EXACT extracted river pit centroids
  { campId: 'dragon', campKind: 'dragon', teamSide: 'neutral', x: DRAGON_PIT.x, y: DRAGON_PIT.y, maxHp: 4200, damage: 105, armor: 28, radius: 52 },
  { campId: 'baron', campKind: 'baron', teamSide: 'neutral', x: BARON_PIT.x, y: BARON_PIT.y, maxHp: 6800, damage: 145, armor: 40, radius: 60 }
];

export interface BushDef {
  id: number;
  rect: Rect;
}

function makeBush(id: number, rx: number, ry: number, halfW = 105, halfH = 85): BushDef {
  const c = riotToWorld(rx, ry);
  return {
    id,
    rect: { x1: c.x - halfW, y1: c.y - halfH, x2: c.x + halfW, y2: c.y + halfH }
  };
}

/** 18 iconic Summoner's Rift bushes mapped from real Riot coordinates onto walkable ground. */
export const RIFT_BUSHES: readonly BushDef[] = [
  // Top lane bushes (3)
  makeBush(1, 1450, 11850, 70, 125),
  makeBush(2, 2250, 12800, 95, 95),
  makeBush(3, 3050, 13450, 125, 70),
  // Bot lane bushes (3)
  makeBush(4, 11850, 1450, 125, 70),
  makeBush(5, 12800, 2250, 95, 95),
  makeBush(6, 13450, 3050, 70, 125),
  // Mid river bushes (2)
  makeBush(7, 6500, 8150, 80, 115),
  makeBush(8, 8450, 6650, 80, 115),
  // River dot/pixel bushes (2)
  makeBush(9, 5580, 9220, 85, 85),
  makeBush(10, 9320, 5680, 85, 85),
  // Tri-bushes (2)
  makeBush(11, 2980, 11050, 95, 85),
  makeBush(12, 11880, 3950, 95, 85),
  // Buff/jungle bushes (4)
  makeBush(13, 3450, 7750, 85, 85),
  makeBush(14, 11450, 7150, 85, 85),
  makeBush(15, 7380, 3420, 95, 80),
  makeBush(16, 7520, 11480, 95, 80),
  // River-entrance corner bushes (2)
  makeBush(17, 4520, 11920, 85, 85),
  makeBush(18, 10380, 2980, 85, 85)
];

/**
 * Exact grid-based circle-vs-wall slide against the 200x200 Summoner's Rift terrain grid.
 */
export function resolveTerrainWallSlide(x: number, y: number, radius: number): Vec2 {
  let px = clamp(x, radius, WORLD_SIZE - radius);
  let py = clamp(y, radius, WORLD_SIZE - radius);

  for (let iter = 0; iter < 3; iter++) {
    const cx0 = clamp(Math.floor((px - radius) / GRID_CELL) - 1, 0, GRID_DIM - 1);
    const cx1 = clamp(Math.floor((px + radius) / GRID_CELL) + 1, 0, GRID_DIM - 1);
    const cy0 = clamp(Math.floor((py - radius) / GRID_CELL) - 1, 0, GRID_DIM - 1);
    const cy1 = clamp(Math.floor((py + radius) / GRID_CELL) + 1, 0, GRID_DIM - 1);

    let pushed = false;
    for (let cy = cy0; cy <= cy1; cy++) {
      const rY1 = cy * GRID_CELL;
      const rY2 = rY1 + GRID_CELL;
      for (let cx = cx0; cx <= cx1; cx++) {
        if (!isCellBlocked(cx, cy)) continue;
        const rX1 = cx * GRID_CELL;
        const rX2 = rX1 + GRID_CELL;

        const nearX = clamp(px, rX1, rX2);
        const nearY = clamp(py, rY1, rY2);
        const dx = px - nearX;
        const dy = py - nearY;
        const d2 = dx * dx + dy * dy;

        if (d2 < radius * radius) {
          pushed = true;
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            const push = radius - d;
            px += (dx / d) * push;
            py += (dy / d) * push;
          } else {
            const left = px - rX1;
            const right = rX2 - px;
            const top = py - rY1;
            const bottom = rY2 - py;
            const m = Math.min(left, right, top, bottom);
            if (m === top) py = rY1 - radius;
            else if (m === bottom) py = rY2 + radius;
            else if (m === left) px = rX1 - radius;
            else px = rX2 + radius;
          }
        }
      }
    }
    if (!pushed) break;
  }

  return {
    x: clamp(px, radius, WORLD_SIZE - radius),
    y: clamp(py, radius, WORLD_SIZE - radius)
  };
}

/** Fast segment check against solid TERRAIN_WALL cells (used by skillshots). */
export function segmentHitsTerrainWall(x1: number, y1: number, x2: number, y2: number, radius = 0): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(len / 18));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wx = x1 + dx * t;
    const wy = y1 + dy * t;
    const cx = Math.floor(wx / GRID_CELL);
    const cy = Math.floor(wy / GRID_CELL);
    if (isCellBlocked(cx, cy)) return true;
    if (radius > 8) {
      if (
        isCellBlocked(Math.floor((wx + radius) / GRID_CELL), cy) ||
        isCellBlocked(Math.floor((wx - radius) / GRID_CELL), cy) ||
        isCellBlocked(cx, Math.floor((wy + radius) / GRID_CELL)) ||
        isCellBlocked(cx, Math.floor((wy - radius) / GRID_CELL))
      ) {
        return true;
      }
    }
  }
  return false;
}

/** Fast LOS across the 200x200 terrain grid (Bresenham). */
export function hasGridLOS(ax: number, ay: number, bx: number, by: number): boolean {
  const x0 = clamp(Math.floor(ax / GRID_CELL), 0, GRID_DIM - 1);
  const y0 = clamp(Math.floor(ay / GRID_CELL), 0, GRID_DIM - 1);
  const x1 = clamp(Math.floor(bx / GRID_CELL), 0, GRID_DIM - 1);
  const y1 = clamp(Math.floor(by / GRID_CELL), 0, GRID_DIM - 1);

  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    if (isCellBlocked(cx, cy)) return false;
    if (cx === x1 && cy === y1) return true;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
}

// A champion is wider than one grid cell. At cell centers the nearest
// diagonal wall corner is only 28.3 units away, so include diagonals too.
const heroClearance = Uint8Array.from(TERRAIN_GRID, (_, i) => {
  const x = i % GRID_DIM, y = Math.floor(i / GRID_DIM);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (isCellBlocked(x + dx, y + dy)) return 0;
    }
  }
  return 1;
});

function fitsHero(cx: number, cy: number): boolean {
  return cx >= 0 && cy >= 0 && cx < GRID_DIM && cy < GRID_DIM && heroClearance[cy * GRID_DIM + cx] === 1;
}

function nearestHeroCell(x: number, y: number): { cx: number; cy: number } {
  const cx = Math.floor(x / GRID_CELL), cy = Math.floor(y / GRID_CELL);
  if (fitsHero(cx, cy)) return { cx, cy };
  let best = Infinity, result = { cx, cy };
  for (let r = 1; r < GRID_DIM && (r - 1) ** 2 * GRID_CELL ** 2 <= best; r++) {
    for (let j = cy - r; j <= cy + r; j++) {
      for (let i = cx - r; i <= cx + r; i++) {
        if ((Math.abs(i - cx) !== r && Math.abs(j - cy) !== r) || !fitsHero(i, j)) continue;
        const d = distSq(x, y, (i + 0.5) * GRID_CELL, (j + 0.5) * GRID_CELL);
        if (d < best) { best = d; result = { cx: i, cy: j }; }
      }
    }
  }
  return result;
}

// Test the swept body when removing bends. A half-cell stride leaves
// enough clearance in open cells, with a tighter check beside a wall.
function clearWalk(ax: number, ay: number, bx: number, by: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (GRID_CELL / 2)));
  for (let i = 0; i <= n; i++) {
    const x = ax + (bx - ax) * (i / n), y = ay + (by - ay) * (i / n);
    const cx = Math.floor(x / GRID_CELL), cy = Math.floor(y / GRID_CELL);
    if (fitsHero(cx, cy)) continue;
    const radius = HERO_RADIUS + (i === 0 || i === n ? 0 : 2);
    for (let j = cy-1; j <= cy+1; j++) {
      for (let k = cx-1; k <= cx+1; k++) {
        if (!isCellBlocked(k, j)) continue;
        const px = clamp(x, k * GRID_CELL, (k+1)*GRID_CELL);
        const py = clamp(y, j * GRID_CELL, (j+1)*GRID_CELL);
        if (distSq(x, y, px, py) < radius * radius) return false;
      }
    }
  }
  return true;
}

/**
 * Fast A* pathfinder on the exact 200x200 Summoner's Rift terrain grid
 * with string-pulling LOS smoothing.
 */
export function findRiftPath(sx: number, sy: number, gx: number, gy: number): Vec2[] {
  const safeGoal = { x: clamp(gx, HERO_RADIUS, WORLD_SIZE-HERO_RADIUS), y: clamp(gy, HERO_RADIUS, WORLD_SIZE-HERO_RADIUS) };
  if (clearWalk(sx, sy, safeGoal.x, safeGoal.y)) return [safeGoal];

  const sc = nearestHeroCell(sx, sy);
  const gc = nearestHeroCell(safeGoal.x, safeGoal.y);

  const total = GRID_DIM * GRID_DIM;
  const gScore = new Float32Array(total).fill(1e9);
  const closed = new Uint8Array(total);
  const cameFrom = new Int32Array(total).fill(-1);

  const startIdx = sc.cy * GRID_DIM + sc.cx;
  const goalIdx = gc.cy * GRID_DIM + gc.cx;
  gScore[startIdx] = 0;

  const heapF: number[] = [Math.hypot(gc.cx - sc.cx, gc.cy - sc.cy)];
  const heapI: number[] = [startIdx];

  const push = (f: number, i: number) => {
    let k = heapI.length;
    heapF.push(f);
    heapI.push(i);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapF[p]! <= f) break;
      heapF[k] = heapF[p]!;
      heapI[k] = heapI[p]!;
      k = p;
    }
    heapF[k] = f;
    heapI[k] = i;
  };

  const pop = (): number => {
    const top = heapI[0]!;
    const lastF = heapF.pop()!;
    const lastI = heapI.pop()!;
    if (heapI.length > 0) {
      heapF[0] = lastF;
      heapI[0] = lastI;
      let k = 0;
      const n = heapI.length;
      while (true) {
        const l = k * 2 + 1;
        const r = l + 1;
        let sm = k;
        if (l < n && heapF[l]! < heapF[sm]!) sm = l;
        if (r < n && heapF[r]! < heapF[sm]!) sm = r;
        if (sm === k) break;
        const tf = heapF[k]!;
        const ti = heapI[k]!;
        heapF[k] = heapF[sm]!;
        heapI[k] = heapI[sm]!;
        heapF[sm] = tf;
        heapI[sm] = ti;
        k = sm;
      }
    }
    return top;
  };

  const dirs = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414]
  ] as const;

  let expanded = 0;
  let found = false;
  while (heapI.length > 0 && expanded < total) {
    const cur = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    expanded++;
    if (cur === goalIdx) {
      found = true;
      break;
    }
    const cx = cur % GRID_DIM;
    const cy = Math.floor(cur / GRID_DIM);
    const cg = gScore[cur]!;

    for (const [dx, dy, cost] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!fitsHero(nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!fitsHero(cx + dx, cy) || !fitsHero(cx, cy + dy))) continue;
      const ni = ny * GRID_DIM + nx;
      if (closed[ni]) continue;

      const ng = cg + cost;
      if (ng < gScore[ni]!) {
        gScore[ni] = ng;
        cameFrom[ni] = cur;
        push(ng + Math.hypot(gc.cx - nx, gc.cy - ny), ni);
      }
    }
  }

  if (!found) return [];

  const raw: Vec2[] = [];
  let cur = goalIdx;
  while (cur !== -1) {
    raw.push({
      x: (cur % GRID_DIM) * GRID_CELL + GRID_CELL / 2,
      y: Math.floor(cur / GRID_DIM) * GRID_CELL + GRID_CELL / 2
    });
    cur = cameFrom[cur]!;
  }
  raw.reverse();
  const end = raw[raw.length - 1]!;
  if (clearWalk(end.x, end.y, safeGoal.x, safeGoal.y)) raw.push(safeGoal);
  const smooth: Vec2[] = [];
  let ax = sx;
  let ay = sy;
  let i = 0;
  while (i < raw.length) {
    let farthest = i;
    for (let j = raw.length - 1; j > i; j--) {
      const pt = raw[j]!;
      if (clearWalk(ax, ay, pt.x, pt.y)) {
        farthest = j;
        break;
      }
    }
    const chosen = raw[farthest]!;
    smooth.push(chosen);
    ax = chosen.x;
    ay = chosen.y;
    i = farthest + 1;
  }
  return smooth;
}

/** Check whether a circular body at (x, y) with given radius overlaps any solid wall cell. */
export function hasBodyClearance(x: number, y: number, radius: number): boolean {
  if (x < radius || x > WORLD_SIZE - radius || y < radius || y > WORLD_SIZE - radius) return false;
  const cx0 = Math.floor((x - radius) / GRID_CELL);
  const cx1 = Math.floor((x + radius) / GRID_CELL);
  const cy0 = Math.floor((y - radius) / GRID_CELL);
  const cy1 = Math.floor((y + radius) / GRID_CELL);
  const r2 = radius * radius;
  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      if (!isCellBlocked(cx, cy)) continue;
      const px = clamp(x, cx * GRID_CELL, (cx + 1) * GRID_CELL);
      const py = clamp(y, cy * GRID_CELL, (cy + 1) * GRID_CELL);
      const dx = x - px;
      const dy = y - py;
      if (dx * dx + dy * dy < r2) return false;
    }
  }
  return true;
}

/** Backtrack from (tx, ty) toward (sx, sy) to find the farthest clear point along the ray. */
function lastClearPointOnRay(sx: number, sy: number, tx: number, ty: number, radius: number): Vec2 {
  const dx = tx - sx;
  const dy = ty - sy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return resolveTerrainWallSlide(sx, sy, radius);
  const steps = Math.max(1, Math.ceil(len / 8));
  for (let i = steps - 1; i >= 0; i--) {
    const t = i / steps;
    const px = sx + dx * t;
    const py = sy + dy * t;
    if (hasBodyClearance(px, py, radius)) {
      return { x: clamp(px, radius, WORLD_SIZE - radius), y: clamp(py, radius, WORLD_SIZE - radius) };
    }
  }
  return resolveTerrainWallSlide(sx, sy, radius);
}

/**
 * Wall-hop helper for Flash, Ezreal E, Ahri R, Lee Sin W (and wards).
 * Follows League of Legends' >50% wall rule:
 * - Lands cleanly at (tx, ty) if clear.
 * - Otherwise snaps to the nearest valid ground within maxWallExtend of (tx, ty),
 *   preventing backwards snap or teleporting across overly thick walls.
 */
export function resolveWallBlink(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  radius: number,
  maxWallExtend = 280
): Vec2 {
  const clampedX = clamp(tx, radius, WORLD_SIZE - radius);
  const clampedY = clamp(ty, radius, WORLD_SIZE - radius);
  if (hasBodyClearance(clampedX, clampedY, radius)) {
    return { x: clampedX, y: clampedY };
  }

  let candidate: Vec2 | null = null;
  if (radius >= 22) {
    const hc = nearestHeroCell(clampedX, clampedY);
    if (fitsHero(hc.cx, hc.cy)) {
      candidate = resolveTerrainWallSlide(hc.cx * GRID_CELL + GRID_CELL / 2, hc.cy * GRID_CELL + GRID_CELL / 2, radius);
    }
  } else {
    const wc = findNearestWalkableCell(
      Math.floor(clampedX / GRID_CELL),
      Math.floor(clampedY / GRID_CELL),
      Math.ceil(maxWallExtend / GRID_CELL)
    );
    candidate = resolveTerrainWallSlide(wc.cx * GRID_CELL + GRID_CELL / 2, wc.cy * GRID_CELL + GRID_CELL / 2, radius);
  }

  if (candidate && hasBodyClearance(candidate.x, candidate.y, radius)) {
    const extendDist = Math.hypot(candidate.x - clampedX, candidate.y - clampedY);
    if (extendDist <= maxWallExtend) {
      const aimX = clampedX - sx;
      const aimY = clampedY - sy;
      const moveX = candidate.x - sx;
      const moveY = candidate.y - sy;
      const forwardDot = moveX * aimX + moveY * aimY;
      // Avoid blinking backwards behind the starting position if the snap overshot behind us
      if (forwardDot >= 0 || extendDist < Math.hypot(clampedX - sx, clampedY - sy) * 0.5) {
        return candidate;
      }
    }
  }

  return lastClearPointOnRay(sx, sy, clampedX, clampedY, radius);
}

/**
 * Wall-dash helper for straight-line wall-crossing dashes & knockbacks (e.g. Lee Sin R).
 * Crosses thin walls cleanly when the landing spot is valid within maxWallExtend;
 * otherwise stops neatly against the near edge of the wall.
 */
export function resolveWallDash(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  radius: number,
  maxWallExtend = 240
): { dest: Vec2; crossedWall: boolean } {
  const clampedX = clamp(tx, radius, WORLD_SIZE - radius);
  const clampedY = clamp(ty, radius, WORLD_SIZE - radius);
  const wallBetween = segmentHitsTerrainWall(sx, sy, clampedX, clampedY, 2);
  if (!wallBetween && hasBodyClearance(clampedX, clampedY, radius)) {
    return { dest: { x: clampedX, y: clampedY }, crossedWall: false };
  }
  const dest = resolveWallBlink(sx, sy, clampedX, clampedY, radius, maxWallExtend);
  const crossedWall = wallBetween && segmentHitsTerrainWall(sx, sy, dest.x, dest.y, 2);
  return { dest, crossedWall };
}

/** Scarra-style wall-ward helper: slides a ward out of a wall to the nearest walkable edge. */
export function resolveWallWard(sx: number, sy: number, tx: number, ty: number): Vec2 {
  return resolveWallBlink(sx, sy, tx, ty, 14, 300);
}

export function getBushIdAt(x: number, y: number): number | null {
  for (const b of RIFT_BUSHES) {
    if (pointInRect(x, y, b.rect)) return b.id;
  }
  return null;
}

export function isPointVisibleToSources(
  x: number,
  y: number,
  bushId: number | null,
  revealTicksLeft: number,
  sources: readonly VisionSource[]
): boolean {
  if (revealTicksLeft > 0) return true;
  for (const s of sources) {
    if (distSq(x, y, s.x, s.y) > s.radius * s.radius) continue;
    if (bushId !== null && s.bushId !== bushId) continue;
    return true;
  }
  return false;
}

import { WORLD_HEIGHT, WORLD_WIDTH, type Rect, type Vec2 } from './constants.js';

export function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function pointInRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2;
}

export function expandRect(r: Rect, margin: number): Rect {
  return {
    x1: r.x1 - margin,
    y1: r.y1 - margin,
    x2: r.x2 + margin,
    y2: r.y2 + margin
  };
}

/**
 * Earliest intersection t in [0, 1] of segment (x1,y1)->(x2,y2) against axis-aligned rect.
 * Returns null if no intersection.
 */
export function segmentVsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rect: Rect
): number | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-12) {
    if (x1 < rect.x1 || x1 > rect.x2) return null;
  } else {
    const invDx = 1 / dx;
    let t1 = (rect.x1 - x1) * invDx;
    let t2 = (rect.x2 - x1) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-12) {
    if (y1 < rect.y1 || y1 > rect.y2) return null;
  } else {
    const invDy = 1 / dy;
    let t1 = (rect.y1 - y1) * invDy;
    let t2 = (rect.y2 - y1) * invDy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : null;
}

/**
 * Earliest intersection t in [0, 1] of segment (x1,y1)->(x2,y2) against circle (cx,cy,r).
 * Returns 0 if start point is already inside circle.
 */
export function segmentVsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  r: number
): number | null {
  const fx = x1 - cx;
  const fy = y1 - cy;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0;

  const dx = x2 - x1;
  const dy = y2 - y1;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return null;

  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t >= 0 && t <= 1) return t;
  return null;
}

/** Returns true if a circle intersects a forward-facing oriented rectangle (used for Brin Q). */
export function circleVsObb(
  cx: number,
  cy: number,
  radius: number,
  ox: number,
  oy: number,
  dirX: number,
  dirY: number,
  length: number,
  halfWidth: number
): boolean {
  const rx = cx - ox;
  const ry = cy - oy;
  const perpX = -dirY;
  const perpY = dirX;
  const localForward = rx * dirX + ry * dirY;
  const localSide = rx * perpX + ry * perpY;

  const clampedF = clamp(localForward, 0, length);
  const clampedS = clamp(localSide, -halfWidth, halfWidth);
  const df = localForward - clampedF;
  const ds = localSide - clampedS;
  return df * df + ds * ds <= radius * radius;
}

/** Check if a circle overlaps any reef rect. */
export function circleOverlapsReef(x: number, y: number, radius: number, reefs: readonly Rect[]): boolean {
  for (const r of reefs) {
    const cx = clamp(x, r.x1, r.x2);
    const cy = clamp(y, r.y1, r.y2);
    const dx = x - cx;
    const dy = y - cy;
    if (dx * dx + dy * dy < radius * radius) return true;
  }
  return false;
}

/** Resolve circle push-out and wall sliding against reef rects and world bounds. */
export function resolveCircleWallSlide(
  x: number,
  y: number,
  radius: number,
  reefs: readonly Rect[]
): Vec2 {
  let px = clamp(x, radius, WORLD_WIDTH - radius);
  let py = clamp(y, radius, WORLD_HEIGHT - radius);

  for (let iter = 0; iter < 3; iter++) {
    let pushed = false;
    for (const r of reefs) {
      const cx = clamp(px, r.x1, r.x2);
      const cy = clamp(py, r.y1, r.y2);
      const dx = px - cx;
      const dy = py - cy;
      const d2 = dx * dx + dy * dy;

      if (d2 < radius * radius) {
        pushed = true;
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2);
          const push = radius - d;
          px += (dx / d) * push;
          py += (dy / d) * push;
        } else {
          // Inside rect center: push out along nearest edge
          const left = px - r.x1;
          const right = r.x2 - px;
          const top = py - r.y1;
          const bottom = r.y2 - py;
          const m = Math.min(left, right, top, bottom);
          if (m === top) py = r.y1 - radius;
          else if (m === bottom) py = r.y2 + radius;
          else if (m === left) px = r.x1 - radius;
          else px = r.x2 + radius;
        }
      }
    }
    if (!pushed) break;
  }

  return {
    x: clamp(px, radius, WORLD_WIDTH - radius),
    y: clamp(py, radius, WORLD_HEIGHT - radius)
  };
}

/** Returns true if a segment has clear line of sight past all expanded reefs. */
export function hasClearPath(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
  reefs: readonly Rect[]
): boolean {
  for (const r of reefs) {
    const t = segmentVsRect(ax, ay, bx, by, expandRect(r, radius - 0.5));
    if (t !== null) return false;
  }
  return true;
}

/**
 * Lightweight deterministic visibility-graph shortest path around the two reefs
 * using body clearance so heroes never snag on reef corners.
 */
export function computeWaypointsAroundReefs(
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  radius: number,
  reefs: readonly Rect[]
): Vec2[] {
  // Clamp goal outside any reef first
  const safeGoal = resolveCircleWallSlide(gx, gy, radius + 1, reefs);
  const safeStart = resolveCircleWallSlide(sx, sy, radius + 1, reefs);

  if (hasClearPath(safeStart.x, safeStart.y, safeGoal.x, safeGoal.y, radius, reefs)) {
    return [safeGoal];
  }

  const pad = radius + 6;
  const nodes: Vec2[] = [safeStart, safeGoal];
  for (const r of reefs) {
    nodes.push(
      { x: clamp(r.x1 - pad, radius, WORLD_WIDTH - radius), y: clamp(r.y1 - pad, radius, WORLD_HEIGHT - radius) },
      { x: clamp(r.x2 + pad, radius, WORLD_WIDTH - radius), y: clamp(r.y1 - pad, radius, WORLD_HEIGHT - radius) },
      { x: clamp(r.x1 - pad, radius, WORLD_WIDTH - radius), y: clamp(r.y2 + pad, radius, WORLD_HEIGHT - radius) },
      { x: clamp(r.x2 + pad, radius, WORLD_WIDTH - radius), y: clamp(r.y2 + pad, radius, WORLD_HEIGHT - radius) }
    );
  }

  // Filter out corner nodes that sit inside another reef (unlikely, defensive)
  const n = nodes.length;
  const INF = 1e18;
  const gScore = new Float64Array(n).fill(INF);
  const prev = new Int32Array(n).fill(-1);
  const visited = new Uint8Array(n);
  gScore[0] = 0;

  for (let step = 0; step < n; step++) {
    let u = -1;
    let best = INF;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && gScore[i]! < best) {
        best = gScore[i]!;
        u = i;
      }
    }
    if (u === -1 || u === 1) break;
    visited[u] = 1;

    const nu = nodes[u]!;
    for (let v = 0; v < n; v++) {
      if (visited[v]) continue;
      const nv = nodes[v]!;
      if (!hasClearPath(nu.x, nu.y, nv.x, nv.y, radius, reefs)) continue;
      const nd = best + dist(nu.x, nu.y, nv.x, nv.y);
      if (nd < gScore[v]!) {
        gScore[v] = nd;
        prev[v] = u;
      }
    }
  }

  if (prev[1] === -1) {
    return [safeGoal];
  }

  const path: Vec2[] = [];
  let cur = 1;
  while (cur !== 0 && cur !== -1) {
    path.push(nodes[cur]!);
    cur = prev[cur]!;
  }
  path.reverse();
  return path;
}

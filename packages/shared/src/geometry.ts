import { WORLD_SIZE, type Rect, type Vec2 } from './constants.js';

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
    const inv = 1 / dx;
    let t1 = (rect.x1 - x1) * inv;
    let t2 = (rect.x2 - x1) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-12) {
    if (y1 < rect.y1 || y1 > rect.y2) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (rect.y1 - y1) * inv;
    let t2 = (rect.y2 - y1) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : null;
}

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
  return t >= 0 && t <= 1 ? t : null;
}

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
  const fwd = rx * dirX + ry * dirY;
  const side = rx * perpX + ry * perpY;
  const cf = clamp(fwd, 0, length);
  const cs = clamp(side, -halfWidth, halfWidth);
  const df = fwd - cf;
  const ds = side - cs;
  return df * df + ds * ds <= radius * radius;
}

export function resolveCircleWallSlide(
  x: number,
  y: number,
  radius: number,
  walls: readonly Rect[]
): Vec2 {
  let px = clamp(x, radius, WORLD_SIZE - radius);
  let py = clamp(y, radius, WORLD_SIZE - radius);

  for (let iter = 0; iter < 3; iter++) {
    let pushed = false;
    for (const r of walls) {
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
    x: clamp(px, radius, WORLD_SIZE - radius),
    y: clamp(py, radius, WORLD_SIZE - radius)
  };
}

export function circleOverlapsWalls(x: number, y: number, radius: number, walls: readonly Rect[]): boolean {
  for (const r of walls) {
    const cx = clamp(x, r.x1, r.x2);
    const cy = clamp(y, r.y1, r.y2);
    const dx = x - cx;
    const dy = y - cy;
    if (dx * dx + dy * dy < radius * radius) return true;
  }
  return false;
}

export function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const onSeg = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    rx >= Math.min(px, qx) - 1e-6 &&
    rx <= Math.max(px, qx) + 1e-6 &&
    ry >= Math.min(py, qy) - 1e-6 &&
    ry <= Math.max(py, qy) + 1e-6;
  if (Math.abs(d1) < 1e-6 && onSeg(ax, ay, bx, by, cx, cy)) return true;
  if (Math.abs(d2) < 1e-6 && onSeg(ax, ay, bx, by, dx, dy)) return true;
  if (Math.abs(d3) < 1e-6 && onSeg(cx, cy, dx, dy, ax, ay)) return true;
  if (Math.abs(d4) < 1e-6 && onSeg(cx, cy, dx, dy, bx, by)) return true;
  return false;
}

import { segmentVsCircle } from './geometry.js';
import { hasBodyClearance, resolveTerrainWallSlide } from './riftMap.js';
import type { ChampionEntity, JungleMonsterEntity, MinionEntity, ProjectileEntity, StructureEntity, ZoneEntity } from './types.js';

type Unit = ChampionEntity | MinionEntity | JungleMonsterEntity | StructureEntity;
type Impact = { unit: Unit; time: number };
export type Body = ChampionEntity | MinionEntity | JungleMonsterEntity;

// Body collision is independent of whether an ability can hit this champion.
export function isGhosted(c: ChampionEntity): boolean {
  return c.ghostTicks > 0 || c.garenESpinTicks > 0 || c.yiRTicks > 0 || c.jinxExcitedTicks > 0;
}

export function canBeHit(u: Unit): boolean {
  return u.alive && (u.kind !== 'champion' || (u.stasisTicks <= 0 && u.untargetableTicks <= 0));
}

export function blocksMovement(u: Body): boolean {
  return canBeHit(u) && (u.kind !== 'champion' || (!u.activeDash && !isGhosted(u)));
}

const turns = [Math.PI / 6, Math.PI / 3, Math.PI / 2].map(a => [Math.cos(a), Math.sin(a)] as const);

// Try the intended step, then progressively wider turns around nearby bodies.
// A unit already overlapping another (spawn, landing, Ghost ending) may walk out.
export function walkStep(unit: Body, dx: number, dy: number, bodies: Body[]) {
  const { x, y, radius } = unit;
  const direct = unit.kind === 'champion'
    ? resolveTerrainWallSlide(x + dx, y + dy, radius)
    : { x: x + dx, y: y + dy };
  if (!blocksMovement(unit)) return direct;
  const step = Math.hypot(dx, dy);
  const nearby: Body[] = [];
  for (const other of bodies) {
    if (unit === other) continue;
    const reach = radius + other.radius + step;
    if (Math.abs(x - other.x) > reach || Math.abs(y - other.y) > reach || !blocksMovement(other)) continue;
    nearby.push(other);
  }
  if (!nearby.length) return direct;

  const obstruction = (tx: number, ty: number) => {
    let first = 1;
    for (const other of nearby) {
      if ((other.x - x) * (tx - x) + (other.y - y) * (ty - y) <= 0) continue;
      const t = segmentVsCircle(x, y, tx, ty, other.x, other.y, radius + other.radius - 6);
      if (t !== null) first = Math.min(first, t);
    }
    return first;
  };
  const fraction = obstruction(direct.x, direct.y);
  if (fraction === 1) return direct;
  for (const [cos, sin] of turns) {
    for (const side of [1, -1]) {
      const tx = x + dx * cos - dy * sin * side;
      const ty = y + dy * cos + dx * sin * side;
      if (obstruction(tx, ty) === 1 && hasBodyClearance(tx, ty, radius)) return { x: tx, y: ty };
    }
  }
  return { x: x + (direct.x - x) * fraction, y: y + (direct.y - y) * fraction };
}

export function projectileImpacts(
  p: ProjectileEntity, x: number, y: number,
  champions: ChampionEntity[], minions: MinionEntity[], monsters: JungleMonsterEntity[], structures: StructureEntity[]
): Impact[] {
  const hits: Impact[] = [];
  const consider = (u: Unit) => {
    if (!canBeHit(u) || (u.kind !== 'monster' && u.team === p.team) || p.hitIds.includes(u.id)) return;
    const time = segmentVsCircle(p.x, p.y, x, y, u.x, u.y, u.radius + p.radius);
    if (time !== null) hits.push({ unit: u, time });
  };
  for (const c of champions) consider(c);
  if (p.kind === 'ezreal_w') {
    for (const m of monsters) {
      if (m.campKind === 'dragon' || m.campKind === 'baron' || m.campKind === 'herald') consider(m);
    }
    for (const s of structures) if (!s.invulnerable) consider(s);
  } else if (p.kind !== 'jinx_r') {
    for (const m of minions) consider(m);
    for (const m of monsters) consider(m);
  }
  // Compare first contact with each hitbox, not distance to the center.
  return hits.sort((a, b) => a.time - b.time || a.unit.id - b.unit.id);
}

// Sweep the projectile's radius against the barrier segment and both end caps.
export function windWallContact(p: ProjectileEntity, x: number, y: number, zones: ZoneEntity[]): number | null {
  if (p.kind === 'turret_bolt') return null;
  let first = Infinity;
  for (const wall of zones) {
    if (wall.kind !== 'yasuo_windwall' || wall.team === p.team) continue;
    const tx = wall.dirX ?? 1;
    const ty = wall.dirY ?? 0;
    const half = wall.halfWidth ?? 165;
    const sx = p.x - wall.x;
    const sy = p.y - wall.y;
    const normal = sy * tx - sx * ty;
    const delta = (y - p.y) * tx - (x - p.x) * ty;
    const t = Math.abs(normal) <= p.radius ? 0 : (Math.sign(normal) * p.radius - normal) / delta;
    if (t >= 0 && t <= 1) {
      const along = (sx + (x - p.x) * t) * tx + (sy + (y - p.y) * t) * ty;
      if (Math.abs(along) <= half) first = Math.min(first, t);
    }
    for (const end of [-half, half]) {
      const contact = segmentVsCircle(p.x, p.y, x, y, wall.x + tx * end, wall.y + ty * end, p.radius);
      if (contact !== null) first = Math.min(first, contact);
    }
  }
  return first === Infinity ? null : first;
}

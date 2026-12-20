import {
  BARON_PIT,
  BLUE_FOUNTAIN,
  DRAGON_PIT,
  GRID_CELL,
  GRID_DIM,
  JUNGLE_CAMPS,
  LANE_WAYPOINTS,
  RED_FOUNTAIN,
  TERRAIN_BLUE_BASE,
  TERRAIN_BLUE_FOUNTAIN,
  TERRAIN_GRID,
  TERRAIN_RED_BASE,
  TERRAIN_RED_FOUNTAIN,
  TERRAIN_RIVER,
  TERRAIN_WALL,
  WORLD_SIZE,
  type Vec2
} from '@glasswake/shared';

interface CachedTile {
  key: string;
  canvas: HTMLCanvasElement;
  lastUsed: number;
  bytes: number;
}

const TILE_SIZE = 512;
const RASTER_RES = 256; // Per-pixel SDF shader resolution (upscaled cleanly to 512x512)
const MAX_TILES = 32;
const MAX_BYTES = 32 * 1024 * 1024;

function hash2(x: number, y: number): number {
  let n = Math.imul(Math.floor(x), 374761393) + Math.imul(Math.floor(y), 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Fast 2-pass Chamfer 3-4 distance transform on 200x200 boolean mask (in cell units). */
function computeDistanceField(mask: Uint8Array): Float32Array {
  const n = GRID_DIM;
  const dist = new Float32Array(n * n);
  const INF = 9999;
  for (let i = 0; i < n * n; i++) dist[i] = mask[i] ? 0 : INF;

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const idx = y * n + x;
      let d = dist[idx]!;
      if (x > 0) d = Math.min(d, dist[idx - 1]! + 1);
      if (y > 0) d = Math.min(d, dist[idx - n]! + 1);
      if (x > 0 && y > 0) d = Math.min(d, dist[idx - n - 1]! + 1.4142);
      if (x < n - 1 && y > 0) d = Math.min(d, dist[idx - n + 1]! + 1.4142);
      dist[idx] = d;
    }
  }
  for (let y = n - 1; y >= 0; y--) {
    for (let x = n - 1; x >= 0; x--) {
      const idx = y * n + x;
      let d = dist[idx]!;
      if (x < n - 1) d = Math.min(d, dist[idx + 1]! + 1);
      if (y < n - 1) d = Math.min(d, dist[idx + n]! + 1);
      if (x < n - 1 && y < n - 1) d = Math.min(d, dist[idx + n + 1]! + 1.4142);
      if (x > 0 && y < n - 1) d = Math.min(d, dist[idx + n - 1]! + 1.4142);
      dist[idx] = d;
    }
  }
  return dist;
}

/** Build exact Signed Distance Field: negative inside feature, positive outside. */
function buildSDF(predicate: (code: number) => boolean): Float32Array {
  const n = GRID_DIM;
  const inside = new Uint8Array(n * n);
  const outside = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const hit = predicate(TERRAIN_GRID[i]!);
    inside[i] = hit ? 1 : 0;
    outside[i] = hit ? 0 : 1;
  }
  const dOut = computeDistanceField(inside);
  const dIn = computeDistanceField(outside);
  const sdf = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    sdf[i] = inside[i] ? -dIn[i]! + 0.5 : dOut[i]! - 0.5;
  }
  return sdf;
}

function sampleSDF(sdf: Float32Array, wx: number, wy: number): number {
  const fx = clamp(wx / GRID_CELL - 0.5, 0, GRID_DIM - 1.001);
  const fy = clamp(wy / GRID_CELL - 0.5, 0, GRID_DIM - 1.001);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const row0 = y0 * GRID_DIM;
  const row1 = row0 + GRID_DIM;
  const a = sdf[row0 + x0]!;
  const b = sdf[row0 + x0 + 1]!;
  const c = sdf[row1 + x0]!;
  const d = sdf[row1 + x0 + 1]!;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function isNearAnyLane(wx: number, wy: number): number {
  let minD = 99999;
  for (const wps of [LANE_WAYPOINTS.top, LANE_WAYPOINTS.mid, LANE_WAYPOINTS.bot]) {
    for (let i = 0; i < wps.length - 1; i++) {
      const a = wps[i]!;
      const b = wps[i + 1]!;
      const d = distToSegment(wx, wy, a.x, a.y, b.x, b.y);
      if (d < minD) minD = d;
    }
  }
  return minD;
}

function getTreePalette(wx: number, wy: number): [string, string, string] {
  if (Math.hypot(wx - BARON_PIT.x, wy - BARON_PIT.y) < 1200) {
    return ['#241930', '#3d284f', '#5d3b75']; // Void-touched dark plum canopy
  }
  if (wy < 4000 && wx < 4000) return ['#173638', '#225454', '#387d76']; // West mystical cyan-emerald
  if (wy < 4000 && wx >= 4000) return ['#3d2519', '#6b3b24', '#9a5432']; // North autumn clay & copper
  if (wy >= 4000 && wx < 4000) return ['#243a1f', '#3d632c', '#64923e']; // South sunlit olive-emerald
  return ['#183823', '#275c36', '#42874d']; // East fairytale lush emerald
}

/**
 * Exact Summoner's Rift SDF-shaded hand-painted LRU tile cache
 * driven by the 200x200 terrain grid extracted from Summoner's_Rift_Minimap.webp.
 */
export class RiftTileCache {
  private tiles = new Map<string, CachedTile>();
  private useCounter = 0;
  private bytes = 0;
  private wallSDF: Float32Array;
  private waterSDF: Float32Array;
  private scratchCanvas: HTMLCanvasElement;
  private scratchCtx: CanvasRenderingContext2D;

  constructor() {
    this.wallSDF = buildSDF((code) => code === TERRAIN_WALL);
    this.waterSDF = buildSDF((code) => code === TERRAIN_RIVER);
    this.scratchCanvas = document.createElement('canvas');
    this.scratchCanvas.width = RASTER_RES;
    this.scratchCanvas.height = RASTER_RES;
    this.scratchCtx = this.scratchCanvas.getContext('2d')!;
  }

  public get tileWorldSize(): number {
    return TILE_SIZE;
  }

  public get approxBytes(): number {
    return this.bytes;
  }

  public getTile(tx: number, ty: number): HTMLCanvasElement {
    const key = `${tx},${ty}`;
    const hit = this.tiles.get(key);
    if (hit) {
      hit.lastUsed = ++this.useCounter;
      return hit.canvas;
    }

    const canvas = this.paintTile(tx, ty);
    const tileBytes = canvas.width * canvas.height * 4;
    while (this.tiles.size >= MAX_TILES || this.bytes + tileBytes > MAX_BYTES) {
      let oldKey: string | null = null;
      let oldUse = Infinity;
      for (const [k, v] of this.tiles) {
        if (v.lastUsed < oldUse) {
          oldUse = v.lastUsed;
          oldKey = k;
        }
      }
      if (!oldKey) break;
      const ev = this.tiles.get(oldKey)!;
      this.bytes -= ev.bytes;
      this.tiles.delete(oldKey);
    }

    this.tiles.set(key, { key, canvas, lastUsed: ++this.useCounter, bytes: tileBytes });
    this.bytes += tileBytes;
    return canvas;
  }

  private paintTile(tx: number, ty: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = TILE_SIZE;
    c.height = TILE_SIZE;
    const ctx = c.getContext('2d')!;
    const ox = tx * TILE_SIZE;
    const oy = ty * TILE_SIZE;

    // -------------------------------------------------------------------------
    // Pass 1: Smooth 256x256 SDF heightmap & biome shading (upscaled to 512x512)
    // -------------------------------------------------------------------------
    const img = this.scratchCtx.createImageData(RASTER_RES, RASTER_RES);
    const px = img.data;
    const step = TILE_SIZE / RASTER_RES;

    for (let j = 0; j < RASTER_RES; j++) {
      const wy = oy + (j + 0.5) * step;
      const cy = clamp(Math.floor(wy / GRID_CELL), 0, GRID_DIM - 1);
      for (let i = 0; i < RASTER_RES; i++) {
        const wx = ox + (i + 0.5) * step;
        const cx = clamp(Math.floor(wx / GRID_CELL), 0, GRID_DIM - 1);
        const code = TERRAIN_GRID[cy * GRID_DIM + cx]!;
        const wD = sampleSDF(this.wallSDF, wx, wy);
        const rD = sampleSDF(this.waterSDF, wx, wy);

        // Low-frequency organic painterly texture noise
        const n1 = Math.sin(wx * 0.017) * Math.cos(wy * 0.019) * 0.5 + 0.5;
        const n2 = Math.sin(wx * 0.048 + wy * 0.031) * 0.5 + 0.5;
        const grain = (n1 * 0.6 + n2 * 0.4 - 0.5) * 20;

        let r = 38;
        let g = 58;
        let b = 42;

        if (wD < 0) {
          // Inside cliff wall / jungle plateau
          if (wD > -1.45) {
            // 2.5D normal-lit chiseled rock cliff face!
            const gx = sampleSDF(this.wallSDF, wx + 20, wy) - sampleSDF(this.wallSDF, wx - 20, wy);
            const gy = sampleSDF(this.wallSDF, wx, wy + 20) - sampleSDF(this.wallSDF, wx, wy - 20);
            const gl = Math.hypot(gx, gy) || 1;
            // Light from NW (-0.7, -0.7)
            const ndotl = clamp((gx * 0.707 + gy * 0.707) / gl, -1, 1);
            const shade = ndotl * 0.5 + 0.5;
            const rim = clamp((wD + 1.45) / 1.45, 0, 1);
            const strata = Math.sin(wD * 10 + n1 * 4) * 6;
            r = 34 + shade * 68 * (0.55 + rim * 0.45) + strata + grain * 0.5;
            g = 42 + shade * 70 * (0.55 + rim * 0.45) + strata + grain * 0.5;
            b = 38 + shade * 58 * (0.55 + rim * 0.45) + strata + grain * 0.4;
          } else {
            // Deep cliff plateau forest floor (tinted per quadrant for tree canopy beds)
            if (Math.hypot(wx - BARON_PIT.x, wy - BARON_PIT.y) < 1200) {
              r = 34 + grain * 0.4; g = 24 + grain * 0.3; b = 44 + grain * 0.5;
            } else if (wy < 4000 && wx < 4000) {
              r = 22 + grain * 0.3; g = 46 + grain * 0.4; b = 46 + grain * 0.4;
            } else if (wy < 4000) {
              r = 44 + grain * 0.4; g = 34 + grain * 0.3; b = 26 + grain * 0.3;
            } else {
              r = 24 + grain * 0.3; g = 48 + grain * 0.4; b = 30 + grain * 0.3;
            }
          }
        } else {
          // Walkable ground: River, Base, Lanes, or Jungle corridors
          if (code === TERRAIN_BLUE_FOUNTAIN) {
            const fd = Math.hypot(wx - BLUE_FOUNTAIN.x, wy - BLUE_FOUNTAIN.y);
            const pulse = clamp(1 - fd / 420, 0, 1);
            r = 68 + pulse * 60;
            g = 128 + pulse * 86;
            b = 178 + pulse * 68;
          } else if (code === TERRAIN_RED_FOUNTAIN) {
            const fd = Math.hypot(wx - RED_FOUNTAIN.x, wy - RED_FOUNTAIN.y);
            const pulse = clamp(1 - fd / 420, 0, 1);
            r = 148 + pulse * 92;
            g = 62 + pulse * 46;
            b = 62 + pulse * 30;
          } else if (code === TERRAIN_BLUE_BASE || (wx < 2900 && wy > 5100 && rD > 1.2 && wD >= 0 && Math.hypot(wx - 900, wy - 7100) < 2050)) {
            // Sunlit Order pale marble-slate plaza with subtle masonry grid
            const tile = ((Math.floor(wx / 90) + Math.floor(wy / 90)) % 2 === 0) ? 7 : -5;
            const seam = (Math.abs((wx % 90) - 45) > 42 || Math.abs((wy % 90) - 45) > 42) ? -14 : 0;
            r = 86 + tile + seam + grain * 0.35;
            g = 104 + tile + seam + grain * 0.35;
            b = 118 + tile + seam + grain * 0.4;
          } else if (code === TERRAIN_RED_BASE || (wx > 5100 && wy < 2900 && rD > 1.2 && wD >= 0 && Math.hypot(wx - 7100, wy - 900) < 2050)) {
            // Dark Chaos volcanic basalt plaza
            const tile = ((Math.floor(wx / 90) + Math.floor(wy / 90)) % 2 === 0) ? 6 : -6;
            const seam = (Math.abs((wx % 90) - 45) > 42 || Math.abs((wy % 90) - 45) > 42) ? -12 : 0;
            r = 68 + tile + seam + grain * 0.35;
            g = 52 + tile + seam + grain * 0.3;
            b = 58 + tile + seam + grain * 0.3;
          } else if (rD < 0.6) {
            // Winding living River & Dragon/Baron Pits
            if (rD >= 0) {
              // Sandy wet pebble shoreline
              r = 108 + grain * 0.6;
              g = 110 + grain * 0.6;
              b = 84 + grain * 0.45;
            } else if (rD > -0.9) {
              // Shallow turquoise edge
              const t = clamp(-rD / 0.9, 0, 1);
              r = 52 * (1 - t) + 28 * t + grain * 0.3;
              g = 126 * (1 - t) + 96 * t + grain * 0.3;
              b = 142 * (1 - t) + 132 * t + grain * 0.35;
            } else {
              // Deep cerulean river channel
              r = 21 + grain * 0.3;
              g = 76 + grain * 0.4;
              b = 108 + grain * 0.5;
            }
          } else {
            // Walkable Lanes (warm mossy flagstones) vs Jungle Corridors (4 quadrant biomes)
            const laneD = isNearAnyLane(wx, wy);
            const laneBlend = clamp(1 - (laneD - 165) / 140, 0, 1);

            // Base jungle floor biome tint
            let jr = 56, jg = 76, jb = 48;
            if (wy < 4000 && wx < 4000) { jr = 46; jg = 76; jb = 68; }      // West twilight cyan
            else if (wy < 4000) { jr = 84; jg = 68; jb = 48; }              // North warm clay
            else if (wx < 4000) { jr = 68; jg = 86; jb = 48; }              // South sunlit olive
            else { jr = 46; jg = 80; jb = 50; }                             // East lush emerald

            // Warm sandstone lane surface with subtle paving block modulation
            const stone = (Math.sin(wx * 0.045) * Math.sin(wy * 0.045)) * 7;
            const lr = 132 + stone + grain * 0.55;
            const lg = 122 + stone + grain * 0.5;
            const lb = 94 + stone + grain * 0.4;

            r = jr * (1 - laneBlend) + lr * laneBlend + grain * 0.45;
            g = jg * (1 - laneBlend) + lg * laneBlend + grain * 0.45;
            b = jb * (1 - laneBlend) + lb * laneBlend + grain * 0.35;
          }

          // Soft ambient-occlusion shadow cast onto ground adjacent to cliff walls
          if (wD < 1.25) {
            const ao = 0.62 + 0.38 * clamp(wD / 1.25, 0, 1);
            r *= ao;
            g *= ao;
            b *= ao;
          }
        }

        const idx = (j * RASTER_RES + i) * 4;
        px[idx] = clamp(Math.round(r), 0, 255);
        px[idx + 1] = clamp(Math.round(g), 0, 255);
        px[idx + 2] = clamp(Math.round(b), 0, 255);
        px[idx + 3] = 255;
      }
    }

    this.scratchCtx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.scratchCanvas, 0, 0, TILE_SIZE, TILE_SIZE);

    // -------------------------------------------------------------------------
    // Pass 2: Hand-painted vector landmarks & whimsical tree canopies
    // -------------------------------------------------------------------------
    ctx.save();
    ctx.translate(-ox, -oy);

    this.drawLandmarks(ctx, ox, oy);
    this.drawForestCanopies(ctx, ox, oy);

    ctx.restore();
    return c;
  }

  private drawLandmarks(ctx: CanvasRenderingContext2D, ox: number, oy: number): void {
    // Mid-lane weathered stone compass medallion at (4000, 4000)
    if (Math.hypot(ox + 256 - 4000, oy + 256 - 4000) < 620) {
      ctx.save();
      ctx.translate(4000, 4000);
      ctx.strokeStyle = 'rgba(220, 198, 138, 0.38)';
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(0, 0, 175, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 118, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 118, Math.sin(a) * 118);
        ctx.lineTo(Math.cos(a) * 175, Math.sin(a) * 175);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Baron Pit glowing purple Void sigil & crystals
    if (Math.hypot(ox + 256 - BARON_PIT.x, oy + 256 - BARON_PIT.y) < 720) {
      ctx.save();
      const { x, y } = BARON_PIT;
      const g = ctx.createRadialGradient(x, y, 25, x, y, 270);
      g.addColorStop(0, 'rgba(32, 12, 52, 0.58)');
      g.addColorStop(0.65, 'rgba(72, 34, 110, 0.25)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, 270, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(186, 110, 255, 0.72)';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(x, y, 185, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 5; i++) {
        const a = Math.PI * 0.9 + i * 0.38;
        ctx.fillStyle = '#9c52ff';
        ctx.strokeStyle = '#e6caff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * 215, y + Math.sin(a) * 215, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Dragon Pit sunlit elemental rune amphitheater
    if (Math.hypot(ox + 256 - DRAGON_PIT.x, oy + 256 - DRAGON_PIT.y) < 720) {
      ctx.save();
      const { x, y } = DRAGON_PIT;
      ctx.strokeStyle = 'rgba(240, 182, 86, 0.75)';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(x, y, 180, 0, Math.PI * 2); ctx.stroke();
      const elems = ['#ff7043', '#4fc3f7', '#66bb6a', '#bcaaa4'];
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        ctx.fillStyle = elems[i]!;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * 180, y + Math.sin(a) * 180, 11, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Blue & Red Fountain concentric rune rings
    const drawFountainRing = (p: Vec2, rim: string, inner: string) => {
      if (Math.hypot(ox + 256 - p.x, oy + 256 - p.y) > 760) return;
      ctx.save();
      ctx.strokeStyle = rim;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(p.x, p.y, 310, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = inner;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, 200, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    };
    drawFountainRing(BLUE_FOUNTAIN, 'rgba(232, 200, 122, 0.78)', 'rgba(130, 225, 255, 0.72)');
    drawFountainRing(RED_FOUNTAIN, 'rgba(255, 118, 96, 0.78)', 'rgba(255, 196, 130, 0.62)');

    // Camp clearing runes
    for (const c of JUNGLE_CAMPS) {
      if (c.campKind === 'dragon' || c.campKind === 'baron') continue;
      if (c.x + 150 < ox || c.x - 150 > ox + TILE_SIZE || c.y + 150 < oy || c.y - 150 > oy + TILE_SIZE) continue;
      ctx.save();
      ctx.strokeStyle =
        c.campKind === 'blue_buff' ? 'rgba(80, 192, 255, 0.45)' :
        c.campKind === 'red_buff' ? 'rgba(255, 112, 68, 0.45)' :
        'rgba(155, 170, 128, 0.30)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(c.x, c.y, 92, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  private drawForestCanopies(ctx: CanvasRenderingContext2D, ox: number, oy: number): void {
    const step = 98;
    const x0 = Math.floor((ox - 90) / step) * step;
    const y0 = Math.floor((oy - 90) / step) * step;

    for (let y = y0; y <= oy + TILE_SIZE + 90; y += step) {
      for (let x = x0; x <= ox + TILE_SIZE + 90; x += step) {
        const h1 = hash2(x, y);
        const h2 = hash2(x + 17, y + 43);
        const wx = x + (h1 - 0.5) * 46;
        const wy = y + (h2 - 0.5) * 46;
        if (wx < 0 || wy < 0 || wx > WORLD_SIZE || wy > WORLD_SIZE) continue;

        const wD = sampleSDF(this.wallSDF, wx, wy);
        if (wD > -1.35) continue; // Only place forest trees cleanly inside rock cliff plateaus!

        const rad = 36 + h1 * 24;
        const [dark, mid, top] = getTreePalette(wx, wy);

        ctx.fillStyle = 'rgba(6, 10, 8, 0.36)';
        ctx.beginPath(); ctx.arc(wx + 7, wy + 9, rad, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = dark;
        ctx.beginPath(); ctx.arc(wx, wy, rad, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = mid;
        ctx.beginPath(); ctx.arc(wx - rad * 0.14, wy - rad * 0.14, rad * 0.8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = top;
        ctx.beginPath(); ctx.arc(wx - rad * 0.28, wy - rad * 0.28, rad * 0.45, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}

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
  TERRAIN_GRID,
  TERRAIN_RIVER,
  TERRAIN_WALL,
  WORLD_SIZE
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

// The supplied overview is in perspective. Row anchors map world Y to
// image Y and the width of the playable field at that depth (1280 × 851).
const ROWS = [
  [0, 66, 722], [900, 128, 738], [2400, 232, 795],
  [4000, 355, 853], [5600, 498, 915], [7150, 660, 978], [8000, 758, 1010]
] as const;

function projectOverview(image: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  // Low frequency color only. Structures, obstacles and traversable space
  // come from the simulation, never from the perspective rendering.
  canvas.width = canvas.height = GRID_DIM;
  const ctx = canvas.getContext('2d')!;
  for (let row = 0; row < GRID_DIM; row++) {
    const y = (row + 0.5) * GRID_CELL;
    const index = ROWS.findIndex(([wy]) => wy > y);
    const [ya, a, wa] = ROWS[index - 1]!;
    const [yb, b, wb] = ROWS[index]!;
    const t = (y - ya) / (yb - ya);
    const width = wa + t * (wb - wa);
    ctx.drawImage(image, 620 - width/2, a + t * (b - a) - 3, width, 6, 0, row, GRID_DIM, 1);
  }
  return canvas;
}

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

// Sample all textures in world space so adjacent tiles share the same grain.
function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  const u = x - i, v = y - j;
  return (hash2(i, j) * (1 - u) + hash2(i + 1, j) * u) * (1 - v)
    + (hash2(i, j + 1) * (1 - u) + hash2(i + 1, j + 1) * u) * v - 0.5;
}

type Brush = CanvasRenderingContext2D;

function polygon(ctx: Brush, color: string, ...points: number[]): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
  ctx.closePath();
  ctx.fill();
}

function ring(ctx: Brush, x: number, y: number, r: number, color: string, width: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
}

// Rotated stone courses with staggered joints, chipped edges and a sunlit bevel.
function masonry(x: number, y: number, size: number): number {
  const v = (x + y) * 0.707 / size;
  const row = Math.floor(v);
  const u = (x - y) * 0.707 / (size * 1.55) + hash2(row, 33);
  const col = Math.floor(u);
  const dx = (u - col) * size * 1.55, dy = (v - row) * size;
  const edge = Math.min(dx, size * 1.55 - dx, dy, size - dy);
  const corner = Math.min(dx, size * 1.55 - dx) + Math.min(dy, size - dy);
  const shade = (hash2(row, col) - 0.5) * 24;
  if (edge < 1.6 || corner < 6) return -32;
  return shade + (dy < 5 || dx < 3 ? 23 : dy > size - 5 ? -15 : 0);
}

export class RiftTileCache {
  private tiles = new Map<string, CachedTile>();
  private useCounter = 0;
  private bytes = 0;
  private wallSDF: Float32Array;
  private baseSDF: Float32Array;
  private laneDistances: Float32Array;
  private waterSDF: Float32Array;
  private scratchCanvas: HTMLCanvasElement;
  private scratchCtx: CanvasRenderingContext2D;
  private overview?: HTMLCanvasElement;

  constructor() {
    this.wallSDF = buildSDF((code) => code === TERRAIN_WALL);
    this.waterSDF = buildSDF((code) => code === TERRAIN_RIVER);
    this.baseSDF = buildSDF((code) => code >= TERRAIN_BLUE_BASE);
    // Interpolate once per cell instead of measuring every pixel against every lane.
    this.laneDistances = Float32Array.from(TERRAIN_GRID, (_, i) =>
      isNearAnyLane((i % GRID_DIM + 0.5) * GRID_CELL, (Math.floor(i / GRID_DIM) + 0.5) * GRID_CELL));
    this.scratchCanvas = document.createElement('canvas');
    this.scratchCanvas.width = RASTER_RES;
    this.scratchCanvas.height = RASTER_RES;
    this.scratchCtx = this.scratchCanvas.getContext('2d')!;
    const image = new Image();
    image.onload = () => {
      this.overview = projectOverview(image);
      this.tiles.clear();
      this.bytes = 0;
    };
    image.src = new URL("../../../1280px-Summoner's_Rift_map_s14.webp", import.meta.url).href;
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

      for (let i = 0; i < RASTER_RES; i++) {
        const wx = ox + (i + 0.5) * step;
        const wD = sampleSDF(this.wallSDF, wx, wy);
        const rD = sampleSDF(this.waterSDF, wx, wy);

        const patch = noise(wx / 120, wy / 120);
        const fleck = noise((wx + wy * 0.45) / 17, wy / 9);
        const grain = 38 * patch + 21 * fleck + 9 * (hash2(wx, wy) - 0.5);
        const lip = wD + fleck * 0.25;
        const bank = rD + patch * 0.52 + fleck * 0.21;
        const base = sampleSDF(this.baseSDF, wx, wy);
        let r: number, g: number, b: number;
        if (lip < 0) {
          // Tilt the rock face towards the light and keep the tree line dark.
          const nx = sampleSDF(this.wallSDF, wx - 20, wy) - sampleSDF(this.wallSDF, wx + 20, wy);
          const ny = sampleSDF(this.wallSDF, wx, wy - 20) - sampleSDF(this.wallSDF, wx, wy + 20);
          const bevel = lip > -0.16 ? 27 : lip > -0.8 ? 6 : -8;
          const face = (54 + bevel + 22 * (nx + ny) + grain) * clamp(1.85 + lip, 0, 1);
          r = 16 + face * 0.9; g = 38 + face; b = 42 + face * 0.87;
        } else if (base < 0) {
          const blue = wx < WORLD_SIZE / 2;
          const v = masonry(wx + fleck * 3, wy + fleck * 2, 66);
          const weather = grain * 0.85 + v + (base > -0.9 ? -18 : 0);
          r = (blue ? 100 : 113) + weather;
          g = (blue ? 123 : 101) + weather;
          b = (blue ? 124 : 100) + weather;
        } else if (bank < 0.42) {
          // Shallow jade water over a gravel shelf, deepening to petrol blue.
          const shore = clamp((bank + 0.22) * 2.1, 0, 1);
          const shallow = clamp(1 + bank / 2.7, 0, 1);
          const crest = bank > -0.13 && bank < 0 ? 24 : 0;
          const ripple = noise((wx - wy) / 42, (wx + wy) / 7) * 21 + grain * 0.52;
          r = 17 + shallow * 30 + shore * 67 + crest + ripple;
          g = 77 + shallow * 65 - shore * 14 + crest + ripple;
          b = 96 + shallow * 47 - shore * 57 + crest + ripple;
        } else {
          const lane = sampleSDF(this.laneDistances, wx, wy) + patch * 75 + fleck * 29;
          const path = clamp((248 - lane) / 115, 0, 1);
          const paving = clamp((147 - lane) / 62 + patch * 1.5, 0, 1);
          const shade = clamp((4000 - wx) / 800, -1, 1) * clamp((4000 - wy) / 800, -1, 1);
          const v = grain + paving * masonry(wx + fleck * 8, wy + patch * 16 + fleck * 6, 53);
          r = 61 - shade * 10 + path * 87 + v;
          g = 104 - shade * 6 + path * 36 + v;
          b = 63 + shade * 13 + path * 42 + v * 0.78;
        }
        if (lip >= 0) {
          const ao = 0.48 + 0.52 * clamp(lip / 1.65, 0, 1);
          r *= ao; g *= ao; b *= ao;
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

    if (this.overview) {
      ctx.globalAlpha = 0.32;
      ctx.drawImage(this.overview, 0, 0, WORLD_SIZE, WORLD_SIZE);
      ctx.globalAlpha = 1;
    }
    this.drawGroundDetail(ctx, ox, oy);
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

    for (const p of [BARON_PIT, DRAGON_PIT]) {
      if (Math.hypot(ox+256-p.x, oy+256-p.y) > 750) continue;
      const north = p === BARON_PIT;
      const glow = north ? '#bd86ff' : '#ffbd62';
      ctx.save();
      ctx.translate(p.x, p.y);
      const g = ctx.createRadialGradient(0,0,10,0,0,285);
      g.addColorStop(0, north ? '#783ec3a8' : '#0b625d99');
      g.addColorStop(0.5, north ? '#190e39b5' : '#09292db0');
      g.addColorStop(1, '#05132300');
      ctx.fillStyle = g;
      ctx.fillRect(-285,-285,570,570);
      ctx.rotate(north ? Math.PI/4 : -Math.PI*0.75);
      for (let i = 0; i < 12; i++) {
        ctx.rotate(Math.PI/6);
        const length = i%3 === 0 ? 125 : 76;
        polygon(ctx, glow+'57', 23,0,65,-13,length,0,65,13);
        polygon(ctx, '#0a293e70', 38,0,65,-8,length-12,0,65,8);
        if (i >= 4 && i <= 7) continue; // leave the river entrance clear
        const y = -228 + 13*Math.cos(i*2);
        polygon(ctx, '#152632', -29,y, -14,y-30, 12,y-27, 27,y, 15,y+24, -9,y+18);
        polygon(ctx, north ? '#664896' : '#aa623a', -12,y-12, 0,y-30, 12,y-6, 0,y+20);
        polygon(ctx, glow, 0,y-29, 12,y-6, 0,y+20);
        polygon(ctx, '#fff6d9', -7,y-8, 0,y-29, 0,y);
      }
      ctx.restore();
    }

    // The plaza and fountain use the same local frame on both teams.
    for (const f of [BLUE_FOUNTAIN, RED_FOUNTAIN]) {
      const blue = f === BLUE_FOUNTAIN;
      const sign = blue ? 1 : -1;
      const brass = blue ? '#c5ae78' : '#c48062';
      const light = blue ? '#8ceaff' : '#ffab89';
      const dark = blue ? '#294558' : '#582f3a';
      const slate = blue ? '#728d90' : '#88716b';
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.scale(sign, sign);
      if (Math.hypot(ox + 256 - f.x, oy + 256 - f.y) < 2380) {
        ctx.save();
        ctx.rotate(-Math.PI / 4);
        // Carved paths radiate away from the core.
        for (const a of [-Math.PI/3, 0, Math.PI/3]) {
          ctx.save();
          ctx.translate(720, 0);
          ctx.rotate(a);
          for (const side of [-1, 1]) {
            ctx.fillStyle = dark;
            ctx.fillRect(180, side*123 - 8, 946, 16);
            ctx.fillStyle = brass;
            ctx.fillRect(180, side*123 - 3, 946, 5);
            for (let x = 300; x < 1120; x += 160) {
              const y = side*123;
              polygon(ctx, brass, x-24,y,x,y-12,x+24,y,x,y+12);
              polygon(ctx, dark, x-14,y,x,y-7,x+14,y,x,y+7);
            }
          }
          ctx.restore();
        }
        for (const d of [225,185,156]) {
          ring(ctx,720,0,d,dark,14);
          ring(ctx,720,0,d,brass,4);
        }
        ctx.translate(720, 0);
        for (let i = 0; i < 16; i++) {
          ctx.rotate(Math.PI/8);
          polygon(ctx, dark, 146,0,204,-14,235,0,204,14);
          polygon(ctx, brass, 162,0,204,-8,225,0,204,8);
        }
        ctx.restore();
      }
      if (Math.hypot(ox + 256 - f.x, oy + 256 - f.y) < 880) {
        const glow = ctx.createRadialGradient(0,0,0,0,0,352);
        glow.addColorStop(0, blue ? '#4ebadd' : '#d36955');
        glow.addColorStop(0.74, blue ? '#387895' : '#9e534a');
        glow.addColorStop(1, dark);
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(0,0,352,0,2*Math.PI); ctx.fill();
        for (const radius of [403,365,320]) {
          ring(ctx,0,0,radius,dark,47);
          ring(ctx,0,0,radius,slate,35);
          ring(ctx,0,0,radius+14,brass,3);
        }
        ring(ctx,0,0,286,light,4);
        ring(ctx,0,0,212,light,2);
        for (let i=0;i<32;i++) {
          ctx.rotate(Math.PI/16);
          polygon(ctx, dark, 294,0,430,-3,430,3);
          if (i%4 === 0) {
            polygon(ctx, brass, 235,0,345,-33,407,0,345,33);
            polygon(ctx, dark, 250,0,345,-27,396,0,345,27);
            polygon(ctx, light, 295,0,345,-14,377,0,345,14);
          }
        }
      }
      ctx.restore();
    }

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

  private drawGroundDetail(ctx: Brush, ox: number, oy: number): void {
    // Traverse a padded, world-aligned lattice in the same order for every tile.
    for (let j = Math.floor((oy - 36) / 18); j * 18 < oy + TILE_SIZE + 36; j++) {
      for (let i = Math.floor((ox - 36) / 18); i * 18 < ox + TILE_SIZE + 36; i++) {
        const h = hash2(i, j), k = hash2(i + 91, j);
        const x = (i + h) * 18, y = (j + k) * 18;
        const wall = sampleSDF(this.wallSDF, x, y);
        if (wall < 0 || sampleSDF(this.baseSDF, x, y) < 0) continue;
        const water = sampleSDF(this.waterSDF, x, y);
        const lane = sampleSDF(this.laneDistances, x, y);
        if (water < -0.5) {
          if (k < 0.84) continue;
          const w = 5 + 13 * h;
          polygon(ctx, 'rgba(144,230,226,0.19)', x-w,y-1,x+2,y-2,x+w,y+1,x,y+1);
        } else if (water < 0.58 || wall < 0.47 || lane < 155) {
          if (h < 0.45 || (lane < 155 && k < 0.83)) continue;
          const w = 2 + k * 7;
          polygon(ctx, '#20332d66', x-w,y+1,x,y-w*0.5,x+w,y,x+w*0.6,y+4,x-w*0.7,y+4);
          polygon(ctx, '#c0be9777', x-w,y,x,y-w*0.65,x+w,y-1,x,y+1);
        } else if (noise(x / 71, y / 65) > 0.06 && h > 0.29) {
          const size = 3 + k * 10;
          polygon(ctx, '#173f3694', x-7,y-size,x,y-4,x+4,y-size*1.3,x+3,y-5,x+10,y-9,x+2,y+3,x-2,y+2);
          polygon(ctx, '#b5d35b69', x-3,y,x-8,y-size,x-2,y-5,x+4,y-size-2,x,y);
          if (h > 0.88) {
            ctx.fillStyle = k < 0.5 ? '#e8c368' : '#98cbed';
            ctx.fillRect(x-3, y-10, 4, 3); ctx.fillRect(x+4, y-6, 3, 3);
          }
        }
      }
    }
  }

  private drawForestCanopies(ctx: Brush, ox: number, oy: number): void {
    // Stone outcrops define the collision boundary even on thin walls.
    for (let j = Math.floor((oy - 70) / 39); j * 39 < oy + TILE_SIZE + 70; j++) {
      for (let i = Math.floor((ox - 70) / 39); i * 39 < ox + TILE_SIZE + 70; i++) {
        const h = hash2(i, j), k = hash2(i + 47, j);
        const x = (i + h * 0.75) * 39, y = (j + k * 0.75) * 39;
        const depth = -sampleSDF(this.wallSDF, x, y);
        if (depth < 0.4 || depth > 2.05) continue;
        const w = Math.min(depth * 44, 19 + 19 * k);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(w / 30, 0.72 + h * 0.42);
        polygon(ctx, '#192d31', -31,5,-20,-23,9,-29,27,-18,32,7,18,25,-17,23);
        polygon(ctx, '#394f51', -29,6,-19,-19,10,-27,26,-15,17,19,-11,21);
        polygon(ctx, h > 0.5 ? '#637773' : '#566c69', -30,2,-18,-21,9,-27,24,-15,6,0,-9,6);
        polygon(ctx, '#849084', -30,2,-18,-21,9,-27,-12,-17);
        polygon(ctx, '#253e45', 6,0,24,-15,30,6,16,21);
        if (k > 0.3) polygon(ctx, '#557346', -26,-8,-13,-24,7,-29,21,-19,3,-18,-2,-11,-10,-15);
        ctx.restore();
      }
    }
    // Layered evergreen boughs. Paint back to front with fixed world-space seeds.
    for (let j = Math.floor((oy - 145) / 56); j * 56 < oy + TILE_SIZE + 145; j++) {
      for (let i = Math.floor((ox - 115) / 68); i * 68 < ox + TILE_SIZE + 115; i++) {
        const h = hash2(i, j), k = hash2(i, j + 43);
        const x = (i + h * 0.85) * 68, y = (j + k * 0.8) * 56;
        const depth = -sampleSDF(this.wallSDF, x, y);
        if (depth < 1.05 || x < 0 || y < 0 || x > WORLD_SIZE || y > WORLD_SIZE) continue;
        const violet = Math.hypot(x - BARON_PIT.x, y - BARON_PIT.y) < 650;
        const pine = h > 0.48;
        const scale = Math.min(depth * 0.47, 0.7 + 0.68 * k);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(scale, scale);
        ctx.fillStyle = '#08191dd4';
        ctx.beginPath(); ctx.ellipse(9, 11, 47, 35, 0, 0, 2*Math.PI); ctx.fill();
        for (let layer = 0; layer < 3; layer++) {
          ctx.save();
          ctx.translate(-layer*2, -layer*21);
          ctx.scale(1-layer*0.21, 1-layer*0.11);
          polygon(ctx, violet ? '#211f39' : '#0c3030', 0,-55,-33,-5,-22,-9,-50,17,-29,15,-32,26,-11,23,3,35,11,25,39,29,32,16,50,18,26,-11,32,-7);
          polygon(ctx, violet ? '#403457' : pine ? '#18504b' : '#20533d', 0,-54,-32,-6,-20,-11,-47,14,-18,7,-28,19,-5,13,3,26,6,11,33,19,21,5,44,13,17,-17);
          polygon(ctx, violet ? '#665379' : pine ? '#347664' : '#438055', 0,-54,-30,-8,-13,-17,-43,11,-13,0,-17,9,0,0,11,9,4,-13,21,-3);
          polygon(ctx, violet ? '#86719a' : pine ? '#629981' : '#80a85e', -2,-50,-23,-17,-10,-24,-18,-9,-5,-18);
          ctx.restore();
        }
        ctx.restore();
      }
    }
  }
}

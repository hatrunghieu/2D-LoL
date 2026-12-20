import { MIST_PATCH, REEFS, TEAM_SPAWN, TIDE_LANES, WORLD_HEIGHT, WORLD_WIDTH } from '@glasswake/shared';

interface CachedTile {
  key: string;
  canvas: HTMLCanvasElement;
  lastUsed: number;
  bytes: number;
}

const TILE_WORLD_SIZE = 512;
const MAX_TILES = 32;
const MAX_BYTES = 32 * 1024 * 1024; // 32 MiB hard backing-byte cap

/**
 * LRU procedural terrain tile cache (512×512 logical pixels, <= 32 tiles, <= 32 MiB raw RGBA).
 */
export class TerrainTileCache {
  private tiles = new Map<string, CachedTile>();
  private useCounter = 0;
  private currentBytes = 0;

  public hits = 0;
  public misses = 0;

  public get tileCount(): number {
    return this.tiles.size;
  }

  public get approxBytes(): number {
    return this.currentBytes;
  }

  public getTile(tx: number, ty: number): HTMLCanvasElement {
    const key = `${tx},${ty}`;
    const existing = this.tiles.get(key);
    if (existing) {
      existing.lastUsed = ++this.useCounter;
      this.hits++;
      return existing.canvas;
    }

    this.misses++;
    const canvas = this.renderTile(tx, ty);
    const bytes = canvas.width * canvas.height * 4;

    // Evict LRU until both tile count and byte cap hold
    while (this.tiles.size >= MAX_TILES || this.currentBytes + bytes > MAX_BYTES) {
      let oldestKey: string | null = null;
      let oldestUse = Infinity;
      for (const [k, v] of this.tiles) {
        if (v.lastUsed < oldestUse) {
          oldestUse = v.lastUsed;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const evicted = this.tiles.get(oldestKey)!;
      this.currentBytes -= evicted.bytes;
      this.tiles.delete(oldestKey);
    }

    this.tiles.set(key, { key, canvas, lastUsed: ++this.useCounter, bytes });
    this.currentBytes += bytes;
    return canvas;
  }

  public getTileWorldSize(): number {
    return TILE_WORLD_SIZE;
  }

  private renderTile(tx: number, ty: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = TILE_WORLD_SIZE;
    c.height = TILE_WORLD_SIZE;
    const ctx = c.getContext('2d')!;
    const ox = tx * TILE_WORLD_SIZE;
    const oy = ty * TILE_WORLD_SIZE;

    ctx.save();
    ctx.translate(-ox, -oy);

    // 1. Deep sea / coastal basin base
    const grad = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
    grad.addColorStop(0, '#0f2533');
    grad.addColorStop(0.5, '#173748');
    grad.addColorStop(1, '#0e222e');
    ctx.fillStyle = grad;
    ctx.fillRect(ox, oy, TILE_WORLD_SIZE, TILE_WORLD_SIZE);

    // Subtle deterministic contour wave lines
    ctx.strokeStyle = 'rgba(130, 200, 224, 0.06)';
    ctx.lineWidth = 2;
    const startY = Math.floor(oy / 80) * 80;
    for (let y = startY; y <= oy + TILE_WORLD_SIZE + 80; y += 80) {
      ctx.beginPath();
      for (let x = ox - 32; x <= ox + TILE_WORLD_SIZE + 32; x += 64) {
        const wy = y + Math.sin(x * 0.008 + y * 0.015) * 14;
        if (x === ox - 32) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }

    // 2. Main stone causeway (y: 1010..1390) + flanking outer causeway aprons
    ctx.fillStyle = '#253946';
    ctx.fillRect(0, 1000, WORLD_WIDTH, 400);
    ctx.fillStyle = '#334852';
    ctx.fillRect(0, 1020, WORLD_WIDTH, 360);

    // Subtle weathered flagstones along lane
    ctx.strokeStyle = 'rgba(12, 22, 30, 0.25)';
    ctx.lineWidth = 2;
    const brickXStart = Math.floor(ox / 96) * 96;
    for (let x = brickXStart; x <= ox + TILE_WORLD_SIZE + 96; x += 96) {
      ctx.beginPath();
      ctx.moveTo(x, 1020);
      ctx.lineTo(x, 1380);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(ox, 1200);
    ctx.lineTo(ox + TILE_WORLD_SIZE, 1200);
    ctx.strokeStyle = 'rgba(228, 184, 98, 0.12)';
    ctx.setLineDash([24, 24]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Curb borders
    ctx.fillStyle = '#4a6069';
    ctx.fillRect(0, 1000, WORLD_WIDTH, 16);
    ctx.fillRect(0, 1384, WORLD_WIDTH, 16);

    // 3. Base stone aprons around spawn & engine
    for (const team of ['west', 'east'] as const) {
      const sp = TEAM_SPAWN[team];
      ctx.fillStyle = team === 'west' ? 'rgba(79, 184, 230, 0.14)' : 'rgba(232, 122, 95, 0.14)';
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 220, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = team === 'west' ? 'rgba(79, 184, 230, 0.5)' : 'rgba(232, 122, 95, 0.5)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    // 4. Tide lane basin frames (static border; live chevrons drawn in renderer)
    for (const strip of [TIDE_LANES.north, TIDE_LANES.south]) {
      ctx.fillStyle = 'rgba(28, 72, 92, 0.45)';
      ctx.fillRect(strip.x1, strip.y1, strip.x2 - strip.x1, strip.y2 - strip.y1);
    }

    // 5. Reefs (solid rocky shoals)
    for (const r of REEFS) {
      const w = r.x2 - r.x1;
      const h = r.y2 - r.y1;
      // Drop shadow
      ctx.fillStyle = 'rgba(4, 10, 15, 0.55)';
      ctx.fillRect(r.x1 + 8, r.y1 + 10, w, h);

      // Rock mass
      const rGrad = ctx.createLinearGradient(r.x1, r.y1, r.x1, r.y2);
      rGrad.addColorStop(0, '#5a6168');
      rGrad.addColorStop(0.5, '#3b434b');
      rGrad.addColorStop(1, '#262d34');
      ctx.fillStyle = rGrad;
      ctx.fillRect(r.x1, r.y1, w, h);

      // Inner bevel & rim
      ctx.strokeStyle = '#7e8c96';
      ctx.lineWidth = 4;
      ctx.strokeRect(r.x1 + 2, r.y1 + 2, w - 4, h - 4);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x1 + 14, r.y1 + 14, w - 28, h - 28);
    }

    // 6. Concealed mist patch subtle floor outline
    ctx.fillStyle = 'rgba(130, 185, 198, 0.14)';
    ctx.fillRect(MIST_PATCH.x1, MIST_PATCH.y1, MIST_PATCH.x2 - MIST_PATCH.x1, MIST_PATCH.y2 - MIST_PATCH.y1);

    ctx.restore();
    return c;
  }
}

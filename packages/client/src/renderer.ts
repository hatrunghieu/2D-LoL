import {
  BARON_PIT,
  CHAMPION_SPECS,
  dist,
  DRAGON_PIT,
  GRID_DIM,
  RIFT_BUSHES,
  TERRAIN_BLUE_BASE,
  TERRAIN_BLUE_FOUNTAIN,
  TERRAIN_GRID,
  TERRAIN_RED_BASE,
  TERRAIN_RED_FOUNTAIN,
  TERRAIN_RIVER,
  TERRAIN_WALL,
  TURRET_RANGE,
  WORLD_SIZE,
  type ChampionView,
  type MonsterView,
  type RiftSnapshot,
  type StructureView,
  type Team
} from '@glasswake/shared';
import type { Camera } from './camera.js';
import type { InputController } from './input.js';
import type { RiftTileCache } from './tileCache.js';

interface FloatText { x: number; y: number; text: string; color: string; at: number; }
interface BeamFlash { ox: number; oy: number; dirX: number; dirY: number; length: number; halfWidth: number; at: number; }

export type PosResolver = (kind: 'champion' | 'minion', id: number, x: number, y: number) => { x: number; y: number };

const BLUE = '#46a8f5';
const RED = '#eb5e55';

const AMBIENT_MOTES = Array.from({ length: 28 }, (_, i) => ({
  x: 1100 + ((i * 733) % 5800),
  y: 1100 + ((i * 1193) % 5800),
  phase: i * 1.7,
  color: i % 3 === 0 ? '#74e8ff' : i % 3 === 1 ? '#ffe082' : '#c48eff'
}));

export class RiftRenderer {
  private tileCache: RiftTileCache;
  private fowCanvas: HTMLCanvasElement;
  private fowCtx: CanvasRenderingContext2D;
  private minimapBase: HTMLCanvasElement;
  public floatTexts: FloatText[] = [];
  public beams: BeamFlash[] = [];

  constructor(tileCache: RiftTileCache) {
    this.tileCache = tileCache;
    this.fowCanvas = document.createElement('canvas');
    this.fowCanvas.width = GRID_DIM;
    this.fowCanvas.height = GRID_DIM;
    this.fowCtx = this.fowCanvas.getContext('2d')!;
    this.minimapBase = this.bakeMinimapBase();
  }

  private bakeMinimapBase(): HTMLCanvasElement {
    // Render exact 200x200 terrain grid extracted from Summoner's_Rift_Minimap.webp!
    const c = document.createElement('canvas');
    c.width = GRID_DIM;
    c.height = GRID_DIM;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(GRID_DIM, GRID_DIM);
    const d = img.data;

    for (let y = 0; y < GRID_DIM; y++) {
      for (let x = 0; x < GRID_DIM; x++) {
        const code = TERRAIN_GRID[y * GRID_DIM + x]!;
        let r = 8, g = 18, b = 26;
        if (code === TERRAIN_WALL) { r = 10; g = 18; b = 26; }
        else if (code === TERRAIN_RIVER) { r = 24; g = 114; b = 152; }
        else if (code === TERRAIN_BLUE_FOUNTAIN) { r = 74; g = 148; b = 212; }
        else if (code === TERRAIN_RED_FOUNTAIN) { r = 186; g = 74; b = 78; }
        else if (code === TERRAIN_BLUE_BASE) { r = 86; g = 118; b = 128; }
        else if (code === TERRAIN_RED_BASE) { r = 106; g = 92; b = 98; }
        else { r = 132; g = 138; b = 96; } // olive-tan walkable lanes & jungle corridors
        const i = (y * GRID_DIM + x) * 4;
        d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Subtle bush dots
    const s = GRID_DIM / WORLD_SIZE;
    ctx.fillStyle = 'rgba(54, 118, 52, 0.72)';
    for (const b of RIFT_BUSHES) {
      ctx.fillRect(b.rect.x1 * s, b.rect.y1 * s, (b.rect.x2 - b.rect.x1) * s, (b.rect.y2 - b.rect.y1) * s);
    }

    // Dragon & Baron pit markers
    ctx.fillStyle = '#f0a63a';
    ctx.beginPath(); ctx.arc(DRAGON_PIT.x * s, DRAGON_PIT.y * s, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#b468ff';
    ctx.beginPath(); ctx.arc(BARON_PIT.x * s, BARON_PIT.y * s, 4, 0, Math.PI * 2); ctx.fill();

    return c;
  }

  public pushFloat(x: number, y: number, text: string, color: string): void {
    this.floatTexts.push({ x, y, text, color, at: performance.now() });
    if (this.floatTexts.length > 75) this.floatTexts.shift();
  }

  public pushBeam(ox: number, oy: number, dirX: number, dirY: number, length: number, halfWidth: number): void {
    this.beams.push({ ox, oy, dirX, dirY, length, halfWidth, at: performance.now() });
  }

  public render(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    snap: RiftSnapshot | null,
    input: InputController,
    myTeam: Team,
    resolvePos: PosResolver
  ): void {
    const now = performance.now();
    ctx.save();
    ctx.setTransform(camera.dpr, 0, 0, camera.dpr, 0, 0);
    ctx.fillStyle = '#070f16';
    ctx.fillRect(0, 0, camera.cssWidth, camera.cssHeight);

    const vp = camera.viewport;
    ctx.save();
    ctx.beginPath();
    ctx.rect(vp.x, vp.y, vp.width, vp.height);
    ctx.clip();

    const scale = camera.getScale();
    ctx.translate(vp.x, vp.y);
    ctx.scale(scale, scale);
    ctx.translate(-camera.worldLeft, -camera.worldTop);

    // 1. Blit cached hand-painted Summoner's Rift terrain tiles
    const ts = this.tileCache.tileWorldSize;
    const tx0 = Math.max(0, Math.floor(camera.worldLeft / ts));
    const tx1 = Math.min(Math.floor(WORLD_SIZE / ts), Math.floor((camera.worldLeft + camera.viewWidth) / ts));
    const ty0 = Math.max(0, Math.floor(camera.worldTop / ts));
    const ty1 = Math.min(Math.floor(WORLD_SIZE / ts), Math.floor((camera.worldTop + camera.viewHeight) / ts));
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        ctx.drawImage(this.tileCache.getTile(tx, ty), tx * ts, ty * ts);
      }
    }

    // 2. Animated river caustics & objective pit auras
    this.drawRiverCaustics(ctx, camera, now);
    this.drawPitAuras(ctx, now);

    if (snap) {
      const me = snap.champions.find((c) => c.team === myTeam && !c.isBot) ?? snap.champions.find((c) => c.team === myTeam);

      // 3. Organic swaying multi-cluster tall grass bushes
      this.drawBushes(ctx, camera, now, me);

      // 4. Ability zones (Lux E, Garen E spin aura, Lux/Ezreal R telegraphs)
      for (const z of snap.zones) {
        ctx.save();
        if (z.kind === 'lux_e') {
          const g = ctx.createRadialGradient(z.x, z.y, 18, z.x, z.y, z.radius);
          g.addColorStop(0, 'rgba(255, 252, 200, 0.5)');
          g.addColorStop(0.7, 'rgba(255, 232, 118, 0.25)');
          g.addColorStop(1, 'rgba(255, 224, 98, 0.06)');
          ctx.fillStyle = g;
          ctx.strokeStyle = '#fff0a0';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else if (z.kind === 'garen_e') {
          ctx.strokeStyle = 'rgba(244, 206, 92, 0.9)';
          ctx.fillStyle = 'rgba(244, 206, 92, 0.14)';
          ctx.lineWidth = 6;
          ctx.beginPath(); ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          const rot = now * 0.02;
          ctx.strokeStyle = '#fff3b8';
          ctx.lineWidth = 6;
          for (let i = 0; i < 3; i++) {
            const a = rot + (i * Math.PI * 2) / 3;
            ctx.beginPath();
            ctx.moveTo(z.x + Math.cos(a) * 38, z.y + Math.sin(a) * 38);
            ctx.lineTo(z.x + Math.cos(a) * z.radius, z.y + Math.sin(a) * z.radius);
            ctx.stroke();
          }
        } else if (z.kind === 'lux_r_telegraph' || z.kind === 'ezreal_r_telegraph') {
          const ang = Math.atan2(z.dirY ?? 0, z.dirX ?? 1);
          ctx.translate(z.x, z.y);
          ctx.rotate(ang);
          ctx.strokeStyle = z.kind === 'lux_r_telegraph' ? '#ff6464' : '#ffd866';
          ctx.fillStyle = z.kind === 'lux_r_telegraph' ? 'rgba(255, 100, 100, 0.2)' : 'rgba(255, 220, 100, 0.2)';
          ctx.lineWidth = 3;
          const len = z.length ?? 2000;
          const hw = z.halfWidth ?? 55;
          ctx.fillRect(0, -hw, len, hw * 2);
          ctx.strokeRect(0, -hw, len, hw * 2);
        }
        ctx.restore();
      }

      // 5. Distinct Blue Order vs Red Chaos Structures
      for (const s of snap.structures) {
        if (!s.alive) {
          if (s.structureKind === 'inhibitor') {
            ctx.fillStyle = 'rgba(22, 24, 24, 0.72)';
            ctx.beginPath(); ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2); ctx.fill();
          }
          continue;
        }
        this.drawStructure(ctx, s, myTeam, me, now);
      }

      // 6. Stealth Wards
      for (const w of snap.wards) {
        ctx.save();
        ctx.fillStyle = 'rgba(255, 232, 118, 0.25)';
        ctx.beginPath(); ctx.arc(w.x, w.y, 22, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffe978';
        ctx.strokeStyle = '#1b2620';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(w.x, w.y, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      }

      // 7. Detailed Top-Down Jungle Monsters
      for (const mo of snap.monsters) {
        if (!mo.alive) continue;
        this.drawMonster(ctx, mo, now);
      }

      // 8. Minions
      for (const m of snap.minions) {
        if (!m.alive) continue;
        const p = resolvePos('minion', m.id, m.x, m.y);
        const col = m.team === 'blue' ? BLUE : RED;
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath(); ctx.arc(p.x + 3, p.y + 4, m.radius, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = m.minionKind === 'super' ? '#ffe066' : col;
        ctx.strokeStyle = '#0a121a';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, m.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
        this.drawBar(ctx, p.x, p.y - m.radius - 7, 30, 4, m.hp, m.maxHp, 0, col);
      }

      // 9. Ground click markers
      input.markers = input.markers.filter((m) => now - m.at < 420);
      for (const m of input.markers) {
        const t = (now - m.at) / 420;
        ctx.strokeStyle = m.kind === 'attack' ? `rgba(245,80,80,${1 - t})` : `rgba(80,235,140,${1 - t})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(m.x, m.y, 10 + t * 26, 0, Math.PI * 2); ctx.stroke();
      }

      // 10. Indicator preview
      if (input.indicatorAbility && me && me.alive) {
        const range = CHAMPION_SPECS[me.champion].abilities[input.indicatorAbility].range;
        if (range > 0) {
          ctx.save();
          ctx.strokeStyle = 'rgba(130, 225, 255, 0.75)';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([12, 8]);
          ctx.beginPath(); ctx.arc(me.x, me.y, Math.min(range, 1600), 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
      }

      // 11. Champions
      for (const c of snap.champions) {
        if (!c.alive) continue;
        const p = resolvePos('champion', c.id, c.x, c.y);
        this.drawChampion(ctx, c, p.x, p.y, myTeam);
      }

      // 12. Projectiles
      for (const p of snap.projectiles) {
        ctx.save();
        if (p.kind === 'ezreal_r') {
          const ang = Math.atan2(p.dirY, p.dirX);
          ctx.translate(p.x, p.y);
          ctx.rotate(ang);
          ctx.fillStyle = 'rgba(255, 224, 92, 0.88)';
          ctx.beginPath(); ctx.arc(0, 0, p.radius, -Math.PI / 2, Math.PI / 2); ctx.fill();
        } else if (p.kind === 'ahri_q') {
          ctx.fillStyle = '#7fe8ff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(p.x, p.y, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else if (p.kind === 'ahri_e') {
          ctx.fillStyle = '#ff6cb8';
          ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.fill();
        } else if (p.kind === 'lux_q' || p.kind === 'lux_w') {
          ctx.fillStyle = '#fff6b0'; ctx.strokeStyle = '#75c8ff'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(p.x, p.y, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else if (p.kind === 'ezreal_q') {
          ctx.fillStyle = '#9cf5ff';
          ctx.beginPath(); ctx.arc(p.x, p.y, 12, 0, Math.PI * 2); ctx.fill();
        } else if (p.kind === 'ezreal_w') {
          ctx.strokeStyle = '#ffdf6b'; ctx.lineWidth = 5;
          ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, Math.PI * 2); ctx.stroke();
        } else {
          ctx.fillStyle = p.kind === 'turret_bolt' ? '#ffd06b' : p.team === 'blue' ? '#9fd4ff' : '#ffaca3';
          ctx.beginPath(); ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }

      // 13. Beam flash VFX (Lux Final Spark!)
      this.beams = this.beams.filter((b) => now - b.at < 360);
      for (const b of this.beams) {
        const t = (now - b.at) / 360;
        const ang = Math.atan2(b.dirY, b.dirX);
        ctx.save();
        ctx.translate(b.ox, b.oy);
        ctx.rotate(ang);
        ctx.globalAlpha = 1 - t;
        ctx.fillStyle = '#fff9c4';
        ctx.fillRect(0, -b.halfWidth, b.length, b.halfWidth * 2);
        ctx.fillStyle = '#ff6b6b';
        ctx.fillRect(0, -b.halfWidth * 0.4, b.length, b.halfWidth * 0.8);
        ctx.restore();
      }

      // 14. Ambient jungle fireflies
      for (const m of AMBIENT_MOTES) {
        const mx = m.x + Math.sin(now * 0.0007 + m.phase) * 90;
        const my = m.y + Math.cos(now * 0.0009 + m.phase) * 70;
        if (mx < camera.worldLeft - 40 || mx > camera.worldLeft + camera.viewWidth + 40 || my < camera.worldTop - 40 || my > camera.worldTop + camera.viewHeight + 40) continue;
        ctx.save();
        ctx.globalAlpha = 0.25 + 0.35 * Math.abs(Math.sin(now * 0.002 + m.phase));
        ctx.fillStyle = m.color;
        ctx.beginPath(); ctx.arc(mx, my, 4, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }

      // 15. Smart Pings
      for (const pg of snap.pings) {
        const pulse = (now * 0.004) % 1;
        ctx.strokeStyle = pg.kind === 'danger' ? '#ff5555' : '#66d9ff';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(pg.x, pg.y, 20 + pulse * 52, 0, Math.PI * 2); ctx.stroke();
      }

      // 16. Soft Feathered Fog of War
      this.drawFogOfWar(ctx, snap);

      // 17. Floating damage / gold numbers
      this.floatTexts = this.floatTexts.filter((f) => now - f.at < 720);
      for (const f of this.floatTexts) {
        const t = (now - f.at) / 720;
        ctx.save();
        ctx.globalAlpha = 1 - t;
        ctx.font = 'bold 17px system-ui';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#000';
        ctx.fillText(f.text, f.x + 1, f.y - t * 34 + 1);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y - t * 34);
        ctx.restore();
      }
    }

    ctx.restore();
    if (snap) this.drawMinimap(ctx, camera, snap, myTeam);
    ctx.restore();
  }

  private drawRiverCaustics(ctx: CanvasRenderingContext2D, camera: Camera, now: number): void {
    const startT = Math.max(1150, Math.floor((camera.worldLeft + camera.worldTop) / 2 / 220) * 220 - 300);
    const endT = Math.min(6850, startT + 1900);
    ctx.save();
    ctx.strokeStyle = 'rgba(185, 240, 255, 0.14)';
    ctx.lineWidth = 3;
    const drift = ((now * 0.04) % 220);
    for (let t = startT; t <= endT; t += 220) {
      const p = t + drift;
      const off = Math.sin(t * 0.01) * 90;
      const x = p + off * 0.7;
      const y = p - off * 0.7;
      ctx.beginPath();
      ctx.arc(x, y, 28, -0.4, 1.3);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPitAuras(ctx: CanvasRenderingContext2D, now: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.0025);
    ctx.save();
    ctx.strokeStyle = `rgba(186, 118, 255, ${0.18 + pulse * 0.25})`;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(BARON_PIT.x, BARON_PIT.y, 195 + pulse * 14, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = `rgba(244, 186, 92, ${0.16 + pulse * 0.22})`;
    ctx.beginPath(); ctx.arc(DRAGON_PIT.x, DRAGON_PIT.y, 185 + pulse * 12, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  private drawBushes(ctx: CanvasRenderingContext2D, camera: Camera, now: number, me: ChampionView | undefined): void {
    for (const b of RIFT_BUSHES) {
      const r = b.rect;
      if (r.x2 < camera.worldLeft - 40 || r.x1 > camera.worldLeft + camera.viewWidth + 40 || r.y2 < camera.worldTop - 40 || r.y1 > camera.worldTop + camera.viewHeight + 40) {
        continue;
      }
      const w = r.x2 - r.x1;
      const h = r.y2 - r.y1;
      const meNear = me && me.alive && dist(me.x, me.y, (r.x1 + r.x2) / 2, (r.y1 + r.y2) / 2) < 420;

      ctx.save();
      // Subtle grounded shadow
      ctx.fillStyle = 'rgba(10, 26, 14, 0.55)';
      ctx.beginPath(); ctx.roundRect(r.x1, r.y1, w, h, 26); ctx.fill();

      // Organic overlapping swaying grass tufts
      const sway = Math.sin(now * 0.0024 + b.id * 1.1) * 4.5;
      for (let y = r.y1 + 26; y < r.y2 - 12; y += 38) {
        for (let x = r.x1 + 26; x < r.x2 - 12; x += 42) {
          ctx.fillStyle = '#1e5428';
          ctx.beginPath(); ctx.arc(x + sway * 0.4, y + 3, 22, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#337d3a';
          ctx.beginPath(); ctx.arc(x + sway, y, 17, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(128, 204, 96, 0.48)';
          ctx.beginPath(); ctx.arc(x - 4 + sway * 1.2, y - 4, 9, 0, Math.PI * 2); ctx.fill();
        }
      }

      if (meNear) {
        ctx.strokeStyle = 'rgba(160, 232, 130, 0.55)';
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath(); ctx.roundRect(r.x1, r.y1, w, h, 26); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
  }

  private drawStructure(
    ctx: CanvasRenderingContext2D,
    s: StructureView,
    myTeam: Team,
    me: ChampionView | undefined,
    now: number
  ): void {
    const col = s.team === 'blue' ? BLUE : RED;
    const isBlue = s.team === 'blue';

    if (s.structureKind === 'turret') {
      if (me && me.alive && s.team !== myTeam && dist(me.x, me.y, s.x, s.y) <= TURRET_RANGE + 220) {
        const locked = s.targetId === me.id;
        ctx.save();
        ctx.strokeStyle = locked ? 'rgba(255,70,70,0.95)' : 'rgba(255,190,80,0.5)';
        ctx.lineWidth = locked ? 4 : 2.5;
        ctx.setLineDash([14, 10]);
        ctx.beginPath(); ctx.arc(s.x, s.y, s.range, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        if (locked) {
          ctx.strokeStyle = 'rgba(255,60,60,0.85)';
          ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(me.x, me.y); ctx.stroke();
        }
        ctx.restore();
      }

      ctx.save();
      ctx.translate(s.x, s.y);
      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.arc(6, 8, s.radius + 4, 0, Math.PI * 2); ctx.fill();
      // Pedestal octagon (marble for Blue Order, volcanic obsidian for Red Chaos)
      ctx.fillStyle = isBlue ? '#485866' : '#302327';
      ctx.strokeStyle = isBlue ? '#d4b26a' : '#d65245';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const px = Math.cos(a) * s.radius;
        const py = Math.sin(a) * s.radius;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner turret silhouette
      ctx.rotate(now * 0.0012 * (isBlue ? 1 : -1));
      ctx.fillStyle = s.invulnerable ? '#99a8b4' : col;
      ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-11, -11, 22, 22);
      ctx.restore();
    } else if (s.structureKind === 'inhibitor') {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.fillStyle = isBlue ? '#3b4e5c' : '#2f2025';
      ctx.strokeStyle = s.invulnerable ? '#90a2b0' : col;
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, 0, s.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.rotate(now * 0.002 * (isBlue ? 1 : -1));
      ctx.fillStyle = col;
      ctx.fillRect(-15, -15, 30, 30);
      ctx.restore();
    } else {
      // Grand Nexus Crystal
      ctx.save();
      ctx.translate(s.x, s.y);
      const aura = ctx.createRadialGradient(0, 0, 20, 0, 0, s.radius + 45);
      aura.addColorStop(0, isBlue ? 'rgba(85,185,255,0.55)' : 'rgba(255,95,82,0.55)');
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(0, 0, s.radius + 45, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = isBlue ? '#2a3c4d' : '#2b1b20';
      ctx.strokeStyle = isBlue ? '#e8c468' : '#ff7a68';
      ctx.lineWidth = 7;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = Math.cos(a) * s.radius;
        const py = Math.sin(a) * s.radius;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();

      ctx.rotate(now * 0.0018);
      ctx.fillStyle = s.invulnerable ? '#b4c4d0' : col;
      ctx.fillRect(-24, -24, 48, 48);
      ctx.rotate(-now * 0.0036);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    this.drawBar(ctx, s.x, s.y - s.radius - 16, 86, 8, s.hp, s.maxHp, 0, col);
  }

  private drawMonster(ctx: CanvasRenderingContext2D, mo: MonsterView, now: number): void {
    ctx.save();
    ctx.translate(mo.x, mo.y);

    if (mo.campKind === 'dragon') {
      const flap = Math.sin(now * 0.005) * 14;
      // Swept drake wings
      ctx.fillStyle = '#a85d22';
      ctx.strokeStyle = '#331708';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(-76, -34 + flap);
      ctx.lineTo(-42, 18);
      ctx.lineTo(0, 8);
      ctx.lineTo(42, 18);
      ctx.lineTo(76, -34 + flap);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Body & glowing chest
      ctx.fillStyle = '#f0a63a';
      ctx.beginPath(); ctx.arc(0, 0, 32, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath(); ctx.arc(0, 8, 11, 0, Math.PI * 2); ctx.fill();
    } else if (mo.campKind === 'baron') {
      const bob = Math.sin(now * 0.0035) * 5;
      // Coiled Void serpent aura
      ctx.fillStyle = 'rgba(130, 56, 220, 0.35)';
      ctx.beginPath(); ctx.arc(0, 0, mo.radius + 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5c2c91';
      ctx.strokeStyle = '#d4a6ff';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, bob, mo.radius * 0.85, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Glowing Void eyes
      ctx.fillStyle = '#8ef5ff';
      for (const ex of [-16, -6, 6, 16]) {
        ctx.beginPath(); ctx.arc(ex, -8 + bob, 4.5, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mo.campKind === 'blue_buff') {
      ctx.fillStyle = '#2d445c';
      ctx.strokeStyle = '#5eb8ff';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, mo.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7fe8ff';
      ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
    } else if (mo.campKind === 'red_buff') {
      ctx.fillStyle = '#543526';
      ctx.strokeStyle = '#ff6e42';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, mo.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
    } else {
      // Wolf / Raptor pack cluster
      const col = mo.campKind === 'raptors' ? '#c97b3e' : '#7b8fa0';
      for (const off of [{ x: -16, y: 14, r: 12 }, { x: 16, y: 14, r: 12 }, { x: 0, y: -4, r: 20 }]) {
        ctx.fillStyle = col;
        ctx.strokeStyle = '#141a1d';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(off.x, off.y, off.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
    this.drawBar(ctx, mo.x, mo.y - mo.radius - 14, mo.campKind === 'baron' || mo.campKind === 'dragon' ? 96 : 56, 7, mo.hp, mo.maxHp, 0, mo.campKind === 'baron' ? '#b86dff' : '#f0a63a');
  }

  private drawChampion(ctx: CanvasRenderingContext2D, c: ChampionView, x: number, y: number, myTeam: Team): void {
    const spec = CHAMPION_SPECS[c.champion];
    const teamCol = c.team === 'blue' ? BLUE : RED;
    const ang = Math.atan2(c.facingY, c.facingX);

    ctx.save();
    ctx.translate(x, y);
    if (c.inBush) ctx.globalAlpha = 0.62;

    if (c.blueBuff) {
      ctx.strokeStyle = '#5eb8ff'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 9, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.redBuff) {
      ctx.strokeStyle = '#ff6d4a'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 14, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.recalling) {
      ctx.strokeStyle = '#7fe8ff'; ctx.lineWidth = 3; ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 18, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Contact shadow
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.arc(4, 6, c.radius, 0, Math.PI * 2); ctx.fill();

    ctx.rotate(ang);
    ctx.fillStyle = spec.color;
    ctx.strokeStyle = teamCol;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, c.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    if (c.champion === 'garen') {
      ctx.fillStyle = '#e8c468'; ctx.fillRect(10, 12, 36, 9);
    } else if (c.champion === 'ahri') {
      ctx.fillStyle = '#fff';
      for (const a of [-0.6, 0, 0.6]) {
        ctx.beginPath(); ctx.ellipse(-26, Math.sin(a) * 18, 12, 5, a, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#7fe8ff';
      ctx.beginPath(); ctx.arc(28, 10, 7, 0, Math.PI * 2); ctx.fill();
    } else if (c.champion === 'ezreal') {
      ctx.fillStyle = '#ffe17d'; ctx.fillRect(18, 6, 18, 10);
    } else if (c.champion === 'lux') {
      ctx.fillStyle = '#fff6b0'; ctx.fillRect(6, 12, 34, 5);
      ctx.beginPath(); ctx.arc(40, 14, 7, 0, Math.PI * 2); ctx.fill();
    } else if (c.champion === 'lee_sin') {
      ctx.fillStyle = '#f0b85e'; ctx.fillRect(-10, -24, 6, 48);
    }
    ctx.restore();

    const barCol = c.team === myTeam ? '#3cd07d' : '#eb5e55';
    this.drawBar(ctx, x, y - c.radius - 18, 72, 9, c.hp, c.maxHp, c.shield, barCol);
    ctx.fillStyle = '#0c1520';
    ctx.fillRect(x - 48, y - c.radius - 20, 15, 13);
    ctx.fillStyle = '#f0d38c';
    ctx.font = 'bold 10px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(String(c.level), x - 40.5, y - c.radius - 10);

    const cc = c.airborne ? 'AIRBORNE' : c.stunned ? 'STUN' : c.charmed ? 'CHARM' : c.rooted ? 'ROOT' : c.silenced ? 'SILENCE' : '';
    if (cc) {
      ctx.fillStyle = '#fff0a0';
      ctx.font = 'bold 11px system-ui';
      ctx.fillText(cc, x, y - c.radius - 24);
    }
  }

  private drawFogOfWar(ctx: CanvasRenderingContext2D, snap: RiftSnapshot): void {
    const fc = this.fowCtx;
    fc.globalCompositeOperation = 'source-over';
    fc.clearRect(0, 0, GRID_DIM, GRID_DIM);
    fc.fillStyle = 'rgba(4, 9, 14, 0.56)';
    fc.fillRect(0, 0, GRID_DIM, GRID_DIM);

    fc.globalCompositeOperation = 'destination-out';
    const scale = GRID_DIM / WORLD_SIZE;
    for (const s of snap.visionSources) {
      const gx = s.x * scale;
      const gy = s.y * scale;
      const gr = s.radius * scale;
      const grad = fc.createRadialGradient(gx, gy, gr * 0.72, gx, gy, gr);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      fc.fillStyle = grad;
      fc.beginPath();
      fc.arc(gx, gy, gr, 0, Math.PI * 2);
      fc.fill();
    }
    fc.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.fowCanvas, 0, 0, WORLD_SIZE, WORLD_SIZE);
  }

  private drawBar(ctx: CanvasRenderingContext2D, cx: number, y: number, w: number, h: number, hp: number, maxHp: number, shield: number, col: string): void {
    const x = cx - w / 2;
    const total = Math.max(maxHp, hp + shield);
    ctx.fillStyle = 'rgba(4,10,14,0.82)';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w * (hp / total), h);
    if (shield > 0) {
      ctx.fillStyle = '#f2f8ff';
      ctx.fillRect(x + w * (hp / total), y, w * (shield / total), h);
    }
  }

  private drawMinimap(ctx: CanvasRenderingContext2D, camera: Camera, snap: RiftSnapshot, myTeam: Team): void {
    const mm = camera.getMinimapRect();
    const s = mm.size / WORLD_SIZE;

    ctx.save();
    // Blit pre-rendered high-detail minimap
    ctx.drawImage(this.minimapBase, mm.x, mm.y, mm.size, mm.size);
    // Overlay soft Fog of War on minimap
    ctx.drawImage(this.fowCanvas, mm.x, mm.y, mm.size, mm.size);
    ctx.strokeStyle = 'rgba(200,170,110,0.75)';
    ctx.lineWidth = 2;
    ctx.strokeRect(mm.x, mm.y, mm.size, mm.size);

    for (const st of snap.structures) {
      if (!st.alive) continue;
      ctx.fillStyle = st.team === 'blue' ? BLUE : RED;
      const sz = st.structureKind === 'nexus' ? 6 : 4;
      ctx.fillRect(mm.x + st.x * s - sz / 2, mm.y + st.y * s - sz / 2, sz, sz);
    }
    for (const m of snap.minions) {
      if (!m.alive) continue;
      ctx.fillStyle = m.team === 'blue' ? BLUE : RED;
      ctx.fillRect(mm.x + m.x * s - 1, mm.y + m.y * s - 1, 2, 2);
    }
    for (const c of snap.champions) {
      if (!c.alive) continue;
      ctx.fillStyle = c.team === myTeam ? '#fff' : RED;
      ctx.strokeStyle = c.team === 'blue' ? BLUE : RED;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mm.x + c.x * s, mm.y + c.y * s, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.strokeStyle = '#f0d38c';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(mm.x + camera.worldLeft * s, mm.y + camera.worldTop * s, camera.viewWidth * s, camera.viewHeight * s);
    ctx.restore();
  }
}

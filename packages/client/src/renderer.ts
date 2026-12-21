import {
  BARON_PIT,
  CHAMPION_SPECS,
  DARIUS_E_HALF_ANGLE,
  DARIUS_Q_OUTER_RATIO,
  dist,
  DRAGON_PIT,
  EMPOWERED_MELEE_RANGE_BONUS,
  GRID_DIM,
  getTerrainAtWorld,
  JINX_FISHBONES_RANGE_BONUS,
  resolveWallBlink,
  RFC_RANGE_BONUS,
  RIFT_BUSHES,
  TERRAIN_BLUE_BASE,
  TERRAIN_BLUE_FOUNTAIN,
  TERRAIN_GRID,
  TERRAIN_RED_BASE,
  TERRAIN_RED_FOUNTAIN,
  TERRAIN_RIVER,
  TERRAIN_WALL,
  THRESH_E_BACK_REACH,
  THRESH_E_HALF_WIDTH,
  THRESH_E_LENGTH,
  TURRET_RANGE,
  WORLD_SIZE,
  YASUO_Q3_RADIUS,
  YASUO_Q3_RANGE,
  YASUO_W_DIST,
  type ChampionView,
  type MinionView,
  type MonsterView,
  type ProjectileView,
  type RiftSnapshot,
  type SimEvent,
  type StructureView,
  type Team
} from '@glasswake/shared';
import type { AssetCache } from './assets.js';
import type { Camera } from './camera.js';
import type { InputController } from './input.js';
import type { RiftTileCache } from './tileCache.js';
import { drawFourPointStar, VfxSystem } from './vfx.js';

interface FloatText { x: number; y: number; text: string; color: string; at: number; }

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
  private assets: AssetCache;
  private vfx = new VfxSystem();
  private fowCanvas: HTMLCanvasElement;
  private fowCtx: CanvasRenderingContext2D;
  private minimapBase: HTMLCanvasElement;
  private minimapArt = new Image();
  private lastRenderMs = performance.now();
  public floatTexts: FloatText[] = [];

  constructor(tileCache: RiftTileCache, assets: AssetCache) {
    this.tileCache = tileCache;
    this.assets = assets;
    this.fowCanvas = document.createElement('canvas');
    this.fowCanvas.width = GRID_DIM;
    this.fowCanvas.height = GRID_DIM;
    this.fowCtx = this.fowCanvas.getContext('2d')!;
    this.minimapBase = this.bakeMinimapBase();
    this.minimapArt.src = '/rift-minimap.webp';
  }

  public clearVfx(): void {
    this.vfx.clear();
    this.floatTexts.length = 0;
  }

  public handleSimEvent(ev: SimEvent): void {
    this.vfx.handleEvent(ev);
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

    return c;
  }

  public pushFloat(x: number, y: number, text: string, color: string): void {
    this.floatTexts.push({ x, y, text, color, at: performance.now() });
    if (this.floatTexts.length > 75) this.floatTexts.shift();
  }

  public render(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    snap: RiftSnapshot | null,
    input: InputController,
    myTeam: Team,
    resolvePos: PosResolver,
    mySlot?: number
  ): void {
    const now = performance.now();
    const dtSec = Math.min(0.05, Math.max(0.001, (now - this.lastRenderMs) / 1000));
    this.lastRenderMs = now;
    this.vfx.update(dtSec);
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
    const shake = this.vfx.shakeIntensity;
    const sx = shake > 0 ? (Math.random() - 0.5) * shake * 2 : 0;
    const sy = shake > 0 ? (Math.random() - 0.5) * shake * 2 : 0;
    ctx.translate(vp.x + sx, vp.y + sy);
    ctx.scale(scale, scale);
    ctx.translate(-camera.worldLeft, -camera.worldTop);

    // 1. Blit cached hand-painted Summoner's Rift terrain tiles
    const ts = this.tileCache.tileWorldSize;
    const tx0 = Math.max(0, Math.floor(camera.worldLeft / ts));
    const tx1 = Math.min(Math.floor(WORLD_SIZE / ts), Math.floor((camera.worldLeft + camera.viewWidth) / ts));
    const ty0 = Math.max(0, Math.floor(camera.worldTop / ts));
    const ty1 = Math.min(Math.floor(WORLD_SIZE / ts), Math.floor((camera.worldTop + camera.viewHeight) / ts));
    // Round shared boundaries once in device pixels to avoid translucent tile seams.
    ctx.save();
    ctx.resetTransform();
    const dx = (t: number) => Math.round((vp.x + (t * ts - camera.worldLeft) * scale) * camera.dpr);
    const dy = (t: number) => Math.round((vp.y + (t * ts - camera.worldTop) * scale) * camera.dpr);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        ctx.drawImage(this.tileCache.getTile(tx, ty), dx(tx), dy(ty), dx(tx+1) - dx(tx), dy(ty+1) - dy(ty));
      }
    }
    ctx.restore();

    // 2. Animated river caustics & objective pit auras
    this.drawRiverCaustics(ctx, camera, now);
    this.drawPitAuras(ctx, now);

    if (snap) {
      const me = snap.champions.find((c) => c.slot === mySlot);

      // 3. Organic swaying multi-cluster tall grass bushes
      this.drawBushes(ctx, camera, now, me);

      // 4. Ability zones (Lux E, Garen E spin aura, Lux/Ezreal R telegraphs)
      for (const z of snap.zones) {
        ctx.save();
        if (z.kind === 'lux_e') {
          const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
          const g = ctx.createRadialGradient(z.x, z.y, 12, z.x, z.y, z.radius);
          g.addColorStop(0, 'rgba(255, 255, 232, 0.72)');
          g.addColorStop(0.42, 'rgba(255, 236, 128, 0.36)');
          g.addColorStop(0.82, 'rgba(138, 212, 255, 0.16)');
          g.addColorStop(1, 'rgba(255, 224, 98, 0.02)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2); ctx.fill();

          ctx.strokeStyle = 'rgba(255, 245, 175, 0.85)';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2); ctx.stroke();

          // Rotating golden rune ring
          ctx.translate(z.x, z.y);
          ctx.rotate(now * 0.0022);
          ctx.strokeStyle = 'rgba(255, 232, 118, 0.68)';
          ctx.lineWidth = 3;
          ctx.setLineDash([22, 18]);
          ctx.beginPath(); ctx.arc(0, 0, z.radius * 0.74, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
          drawFourPointStar(ctx, 0, 0, 26 + pulse * 14, '#ffffff');
          drawFourPointStar(ctx, 0, 0, 14 + pulse * 6, '#ffe478');
        } else if (z.kind === 'garen_e') {
          const rot = now * 0.026;
          // Swirling Demacian wind ring
          const aura = ctx.createRadialGradient(z.x, z.y, 40, z.x, z.y, z.radius);
          aura.addColorStop(0, 'rgba(255, 224, 110, 0.04)');
          aura.addColorStop(0.7, 'rgba(255, 212, 86, 0.16)');
          aura.addColorStop(1, 'rgba(255, 228, 128, 0.34)');
          ctx.fillStyle = aura;
          ctx.beginPath(); ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2); ctx.fill();

          // Twin high-speed rotating greatsword arcs
          ctx.translate(z.x, z.y);
          ctx.rotate(rot);
          for (let i = 0; i < 2; i++) {
            const baseA = i * Math.PI;
            ctx.strokeStyle = 'rgba(255, 218, 92, 0.9)';
            ctx.lineWidth = 14;
            ctx.lineCap = 'round';
            ctx.beginPath(); ctx.arc(0, 0, z.radius - 12, baseA, baseA + 1.9); ctx.stroke();
            ctx.strokeStyle = '#fff9de';
            ctx.lineWidth = 6;
            ctx.beginPath(); ctx.arc(0, 0, z.radius - 8, baseA + 0.15, baseA + 1.85); ctx.stroke();
            // Sweeping steel blade silhouette
            ctx.save();
            ctx.rotate(baseA + 1.85);
            ctx.fillStyle = '#e8f1f8';
            ctx.strokeStyle = '#e0ad38';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(42, -8);
            ctx.lineTo(z.radius - 8, -10);
            ctx.lineTo(z.radius + 10, 0);
            ctx.lineTo(z.radius - 8, 10);
            ctx.lineTo(42, 8);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        } else if (z.kind === 'lux_r_telegraph' || z.kind === 'ezreal_r_telegraph') {
          const ang = Math.atan2(z.dirY ?? 0, z.dirX ?? 1);
          const pulse = 0.5 + 0.5 * Math.sin(now * 0.03);
          ctx.translate(z.x, z.y);
          ctx.rotate(ang);
          const len = z.length ?? 2000;
          const hw = z.halfWidth ?? 55;
          const isLux = z.kind === 'lux_r_telegraph';
          ctx.fillStyle = isLux ? `rgba(255, 92, 92, ${0.14 + pulse * 0.14})` : `rgba(255, 224, 96, ${0.14 + pulse * 0.14})`;
          ctx.fillRect(0, -hw, len, hw * 2);
          ctx.strokeStyle = isLux ? '#ff7070' : '#ffe066';
          ctx.lineWidth = 3;
          ctx.strokeRect(0, -hw, len, hw * 2);
          // Intense center charge sightline
          ctx.strokeStyle = isLux ? '#ffe6a8' : '#ffffff';
          ctx.lineWidth = 3 + pulse * 4;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();
        } else if (z.kind === 'darius_q_windup') {
          const rad = z.radius || 310;
          const inner = rad * 0.54;
          ctx.fillStyle = 'rgba(255, 65, 65, 0.14)';
          ctx.beginPath(); ctx.arc(z.x, z.y, rad, 0, Math.PI * 2); ctx.arc(z.x, z.y, inner, 0, Math.PI * 2, true); ctx.fill();
          ctx.strokeStyle = '#ff4848';
          ctx.lineWidth = 5;
          ctx.beginPath(); ctx.arc(z.x, z.y, rad, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = 'rgba(255, 210, 200, 0.7)';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([12, 8]);
          ctx.beginPath(); ctx.arc(z.x, z.y, inner, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
        } else if (z.kind === 'yasuo_windwall') {
          const hw = z.halfWidth ?? 165;
          const tx = z.dirX ?? 1;
          const ty = z.dirY ?? 0;
          const ax = z.x - tx * hw;
          const ay = z.y - ty * hw;
          const bx = z.x + tx * hw;
          const by = z.y + ty * hw;
          const pulse = 0.6 + 0.4 * Math.sin(now * 0.015);
          ctx.strokeStyle = `rgba(98, 228, 255, ${0.42 * pulse})`;
          ctx.lineWidth = 26;
          ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
          ctx.strokeStyle = '#e0fbff';
          ctx.lineWidth = 6;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        } else if (z.kind === 'jinx_trap') {
          const armed = true;
          const pulse = 0.5 + 0.5 * Math.sin(now * 0.014);
          ctx.fillStyle = armed ? `rgba(255, 68, 130, ${0.22 + pulse * 0.2})` : 'rgba(180, 180, 180, 0.22)';
          ctx.strokeStyle = armed ? '#ff4e9b' : '#cccccc';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(z.x, z.y, z.radius * 0.75, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#ffe96e';
          ctx.beginPath(); ctx.arc(z.x, z.y, 7, 0, Math.PI * 2); ctx.fill();
        } else if (z.kind === 'thresh_lantern') {
          const pulse = 0.5 + 0.5 * Math.sin(now * 0.01);
          const g = ctx.createRadialGradient(z.x, z.y, 4, z.x, z.y, z.radius * 0.75);
          g.addColorStop(0, 'rgba(150, 255, 220, 0.85)');
          g.addColorStop(0.4, 'rgba(46, 245, 168, 0.3)');
          g.addColorStop(1, 'rgba(46, 245, 168, 0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(z.x, z.y, z.radius * 0.75, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#2ef5a8';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(z.x, z.y, 20 + pulse * 6, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = '#e8fff6';
          ctx.beginPath(); ctx.arc(z.x, z.y, 9, 0, Math.PI * 2); ctx.fill();
          if (z.team === myTeam) {
            ctx.fillStyle = '#d8fff0';
            ctx.font = '800 11px system-ui';
            ctx.textAlign = 'center';
            ctx.fillText('RMB', z.x, z.y - 30);
          }
        } else if (z.kind === 'scuttler_shrine') {
          const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
          ctx.fillStyle = z.team === 'blue' ? `rgba(70, 200, 255, ${0.14 + pulse * 0.1})` : `rgba(255, 110, 95, ${0.14 + pulse * 0.1})`;
          ctx.strokeStyle = z.team === 'blue' ? '#5ed2ff' : '#ff7b6b';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([12, 8]);
          ctx.beginPath(); ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.setLineDash([]);
        } else if (z.kind === 'thresh_wall') {
          const hw = z.halfWidth ?? 120;
          const tx = z.dirX ?? 1;
          const ty = z.dirY ?? 0;
          ctx.strokeStyle = 'rgba(46, 245, 168, 0.7)';
          ctx.lineWidth = 14;
          ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(z.x - tx * hw, z.y - ty * hw); ctx.lineTo(z.x + tx * hw, z.y + ty * hw); ctx.stroke();
          ctx.strokeStyle = '#c8ffe8';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.moveTo(z.x - tx * hw, z.y - ty * hw); ctx.lineTo(z.x + tx * hw, z.y + ty * hw); ctx.stroke();
        }
        ctx.restore();
      }

      // Ground-layer VFX (shockwaves, dash ribbons, ground detonations)
      this.vfx.renderUnder(ctx);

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

      // 6. Stealth & Control Wards
      for (const w of snap.wards) {
        ctx.save();
        if (w.isControl) {
          ctx.fillStyle = 'rgba(255, 78, 178, 0.24)';
          ctx.beginPath(); ctx.arc(w.x, w.y, 28, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ff4eb8';
          ctx.strokeStyle = '#fff0f8';
          ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(w.x, w.y, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else {
          ctx.fillStyle = 'rgba(255, 232, 118, 0.25)';
          ctx.beginPath(); ctx.arc(w.x, w.y, 22, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffe978';
          ctx.strokeStyle = '#1b2620';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(w.x, w.y, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      }

      // 6b. Thresh Souls
      if (snap.souls?.length) {
        for (const sl of snap.souls) {
          const bob = Math.sin(now * 0.008 + sl.id) * 4;
          ctx.save();
          const g = ctx.createRadialGradient(sl.x, sl.y + bob, 2, sl.x, sl.y + bob, 20);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.45, '#2ef5a8');
          g.addColorStop(1, 'rgba(46, 245, 168, 0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(sl.x, sl.y + bob, 20, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }

      // 7. Detailed Top-Down Jungle Monsters
      for (const mo of snap.monsters) {
        if (!mo.alive) continue;
        this.drawMonster(ctx, mo, now);
      }

      // 8. Distinct Top-Down Minions (Melee shield+sword, Caster hooded mage+orb, Cannon siege carriage, Super juggernaut)
      for (const m of snap.minions) {
        if (!m.alive) continue;
        const p = resolvePos('minion', m.id, m.x, m.y);
        const hasBaron = m.team === 'blue' ? snap.blueBaronTicks > 0 : snap.redBaronTicks > 0;
        this.drawMinion(ctx, m, p.x, p.y, hasBaron, now);
      }

      // 9. Ground click markers
      input.markers = input.markers.filter((m) => now - m.at < 420);
      for (const m of input.markers) {
        const t = (now - m.at) / 420;
        ctx.strokeStyle = m.kind === 'attack' ? `rgba(245,80,80,${1 - t})` : `rgba(80,235,140,${1 - t})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(m.x, m.y, 10 + t * 26, 0, Math.PI * 2); ctx.stroke();
      }

      // 10. Auto-attack range ring on A-move + directional ability indicator
      if (input.attackMoveArmed && me && me.alive) {
        const aaRange =
          CHAMPION_SPECS[me.champion].attackRange +
          (me.champion === 'jinx' && me.jinxFishbones ? JINX_FISHBONES_RANGE_BONUS : 0) +
          (me.champion === 'garen' && me.garenQActive ? EMPOWERED_MELEE_RANGE_BONUS : 0) +
          (me.rfcReady ? RFC_RANGE_BONUS : 0);
        ctx.save();
        ctx.fillStyle = 'rgba(110, 224, 255, 0.06)';
        ctx.strokeStyle = 'rgba(130, 232, 255, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(me.x, me.y, aaRange, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      if (input.indicatorAbility && me && me.alive) {
        this.drawAbilityIndicator(ctx, me, input);
      }

      // 10b. Hover & Selection rings
      if (input.selectedTargetId !== null || input.hoveredUnitId !== null) {
        const drawRing = (uid: number | null, color: string, dashed: boolean) => {
          if (uid === null) return;
          const u =
            snap.champions.find((c) => c.id === uid && c.alive) ??
            snap.monsters.find((m) => m.id === uid && m.alive) ??
            snap.structures.find((s) => s.id === uid && s.alive) ??
            snap.minions.find((m) => m.id === uid && m.alive);
          if (!u) return;
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 3;
          if (dashed) ctx.setLineDash([8, 6]);
          ctx.beginPath(); ctx.arc(u.x, u.y, u.radius + 9, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        };
        drawRing(input.selectedTargetId, '#f0d38c', true);
        if (input.hoveredUnitId !== input.selectedTargetId) {
          drawRing(input.hoveredUnitId, 'rgba(255, 92, 92, 0.85)', false);
        }
      }

      // 11. Champions (real circular avatar portraits + active buffs & debuffs)
      for (const c of snap.champions) {
        if (!c.alive) continue;
        const p = resolvePos('champion', c.id, c.x, c.y);
        this.drawChampion(ctx, c, p.x, p.y, myTeam, now, mySlot !== undefined && c.slot === mySlot);
      }

      // 12. Enhanced Projectiles + trailing sparks
      for (const p of snap.projectiles) {
        this.drawProjectile(ctx, p, now);
      }

      // 13. Over-unit VFX (giant Garen sword, Lux Final Spark beam, slash arcs, bursts, particles)
      this.vfx.renderOver(ctx);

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

      // 15. Smart Pings (4 distinct styles & symbols)
      for (const pg of snap.pings) {
        const pulse = (now * 0.004) % 1;
        const pCol =
          pg.kind === 'danger' ? '#ff5555' :
          pg.kind === 'missing' ? '#ffd859' :
          pg.kind === 'omw' ? '#5ed2ff' :
          '#4fe08f';
        const pGlyph =
          pg.kind === 'danger' ? '!' :
          pg.kind === 'missing' ? '?' :
          pg.kind === 'omw' ? '→' :
          '⚑';
        ctx.save();
        ctx.globalAlpha = 0.95 - pulse * 0.55;
        ctx.strokeStyle = pCol;
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(pg.x, pg.y, 18 + pulse * 58, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 0.92;
        ctx.fillStyle = 'rgba(8,16,24,0.85)';
        ctx.strokeStyle = pCol;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(pg.x, pg.y, 16, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = pCol;
        ctx.font = '900 18px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pGlyph, pg.x, pg.y + 1);
        ctx.restore();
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
    if (snap) {
      const me = snap.champions.find((c) => c.slot === mySlot);
      // Low-HP pulsing crimson vignette
      if (me && me.alive && me.hp / me.maxHp < 0.22) {
        const pulse = 0.2 + 0.14 * Math.sin(now * 0.008);
        const vg = ctx.createRadialGradient(
          camera.cssWidth / 2,
          camera.cssHeight / 2,
          Math.min(camera.cssWidth, camera.cssHeight) * 0.34,
          camera.cssWidth / 2,
          camera.cssHeight / 2,
          Math.max(camera.cssWidth, camera.cssHeight) * 0.65
        );
        vg.addColorStop(0, 'rgba(220, 20, 20, 0)');
        vg.addColorStop(1, `rgba(200, 20, 20, ${pulse})`);
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, camera.cssWidth, camera.cssHeight);
      }
      this.drawMinimap(ctx, camera, snap, myTeam, mySlot);
      if (me && me.alive) this.drawCastBar(ctx, camera, me, snap, now);
    }
    if (input.pingWheel?.active) this.drawPingWheel(ctx, input.pingWheel);
    ctx.restore();
  }

  private drawAbilityIndicator(ctx: CanvasRenderingContext2D, me: ChampionView, input: InputController): void {
    const ab = input.indicatorAbility!;
    const key = `${me.champion}_${ab}`;
    const isYasuoQ3 = key === 'yasuo_q' && me.yasuoQ3Ready;
    const range = isYasuoQ3 ? YASUO_Q3_RANGE : CHAMPION_SPECS[me.champion].abilities[ab].range;
    if (range <= 0) return;

    const dx = input.mouseWorldX - me.x;
    const dy = input.mouseWorldY - me.y;
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d;
    const uy = dy / d;
    const ang = Math.atan2(uy, ux);

    ctx.save();
    // Base subtle range circle
    ctx.strokeStyle = 'rgba(130, 225, 255, 0.45)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 8]);
    ctx.beginPath(); ctx.arc(me.x, me.y, Math.min(range, 1600), 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);

    const linearHalfWidths: Record<string, number> = {
      lee_sin_q: 24,
      ahri_q: 36,
      ahri_e: 26,
      ezreal_q: 24,
      ezreal_w: 30,
      ezreal_r: 72,
      lux_q: 30,
      lux_w: 40,
      lux_r: 55,
      yasuo_q: isYasuoQ3 ? YASUO_Q3_RADIUS : 42,
      jinx_w: 22,
      jinx_r: 46,
      thresh_q: 26
    };
    const aoeSkills = new Set(['lux_e', 'jinx_e', 'thresh_w']);
    const selfRings = new Set(['darius_q', 'garen_e', 'lee_sin_e', 'thresh_r']);
    const isBlink = key === 'ezreal_e' || key === 'ahri_r' || key === 'lee_sin_w';

    if (key === 'darius_e') {
      ctx.translate(me.x, me.y);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(255, 92, 92, 0.22)';
      ctx.strokeStyle = '#ff6b6b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, range, -DARIUS_E_HALF_ANGLE, DARIUS_E_HALF_ANGLE);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (key === 'thresh_e') {
      ctx.translate(me.x, me.y);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(99, 255, 190, 0.16)';
      ctx.strokeStyle = 'rgba(99, 255, 190, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.fillRect(-THRESH_E_BACK_REACH, -THRESH_E_HALF_WIDTH, THRESH_E_LENGTH, THRESH_E_HALF_WIDTH * 2);
      ctx.strokeRect(-THRESH_E_BACK_REACH, -THRESH_E_HALF_WIDTH, THRESH_E_LENGTH, THRESH_E_HALF_WIDTH * 2);
      const frontX = THRESH_E_LENGTH - THRESH_E_BACK_REACH;
      ctx.fillStyle = 'rgba(130, 255, 205, 0.72)';
      ctx.beginPath();
      ctx.moveTo(frontX, 0);
      ctx.lineTo(frontX - 38, -50);
      ctx.lineTo(frontX - 38, 50);
      ctx.closePath();
      ctx.fill();
    } else if (key === 'yasuo_w') {
      const rank = Math.max(1, me.ranks.w);
      const wallHw = 165 + rank * 25;
      ctx.translate(me.x, me.y);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(130, 216, 255, 0.28)';
      ctx.strokeStyle = '#82d8ff';
      ctx.lineWidth = 3;
      ctx.fillRect(YASUO_W_DIST - 10, -wallHw, 20, wallHw * 2);
      ctx.strokeRect(YASUO_W_DIST - 10, -wallHw, 20, wallHw * 2);
    } else if (key in linearHalfWidths) {
      const len = Math.min(range, key === 'ezreal_r' || key === 'jinx_r' || key === 'lux_r' ? 1400 : range);
      const hw = linearHalfWidths[key]!;
      ctx.translate(me.x, me.y);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(110, 224, 255, 0.16)';
      ctx.strokeStyle = 'rgba(130, 232, 255, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.fillRect(0, -hw, len, hw * 2);
      ctx.strokeRect(0, -hw, len, hw * 2);
      // Arrow head
      ctx.fillStyle = 'rgba(180, 244, 255, 0.72)';
      ctx.beginPath();
      ctx.moveTo(len, 0);
      ctx.lineTo(len - Math.min(34, hw * 1.1), -hw * 0.9);
      ctx.lineTo(len - Math.min(34, hw * 1.1), hw * 0.9);
      ctx.closePath();
      ctx.fill();
    } else if (aoeSkills.has(key)) {
      const useD = Math.min(d, range);
      const tx = me.x + ux * useD;
      const ty = me.y + uy * useD;
      if (key === 'jinx_e') {
        const px = -uy;
        const py = ux;
        ctx.fillStyle = 'rgba(255, 105, 180, 0.2)';
        ctx.strokeStyle = '#ff69b4';
        ctx.lineWidth = 2.5;
        for (const off of [-64, 0, 64]) {
          ctx.beginPath(); ctx.arc(tx + px * off, ty + py * off, 42, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      } else {
        const r = key === 'lux_e' ? 260 : 155;
        ctx.fillStyle = 'rgba(110, 224, 255, 0.18)';
        ctx.strokeStyle = '#7fe8ff';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(tx, ty, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    } else if (selfRings.has(key)) {
      ctx.fillStyle = key === 'darius_q' ? 'rgba(255, 82, 82, 0.14)' : 'rgba(110, 224, 255, 0.14)';
      ctx.strokeStyle = key === 'darius_q' ? '#ff5c5c' : '#7fe8ff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(me.x, me.y, range, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (key === 'darius_q') {
        ctx.strokeStyle = 'rgba(255, 160, 140, 0.65)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.arc(me.x, me.y, range * DARIUS_Q_OUTER_RATIO, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (isBlink) {
      const useD = Math.min(d, range);
      const aimX = me.x + ux * useD;
      const aimY = me.y + uy * useD;
      const land = resolveWallBlink(me.x, me.y, aimX, aimY, me.radius);
      ctx.strokeStyle = 'rgba(255, 228, 120, 0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(me.x, me.y); ctx.lineTo(land.x, land.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255, 232, 120, 0.25)';
      ctx.strokeStyle = '#ffe878';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(land.x, land.y, me.radius * 0.85, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  private drawCastBar(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    me: ChampionView,
    snap: RiftSnapshot,
    now: number
  ): void {
    let label = '';
    let color = '#60d7ff';
    let pct = 0;

    if (me.recalling) {
      label = 'RECALLING...';
      color = '#60d7ff';
      pct = (Math.sin(now * 0.004) + 1) * 0.5;
    } else if (me.yiMeditating) {
      label = 'MEDITATING';
      color = '#6ef2a8';
      pct = (Math.sin(now * 0.006) + 1) * 0.5;
    } else if (me.stasis) {
      label = 'STASIS';
      color = '#ffd84d';
      pct = 1;
    } else {
      const windup = snap.zones.find(
        (z) =>
          (z.kind === 'darius_q_windup' || z.kind === 'lux_r_telegraph' || z.kind === 'ezreal_r_telegraph') &&
          z.team === me.team &&
          Math.hypot(z.x - me.x, z.y - me.y) < 120
      );
      if (windup) {
        const left = Math.max(0, windup.expiresTick - snap.tick);
        const total = windup.kind === 'darius_q_windup' ? 22 : windup.kind === 'lux_r_telegraph' ? 24 : 20;
        label = windup.kind === 'darius_q_windup' ? 'DECIMATE' : windup.kind === 'lux_r_telegraph' ? 'FINAL SPARK' : 'TRUESHOT BARRAGE';
        color = windup.kind === 'darius_q_windup' ? '#ff5555' : '#ffe066';
        pct = Math.max(0, Math.min(1, 1 - left / total));
      }
    }

    if (!label) return;
    const w = 240;
    const h = 16;
    const x = camera.cssWidth / 2 - w / 2;
    const y = camera.cssHeight - 178;

    ctx.save();
    ctx.fillStyle = 'rgba(6, 12, 20, 0.88)';
    ctx.strokeStyle = 'rgba(200, 170, 110, 0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.roundRect(x + 2, y + 2, (w - 4) * pct, h - 4, 3); ctx.fill();
    ctx.fillStyle = '#fff9e6';
    ctx.font = '800 10px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 0.5);
    ctx.restore();
  }

  private drawPingWheel(
    ctx: CanvasRenderingContext2D,
    pw: NonNullable<InputController['pingWheel']>
  ): void {
    const items = [
      { kind: 'danger', label: 'DANGER', glyph: '!', color: '#ff5c5c', ang: -Math.PI / 2 },
      { kind: 'omw', label: 'ON MY WAY', glyph: '→', color: '#5ed2ff', ang: 0 },
      { kind: 'assist', label: 'ASSIST', glyph: '⚑', color: '#4fe08f', ang: Math.PI / 2 },
      { kind: 'missing', label: 'MISSING', glyph: '?', color: '#ffd859', ang: Math.PI }
    ] as const;

    ctx.save();
    ctx.translate(pw.screenX, pw.screenY);
    ctx.fillStyle = 'rgba(7, 15, 24, 0.78)';
    ctx.strokeStyle = 'rgba(200, 170, 110, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 74, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    for (const it of items) {
      const selected = pw.selected === it.kind;
      const sx = Math.cos(it.ang) * 46;
      const sy = Math.sin(it.ang) * 46;
      ctx.fillStyle = selected ? it.color : 'rgba(255,255,255,0.08)';
      ctx.strokeStyle = selected ? '#ffffff' : it.color;
      ctx.lineWidth = selected ? 2.5 : 1.5;
      ctx.beginPath(); ctx.arc(sx, sy, selected ? 21 : 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = selected ? '#0a121a' : it.color;
      ctx.font = `900 ${selected ? 18 : 15}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.glyph, sx, sy + 1);
    }

    const active = items.find((i) => i.kind === pw.selected)!;
    ctx.fillStyle = active.color;
    ctx.font = '800 10px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(active.label, 0, 0);
    ctx.restore();
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, p: ProjectileView, now: number): void {
    const ang = Math.atan2(p.dirY, p.dirX);
    ctx.save();

    if (p.kind === 'ezreal_r') {
      // Massive sweeping golden Trueshot Barrage crescent wave
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.shadowColor = '#ffd84d';
      ctx.shadowBlur = 22;
      const tail = ctx.createLinearGradient(-150, 0, 20, 0);
      tail.addColorStop(0, 'rgba(255, 210, 70, 0)');
      tail.addColorStop(1, 'rgba(255, 232, 120, 0.72)');
      ctx.fillStyle = tail;
      ctx.beginPath(); ctx.ellipse(-55, 0, 88, p.radius * 0.9, 0, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = 'rgba(255, 224, 92, 0.92)';
      ctx.beginPath(); ctx.arc(0, 0, p.radius, -Math.PI * 0.56, Math.PI * 0.56); ctx.quadraticCurveTo(p.radius * 0.25, 0, 0, -p.radius * 0.98); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(8, 0, p.radius * 0.72, -Math.PI * 0.48, Math.PI * 0.48); ctx.quadraticCurveTo(p.radius * 0.28, 0, 8, -p.radius * 0.7); ctx.closePath(); ctx.fill();
      if (Math.random() < 0.75) this.vfx.spawnOrbTrail(p.x, p.y, '#ffe478', 8);
    } else if (p.kind === 'ahri_q') {
      // Cyan outbound / Fiery white-gold true-damage return!
      const isRet = Boolean(p.returning);
      const outer = isRet ? 'rgba(255, 214, 92, 0.45)' : 'rgba(92, 224, 255, 0.45)';
      const mid = isRet ? '#ffea80' : '#6de8ff';
      const grad = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, 34);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.55, mid);
      grad.addColorStop(1, outer.replace('0.45', '0'));
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(p.x, p.y, 34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = mid;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      this.vfx.spawnOrbTrail(p.x, p.y, mid, 6);
    } else if (p.kind === 'ahri_e') {
      // Glowing pink Charm heart projectile
      ctx.translate(p.x, p.y);
      ctx.rotate(ang + Math.PI / 2);
      ctx.shadowColor = '#ff5cb8';
      ctx.shadowBlur = 16;
      drawHeart(ctx, 0, 0, 17, '#ff6ec2', '#ffd6ef');
      this.vfx.spawnOrbTrail(p.x, p.y, '#ff88ce', 5);
    } else if (p.kind === 'lee_q') {
      // Crisp cyan sonic wave crescent
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.shadowColor = '#5ce8ff';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#6ce8ff';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(-6, 0, 22, -1.05, 1.05); ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(-2, 0, 16, -0.85, 0.85); ctx.stroke();
      this.vfx.spawnOrbTrail(p.x, p.y, '#6ce8ff', 4.5);
    } else if (p.kind === 'ezreal_q') {
      // Sleek cyan-gold Mystic Shot spear bolt
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.shadowColor = '#7cf5ff';
      ctx.shadowBlur = 14;
      const g = ctx.createLinearGradient(-46, 0, 18, 0);
      g.addColorStop(0, 'rgba(110, 232, 255, 0)');
      g.addColorStop(1, '#fff3a0');
      ctx.strokeStyle = g;
      ctx.lineWidth = 11;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-46, 0); ctx.lineTo(14, 0); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(24, 0);
      ctx.lineTo(-8, -9);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === 'ezreal_w') {
      // Spinning golden-cyan Essence Flux ring
      ctx.translate(p.x, p.y);
      ctx.rotate(now * 0.015);
      ctx.shadowColor = '#ffdf6b';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#7ef2ff';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 10]);
      ctx.beginPath(); ctx.arc(0, 0, 24, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    } else if (p.kind === 'lux_q') {
      // Twin-helix luminous Light Binding sphere
      ctx.translate(p.x, p.y);
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.5, '#fff09c');
      grad.addColorStop(1, 'rgba(117, 200, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(0, 0, 28, 0, Math.PI * 2); ctx.fill();
      ctx.rotate(now * 0.018);
      ctx.strokeStyle = '#8ad6ff';
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.ellipse(0, 0, 22, 9, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.rotate(Math.PI / 2);
      ctx.strokeStyle = '#fff5b0';
      ctx.beginPath(); ctx.ellipse(0, 0, 22, 9, 0, 0, Math.PI * 2); ctx.stroke();
      this.vfx.spawnOrbTrail(p.x, p.y, '#fff29c', 5);
    } else if (p.kind === 'lux_w') {
      // Rapidly spinning prismatic wand
      ctx.translate(p.x, p.y);
      ctx.rotate(now * 0.028);
      ctx.shadowColor = '#fff0a0';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = 'rgba(255, 246, 176, 0.55)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, 24, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fff9d6';
      ctx.strokeStyle = '#8fd8ff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(-24, -5, 48, 10, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
    } else if (p.kind === 'yasuo_q3') {
      // Spinning cyan-white tornado
      ctx.translate(p.x, p.y);
      ctx.rotate(now * 0.025);
      ctx.shadowColor = '#8ceeff';
      ctx.shadowBlur = 18;
      ctx.strokeStyle = 'rgba(155, 240, 255, 0.85)';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(0, 0, p.radius, 0, Math.PI * 1.5); ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, p.radius * 0.65, Math.PI * 0.5, Math.PI * 2); ctx.stroke();
      this.vfx.spawnOrbTrail(p.x, p.y, '#c4f5ff', 6);
    } else if (p.kind === 'jinx_w') {
      // High-velocity neon Zap! laser bolt
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.shadowColor = '#ff4eb8';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#ff4eb8';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-42, 0); ctx.lineTo(18, 0); ctx.stroke();
      ctx.strokeStyle = '#d4ffff';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(-30, 0); ctx.lineTo(22, 0); ctx.stroke();
    } else if (p.kind === 'jinx_r') {
      // Super Mega Death Rocket!
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.shadowColor = '#ff4eb8';
      ctx.shadowBlur = 22;
      ctx.fillStyle = '#4ef2ff';
      ctx.beginPath(); ctx.ellipse(-36, 0, 32, 12, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff4eb8';
      ctx.strokeStyle = '#fff59c';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(34, 0); ctx.lineTo(-14, -18); ctx.lineTo(-22, 0); ctx.lineTo(-14, 18); ctx.closePath(); ctx.fill(); ctx.stroke();
      this.vfx.spawnOrbTrail(p.x - p.dirX * 30, p.y - p.dirY * 30, '#ff4eb8', 8);
    } else if (p.kind === 'thresh_q') {
      // Spectral emerald chain & sickle hook
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.shadowColor = '#2ef5a8';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#2ef5a8';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(0, 0, 18, -1.6, 1.6); ctx.stroke();
      ctx.fillStyle = '#d8fff0';
      ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(2, -10); ctx.lineTo(6, 0); ctx.lineTo(2, 10); ctx.closePath(); ctx.fill();
      this.vfx.spawnOrbTrail(p.x, p.y, '#2ef5a8', 4.5);
    } else if (p.kind === 'minion_bolt') {
      const col = p.team === 'blue' ? '#6be2ff' : '#ff7b5c';
      const core = p.team === 'blue' ? '#e8fbff' : '#fff0c2';
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(2, 0); ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(0, 0, p.radius + 1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.arc(1, 0, p.radius * 0.55, 0, Math.PI * 2); ctx.fill();
    } else {
      const col = p.kind === 'turret_bolt' ? '#ffd06b' : p.team === 'blue' ? '#9fd4ff' : '#ffaca3';
      ctx.shadowColor = col;
      ctx.shadowBlur = 8;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radius * 0.45, 0, Math.PI * 2); ctx.fill();
    }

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
      if (getTerrainAtWorld(x, y) !== TERRAIN_RIVER || getTerrainAtWorld(x+28, y+12) !== TERRAIN_RIVER) continue;
      ctx.ellipse(x, y, 24, 6, 0.15, 0.2, 2.9);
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
      const sway = Math.sin(now * 0.0024 + b.id * 1.1) * 4;
      ctx.fillStyle = '#153e32db';
      ctx.beginPath(); ctx.roundRect(r.x1, r.y1, w, h, 20); ctx.fill();
      // Clustered reeds stay within a few pixels of the concealment boundary.
      for (let j = 0; j < h - 6; j += 10) {
        for (let i = 6; i < w - 4; i += 8) {
          const phase = i * 17 + j * 23 + b.id;
          const x = r.x1 + i + 4 * Math.sin(phase);
          const y = r.y1 + j + 10 + 3 * Math.cos(phase);
          const height = 26 + 9 * Math.sin(phase * 3.7);
          const bend = sway + Math.sin(phase * 0.72) * 14;
          ctx.fillStyle = Math.cos(phase) < 0 ? '#3f8044' : '#265d39';
          ctx.beginPath();
          ctx.moveTo(x-7,y+2);
          ctx.quadraticCurveTo(x-8,y-13,x+bend,y-height);
          ctx.lineTo(x+1,y-10);
          ctx.lineTo(x+9+bend,y-height*0.83);
          ctx.lineTo(x+5,y+2);
          ctx.fill();
          ctx.fillStyle = Math.sin(phase) > 0 ? '#98bf53' : '#74a449';
          ctx.beginPath();
          ctx.moveTo(x-5,y-9);
          ctx.lineTo(x+bend,y-height);
          ctx.lineTo(x-1,y-11);
          ctx.fill();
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

      // A cut crystal, with a metal cap on protected structures.
      this.drawCrystal(ctx, 19, isBlue, s.invulnerable, now);
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(s.x, s.y);
      const radius = s.radius;
      const nexus = s.structureKind === 'nexus';
      const aura = ctx.createRadialGradient(0, 0, 20, 0, 0, radius + 50);
      aura.addColorStop(0, isBlue ? '#60d7ffcc' : '#ff6048cc');
      aura.addColorStop(1, '#16223100');
      ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(0,0,radius+50,0,2*Math.PI); ctx.fill();
      ctx.fillStyle = isBlue ? '#253d4f' : '#382529';
      ctx.strokeStyle = isBlue ? '#cbad73' : '#bd7154';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(0,0,radius,0,2*Math.PI); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0,0,radius-10,0,2*Math.PI); ctx.stroke();
      for (let i=0; i<8; i++) {
        ctx.rotate(Math.PI/4);
        ctx.fillStyle = '#dbc18e';
        ctx.beginPath();
        ctx.moveTo(0,radius+9); ctx.lineTo(-9,radius); ctx.lineTo(0,radius-16); ctx.lineTo(9,radius);
        ctx.fill();
      }
      this.drawCrystal(ctx, nexus ? 39 : 24, isBlue, s.invulnerable, now);
      ctx.restore();
    }

    this.drawBar(ctx, s.x, s.y - s.radius - 16, 86, 8, s.hp, s.maxHp, 0, col, s.structureKind === 'turret' ? s.plates : 0);
  }

  private drawCrystal(ctx: CanvasRenderingContext2D, size: number, blue: boolean, protectedCore: boolean, now: number): void {
    ctx.save();
    ctx.translate(0, -size*0.14 + Math.sin(now*0.003)*2);
    ctx.scale(size,size);
    const facet = (color: string, x: number, y: number, x2: number, y2: number) => {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x2,y2); ctx.lineTo(-0.18,-0.21); ctx.fill();
    };
    ctx.shadowBlur = 14;
    ctx.shadowColor = blue ? '#31ccff' : '#ff4126';
    facet(blue ? '#b4ffff' : '#ffe7b0',0,-1.45,-0.91,0);
    facet(blue ? '#43e9ff' : '#ff8969',0,-1.45,0.91,0);
    facet(blue ? '#178de2' : '#e03a25',-0.91,0,0,1.23);
    facet(blue ? '#2959a1' : '#931b35',0.91,0,0,1.23);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = protectedCore ? '#f7d89c' : '#ffffff88';
    ctx.lineWidth = protectedCore ? 0.1 : 0.04;
    ctx.beginPath(); ctx.moveTo(0,-1.45); ctx.lineTo(-0.91,0); ctx.lineTo(0,1.23); ctx.lineTo(0.91,0); ctx.closePath(); ctx.stroke();
    ctx.restore();
  }

  private drawMonster(ctx: CanvasRenderingContext2D, mo: MonsterView, now: number): void {
    ctx.save();
    ctx.translate(mo.x, mo.y);

    if (mo.campKind === 'dragon') {
      const flap = Math.sin(now * 0.005) * 14;
      const elder = Boolean(mo.isElder);
      // Swept drake wings
      ctx.fillStyle = elder ? '#fff2c2' : '#a85d22';
      ctx.strokeStyle = elder ? '#ff8e32' : '#331708';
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
      ctx.fillStyle = elder ? '#ffcb47' : '#f0a63a';
      ctx.beginPath(); ctx.arc(0, 0, 32, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath(); ctx.arc(0, 8, 11, 0, Math.PI * 2); ctx.fill();
    } else if (mo.campKind === 'herald') {
      const bob = Math.sin(now * 0.004) * 4;
      ctx.fillStyle = 'rgba(160, 96, 255, 0.28)';
      ctx.beginPath(); ctx.arc(0, 0, mo.radius + 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#48246b';
      ctx.strokeStyle = '#c48eff';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, bob, mo.radius * 0.78, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e89eff';
      ctx.beginPath(); ctx.ellipse(0, -4 + bob, 14, 9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1d0829';
      ctx.beginPath(); ctx.arc(0, -4 + bob, 4, 0, Math.PI * 2); ctx.fill();
    } else if (mo.campKind === 'gromp') {
      ctx.fillStyle = '#3b4a5e';
      ctx.strokeStyle = '#9ef266';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(0, 0, mo.radius * 0.9, mo.radius * 0.75, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#c6ff6b';
      ctx.beginPath(); ctx.arc(-10, -8, 5, 0, Math.PI * 2); ctx.arc(10, -8, 5, 0, Math.PI * 2); ctx.fill();
    } else if (mo.campKind === 'krugs') {
      for (const off of [{ x: -15, y: 12, r: 12 }, { x: 14, y: 8, r: 14 }, { x: 0, y: -6, r: 19 }]) {
        ctx.fillStyle = '#8b7355';
        ctx.strokeStyle = '#2d2318';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(off.x, off.y, off.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    } else if (mo.campKind === 'scuttler') {
      const bob = Math.sin(now * 0.008) * 3;
      ctx.fillStyle = '#2c8a7a';
      ctx.strokeStyle = '#8cffd8';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(0, bob, 20, 14, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#d4fff0';
      ctx.beginPath(); ctx.arc(-6, -4 + bob, 3, 0, Math.PI * 2); ctx.arc(6, -4 + bob, 3, 0, Math.PI * 2); ctx.fill();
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

  private drawMinion(
    ctx: CanvasRenderingContext2D,
    m: MinionView,
    px: number,
    py: number,
    hasBaron: boolean,
    now: number
  ): void {
    const isBlue = m.team === 'blue';
    const col = isBlue ? BLUE : RED;
    const dark = isBlue ? '#1b4775' : '#732320';
    const trim = isBlue ? '#b8e4ff' : '#ffd2a6';
    const r = m.radius;
    const ang = Math.atan2(m.facingY || (isBlue ? -1 : 1), m.facingX || (isBlue ? 1 : -1));

    ctx.save();
    ctx.translate(px, py);

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath(); ctx.arc(3, 4, r + 1, 0, Math.PI * 2); ctx.fill();

    // Baron-buffed purple aura
    if (hasBaron) {
      ctx.strokeStyle = 'rgba(196, 118, 255, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, r + 6, 0, Math.PI * 2); ctx.stroke();
    }

    ctx.rotate(ang);

    if (m.minionKind === 'melee') {
      // Armored Melee Footman: broad shoulder plate + front curved metal shield + side sword blade
      // Sword blade extending on right flank
      ctx.fillStyle = '#dfe9f2';
      ctx.strokeStyle = '#182430';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(2, r * 0.65);
      ctx.lineTo(r + 12, r * 0.55);
      ctx.lineTo(r + 16, r * 0.78);
      ctx.lineTo(r + 11, r * 1.0);
      ctx.lineTo(2, r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Armored torso & pauldrons (rounded square feel)
      ctx.fillStyle = dark;
      ctx.strokeStyle = '#091119';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-r * 0.85, -r * 0.92, r * 1.6, r * 1.84, 7);
      ctx.fill();
      ctx.stroke();

      // Helmet dome with center crest
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(-1, 0, r * 0.66, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = trim;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-r * 0.45, 0); ctx.lineTo(r * 0.4, 0); ctx.stroke();

      // Curved metallic Tower Shield held in front
      ctx.fillStyle = '#c8d6e2';
      ctx.strokeStyle = '#0d1722';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r * 0.28, -2, r * 0.88, -0.95, 0.78);
      ctx.arc(r * 0.08, -2, r * 0.64, 0.78, -0.95, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Shield team emblem stripe
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(r * 0.2, -2, r * 0.76, -0.55, 0.42);
      ctx.stroke();
    } else if (m.minionKind === 'caster') {
      // Hooded Ranged Caster Mage: triangular wizard cloak + pointed hood + glowing magic staff orb
      const pulse = 0.75 + 0.25 * Math.sin(now * 0.012 + m.id);
      // Wizard robes (distinct pointed diamond/triangle silhouette!)
      ctx.fillStyle = dark;
      ctx.strokeStyle = '#091119';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(r * 0.85, 0);
      ctx.lineTo(-r * 0.95, -r * 0.98);
      ctx.lineTo(-r * 0.55, 0);
      ctx.lineTo(-r * 0.95, r * 0.98);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Pointed wizard hood
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(r * 0.55, 0);
      ctx.lineTo(-r * 0.6, -r * 0.58);
      ctx.lineTo(-r * 0.92, 0);
      ctx.lineTo(-r * 0.6, r * 0.58);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Arcane staff on right side
      ctx.strokeStyle = '#c9a66b';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-r * 0.45, r * 0.65);
      ctx.lineTo(r + 8, r * 0.55);
      ctx.stroke();

      // Glowing crystal orb at staff tip
      const orbCol = isBlue ? '#68eeff' : '#ff8c42';
      ctx.fillStyle = orbCol;
      ctx.shadowColor = orbCol;
      ctx.shadowBlur = 10 * pulse;
      ctx.beginPath(); ctx.arc(r + 9, r * 0.55, 4.8 * pulse, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(r + 9, r * 0.55, 2.1, 0, Math.PI * 2); ctx.fill();
    } else if (m.minionKind === 'cannon') {
      // Wheeled Siege Cannon Carriage
      // Twin wooden/iron wheels
      ctx.fillStyle = '#382a1e';
      ctx.strokeStyle = '#0c1218';
      ctx.lineWidth = 2;
      ctx.fillRect(-r * 0.55, -r - 3, r * 1.1, 6);
      ctx.strokeRect(-r * 0.55, -r - 3, r * 1.1, 6);
      ctx.fillRect(-r * 0.55, r - 3, r * 1.1, 6);
      ctx.strokeRect(-r * 0.55, r - 3, r * 1.1, 6);

      // Heavy iron chassis
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.roundRect(-r * 0.85, -r * 0.78, r * 1.65, r * 1.56, 5);
      ctx.fill();
      ctx.stroke();

      // Team armor plate
      ctx.fillStyle = col;
      ctx.fillRect(-r * 0.55, -r * 0.52, r * 1.0, r * 1.04);

      // Mounted bronze/gold cannon barrel pointing forward
      ctx.fillStyle = '#d4aa54';
      ctx.strokeStyle = '#18140d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(0, -5.5, r + 11, 11, 3);
      ctx.fill();
      ctx.stroke();
      // Muzzle ring
      ctx.fillStyle = '#231e18';
      ctx.fillRect(r + 7, -6.5, 4, 13);
    } else {
      // Super Minion: Golden-Armored Juggernaut with twin war-gauntlets
      ctx.fillStyle = '#e5b842';
      ctx.strokeStyle = '#1a1208';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.roundRect(-r * 0.9, -r * 0.95, r * 1.8, r * 1.9, 8);
      ctx.fill();
      ctx.stroke();

      // Team armored core & horned crest
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath();
      ctx.moveTo(r * 0.95, -r * 0.75); ctx.lineTo(r + 9, -r * 0.45); ctx.lineTo(r * 0.7, -r * 0.3); ctx.closePath();
      ctx.moveTo(r * 0.95, r * 0.75); ctx.lineTo(r + 9, r * 0.45); ctx.lineTo(r * 0.7, r * 0.3); ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
    const barW = m.minionKind === 'super' ? 42 : m.minionKind === 'cannon' ? 36 : m.minionKind === 'melee' ? 30 : 24;
    this.drawBar(ctx, px, py - r - 9, barW, 4, m.hp, m.maxHp, 0, col);
  }

  private drawChampion(
    ctx: CanvasRenderingContext2D,
    c: ChampionView,
    x: number,
    y: number,
    myTeam: Team,
    now: number,
    isSelf: boolean
  ): void {
    const spec = CHAMPION_SPECS[c.champion];
    const teamCol = c.team === 'blue' ? BLUE : RED;
    const ang = Math.atan2(c.facingY, c.facingX);
    const img = this.assets.getChampionImg(c.champion);

    ctx.save();
    ctx.translate(x, y);
    if (c.inBush) ctx.globalAlpha = 0.65;

    // Recall vertical holographic pillar & rune ring
    if (c.recalling) {
      const colGrad = ctx.createLinearGradient(-34, 0, 34, 0);
      colGrad.addColorStop(0, 'rgba(110, 224, 255, 0)');
      colGrad.addColorStop(0.5, 'rgba(130, 232, 255, 0.36)');
      colGrad.addColorStop(1, 'rgba(110, 224, 255, 0)');
      ctx.fillStyle = colGrad;
      ctx.fillRect(-34, -135, 68, 160);
      ctx.strokeStyle = '#7fe8ff';
      ctx.lineWidth = 3.5;
      ctx.setLineDash([10, 6]);
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 18 + Math.sin(now * 0.01) * 3, now * 0.004, now * 0.004 + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Active buffs (Blue / Red / Baron)
    if (c.baronBuff) {
      ctx.strokeStyle = 'rgba(196, 118, 255, 0.9)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 19, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.blueBuff) {
      ctx.strokeStyle = '#5eb8ff'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 9, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.redBuff) {
      ctx.strokeStyle = '#ff6d4a'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 14, 0, Math.PI * 2); ctx.stroke();
    }

    // Garen Q speed & blade aura
    if (c.garenQActive) {
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 5;
      ctx.shadowColor = '#ffd84d';
      ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 7, 0, Math.PI * 2); ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // Contact shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.arc(4, 7, c.radius + 1, 0, Math.PI * 2); ctx.fill();

    // Directional facing chevron outside the avatar ring (keeps face upright!)
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = isSelf ? '#f0d38c' : teamCol;
    ctx.strokeStyle = '#08121a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(c.radius + 13, 0);
    ctx.lineTo(c.radius + 2, -8);
    ctx.lineTo(c.radius + 2, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Clipped circular real champion avatar portrait
    const avatarR = c.radius - 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, avatarR, 0, Math.PI * 2);
    ctx.clip();
    if (img) {
      ctx.drawImage(img, -avatarR, -avatarR, avatarR * 2, avatarR * 2);
    } else {
      ctx.fillStyle = spec.color;
      ctx.fillRect(-avatarR, -avatarR, avatarR * 2, avatarR * 2);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 16px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.name.slice(0, 2).toUpperCase(), 0, 1);
    }
    ctx.restore();

    // Outer metallic bevel + team-colored ring
    ctx.strokeStyle = '#070f16';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(0, 0, c.radius, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = teamCol;
    ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.arc(0, 0, c.radius, 0, Math.PI * 2); ctx.stroke();
    if (isSelf) {
      ctx.strokeStyle = '#f0d38c';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 3, 0, Math.PI * 2); ctx.stroke();
    }

    // Garen W golden shield dome
    if (c.garenWActive) {
      ctx.fillStyle = 'rgba(255, 224, 102, 0.22)';
      ctx.strokeStyle = '#ffe98a';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Exhausted amber chains aura
    if (c.exhausted) {
      ctx.strokeStyle = '#e8a238';
      ctx.lineWidth = 4;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 11, now * 0.005, now * 0.005 + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Ghosting or Homeguard blue-white speed wind aura
    if (c.ghosting || c.homeguard) {
      ctx.strokeStyle = c.homeguard ? 'rgba(245, 224, 128, 0.85)' : 'rgba(126, 224, 255, 0.88)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 13, now * 0.012, now * 0.012 + Math.PI * 1.4); ctx.stroke();
    }

    // Ignite flames orbiting target
    if (c.ignited) {
      for (let i = 0; i < 3; i++) {
        const a = now * 0.012 + (i * Math.PI * 2) / 3;
        const fx = Math.cos(a) * (c.radius + 6);
        const fy = Math.sin(a) * (c.radius + 6) - Math.abs(Math.sin(now * 0.02 + i)) * 8;
        ctx.fillStyle = i % 2 === 0 ? '#ff6e2a' : '#ffd447';
        ctx.beginPath(); ctx.arc(fx, fy, 6, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Active marks ON this champion (Lee Q, Ezreal W, Lux Passive)
    if (c.markedByLeeQ) {
      const p = 0.5 + 0.5 * Math.sin(now * 0.018);
      ctx.strokeStyle = '#63e8ff';
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 12 + p * 6, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.markedByEzrealW) {
      ctx.save();
      ctx.rotate(now * 0.008);
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 10]);
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 15, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    if (c.markedByLuxP) {
      drawFourPointStar(ctx, 0, -c.radius - 36 + Math.sin(now * 0.01) * 4, 11 + Math.sin(now * 0.02) * 3, '#fff6b0');
    }
    if (c.stasis) {
      ctx.fillStyle = 'rgba(255, 216, 77, 0.42)';
      ctx.strokeStyle = '#fff5b8';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    if (c.bansheeReady) {
      ctx.strokeStyle = 'rgba(186, 120, 255, 0.72)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 15, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.elderBuff) {
      ctx.strokeStyle = 'rgba(255, 232, 120, 0.9)';
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 6]);
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 22, -now * 0.004, -now * 0.004 + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (c.gaReady) {
      ctx.strokeStyle = 'rgba(255, 224, 110, 0.72)';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, -c.radius - 32, 8, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.yasuoQ3Ready) {
      ctx.strokeStyle = 'rgba(158, 240, 255, 0.85)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 17, now * 0.008, now * 0.008 + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (c.jinxExcited) {
      ctx.strokeStyle = '#ff4eb8';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 16, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.dariusMight) {
      ctx.strokeStyle = '#ff2a2a';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, 0, c.radius + 12, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.dariusBleed > 0) {
      for (let i = 0; i < Math.min(5, c.dariusBleed); i++) {
        ctx.fillStyle = '#ff3030';
        ctx.strokeStyle = '#2a0505';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(-20 + i * 10, -c.radius - 34, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    if (c.rooted) {
      ctx.strokeStyle = '#ffe88a';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.ellipse(0, 8, c.radius + 12, 11, 0.2, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 8, c.radius + 12, 11, -0.2, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.charmed) {
      drawHeart(ctx, 0, -c.radius - 38 + Math.sin(now * 0.012) * 5, 11, '#ff6ec2', '#ffd6ef');
    }
    ctx.restore();

    const barCol = c.team === myTeam ? '#3cd07d' : '#eb5e55';
    this.drawBar(ctx, x, y - c.radius - 19, 74, 9, c.hp, c.maxHp, c.shield, barCol, 0, true);
    ctx.fillStyle = '#0c1520';
    ctx.fillRect(x - 50, y - c.radius - 21, 16, 13);
    ctx.fillStyle = '#f0d38c';
    ctx.font = 'bold 10px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(String(c.level), x - 42, y - c.radius - 11);

    const cc = c.airborne ? 'AIRBORNE' : c.stunned ? 'STUN' : c.charmed ? 'CHARM' : c.rooted ? 'ROOT' : c.silenced ? 'SILENCE' : '';
    if (cc) {
      ctx.fillStyle = '#fff0a0';
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(cc, x, y - c.radius - 25);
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

  private drawBar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    y: number,
    w: number,
    h: number,
    hp: number,
    maxHp: number,
    shield: number,
    col: string,
    plates = 0,
    segmented = false
  ): void {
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
    // Authentic LoL 100 / 1000 HP tick marks on champion health bars
    if (segmented && total >= 200) {
      const step = total > 4000 ? 250 : 100;
      for (let v = step; v < total; v += step) {
        const tx = x + (v / total) * w;
        const major = v % 1000 === 0;
        ctx.fillStyle = major ? 'rgba(0,0,0,0.92)' : 'rgba(0,0,0,0.48)';
        ctx.fillRect(tx - (major ? 1 : 0.5), y, major ? 2 : 1, major ? h : h * 0.6);
      }
    }
    // Outer turret 5 golden plating notches
    if (plates && plates > 0) {
      for (let i = 1; i <= 4; i++) {
        const px = x + (i / 5) * w;
        ctx.fillStyle = '#ffd24d';
        ctx.fillRect(px - 1, y - 1, 2, h + 2);
      }
    }
  }

  private drawMinimap(ctx: CanvasRenderingContext2D, camera: Camera, snap: RiftSnapshot, myTeam: Team, mySlot?: number): void {
    const mm = camera.getMinimapRect();
    const s = mm.size / WORLD_SIZE;

    ctx.save();
    // Blit pre-rendered high-detail minimap
    ctx.drawImage(this.minimapArt.naturalWidth ? this.minimapArt : this.minimapBase, mm.x, mm.y, mm.size, mm.size);
    if (this.minimapArt.naturalWidth) {
      ctx.fillStyle = '#3b743f';
      for (const { rect } of RIFT_BUSHES) {
        ctx.fillRect(mm.x + rect.x1*s, mm.y + rect.y1*s, (rect.x2-rect.x1)*s, (rect.y2-rect.y1)*s);
      }
    }
    // Overlay soft Fog of War on minimap
    ctx.drawImage(this.fowCanvas, mm.x, mm.y, mm.size, mm.size);
    ctx.strokeStyle = 'rgba(200,170,110,0.75)';
    ctx.lineWidth = 2;
    ctx.strokeRect(mm.x, mm.y, mm.size, mm.size);

    for (const [p, tint] of [[BARON_PIT, '#cc96ff'], [DRAGON_PIT, '#ffbb47']] as const) {
      const x = mm.x + p.x * s, y = mm.y + p.y * s;
      ctx.fillStyle = tint; ctx.strokeStyle = '#08121a'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x,y-5); ctx.lineTo(x+4,y); ctx.lineTo(x,y+5); ctx.lineTo(x-4,y); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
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
    for (const ward of snap.wards) {
      ctx.fillStyle = '#75ffbb';
      ctx.beginPath(); ctx.arc(mm.x + ward.x*s, mm.y + ward.y*s, 2.5, 0, Math.PI*2); ctx.fill();
    }
    for (const c of snap.champions) {
      if (!c.alive) continue;
      const mx = mm.x + c.x * s;
      const my = mm.y + c.y * s;
      const r = 7.5;
      const img = this.assets.getChampionImg(c.champion);
      ctx.save();
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.clip();
      if (img) {
        ctx.drawImage(img, mx - r, my - r, r * 2, r * 2);
      } else {
        ctx.fillStyle = CHAMPION_SPECS[c.champion].color;
        ctx.fillRect(mx - r, my - r, r * 2, r * 2);
      }
      ctx.restore();
      ctx.strokeStyle = mySlot !== undefined && c.slot === mySlot ? '#ffffff' : c.team === 'blue' ? BLUE : RED;
      ctx.lineWidth = mySlot !== undefined && c.slot === mySlot ? 2.2 : 1.7;
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = '#f0d38c';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(mm.x + camera.worldLeft * s, mm.y + camera.worldTop * s, camera.viewWidth * s, camera.viewHeight * s);
    for (const ping of snap.pings) {
      const x = mm.x + ping.x * s, y = mm.y + ping.y * s;
      ctx.strokeStyle =
        ping.kind === 'danger' ? '#ff695c' :
        ping.kind === 'missing' ? '#ffd859' :
        ping.kind === 'omw' ? '#5ed2ff' :
        '#4fe08f';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 6 + (snap.tick % 24) * 0.45, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, fill: string, core: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, size * 0.65);
  ctx.bezierCurveTo(-size * 1.15, size * 0.1, -size * 1.05, -size * 0.9, 0, -size * 0.25);
  ctx.bezierCurveTo(size * 1.05, -size * 0.9, size * 1.15, size * 0.1, 0, size * 0.65);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(-size * 0.28, -size * 0.18, size * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

import {
  BRIN_Q,
  BRIN_W,
  dist,
  MIST_PATCH,
  REEFS,
  SCRAP_MAX_UPGRADES,
  SCRAP_PER_UPGRADE,
  SELA_Q,
  SELA_W,
  TIDE_LANES,
  TOWER_RANGE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type HeroView,
  type Team,
  type TeamSnapshot
} from '@glasswake/shared';
import type { Camera } from './camera.js';
import type { InputController } from './input.js';
import type { TerrainTileCache } from './tileCache.js';

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  createdAt: number;
}

export type PosResolver = (kind: 'hero' | 'minion', id: number, x: number, y: number) => { x: number; y: number };

const WEST_COLOR = '#4fb8e6';
const EAST_COLOR = '#e87a5f';

export class ArenaRenderer {
  private tileCache: TerrainTileCache;
  public floatingTexts: FloatingText[] = [];

  constructor(tileCache: TerrainTileCache) {
    this.tileCache = tileCache;
  }

  public pushFloatingText(x: number, y: number, text: string, color: string): void {
    this.floatingTexts.push({ x, y, text, color, createdAt: performance.now() });
    if (this.floatingTexts.length > 60) this.floatingTexts.shift();
  }

  public render(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    snap: TeamSnapshot | null,
    input: InputController,
    playerTeam: Team,
    resolvePos: PosResolver
  ): void {
    const now = performance.now();

    ctx.save();
    ctx.setTransform(camera.dpr, 0, 0, camera.dpr, 0, 0);

    // Letterbox background
    ctx.fillStyle = '#070f16';
    ctx.fillRect(0, 0, camera.cssWidth, camera.cssHeight);

    // Clip to 16:9 letterboxed arena viewport
    const vp = camera.viewport;
    ctx.save();
    ctx.beginPath();
    ctx.rect(vp.x, vp.y, vp.width, vp.height);
    ctx.clip();

    // Transform into world coordinates
    const scale = camera.getScale();
    ctx.translate(vp.x, vp.y);
    ctx.scale(scale, scale);
    ctx.translate(-camera.worldLeft, -camera.worldTop);

    // 1. Blit visible procedural terrain tiles from LRU cache
    const ts = this.tileCache.getTileWorldSize();
    const minTx = Math.max(0, Math.floor(camera.worldLeft / ts));
    const maxTx = Math.min(Math.floor(WORLD_WIDTH / ts), Math.floor((camera.worldLeft + camera.viewWidth) / ts));
    const minTy = Math.max(0, Math.floor(camera.worldTop / ts));
    const maxTy = Math.min(Math.floor(WORLD_HEIGHT / ts), Math.floor((camera.worldTop + camera.viewHeight) / ts));
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const tile = this.tileCache.getTile(tx, ty);
        ctx.drawImage(tile, tx * ts, ty * ts);
      }
    }

    if (snap) {
      const playerHero = snap.heroes.find((h) => h.team === playerTeam);

      // 2. Animated tide strips (readable without color: chevrons + dashed pulse)
      this.drawTideStrips(ctx, snap, now);

      // 3. Concealed sea-mist patch
      this.drawMistPatch(ctx, now);

      // 4. Dry Dock zones
      for (const z of snap.zones) {
        const col = z.team === 'west' ? WEST_COLOR : EAST_COLOR;
        ctx.save();
        ctx.fillStyle = z.team === 'west' ? 'rgba(79, 184, 230, 0.14)' : 'rgba(232, 122, 95, 0.14)';
        ctx.strokeStyle = col;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 5. Structures (threat circle, towers, engines)
      for (const s of snap.structures) {
        if (!s.alive) continue;
        const col = s.team === 'west' ? WEST_COLOR : EAST_COLOR;
        if (s.structureKind === 'tower') {
          const approaching =
            playerHero && playerHero.alive && dist(playerHero.x, playerHero.y, s.x, s.y) <= TOWER_RANGE + 260;
          if (approaching && s.team !== playerTeam) {
            const lockedOnMe = playerHero && (s.targetId === playerHero.id || s.aggroHeroId === playerHero.id);
            ctx.save();
            ctx.strokeStyle = lockedOnMe ? 'rgba(240, 75, 75, 0.95)' : 'rgba(240, 175, 85, 0.6)';
            ctx.lineWidth = lockedOnMe ? 5 : 3;
            ctx.setLineDash([18, 12]);
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.range, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            if (lockedOnMe && playerHero) {
              ctx.strokeStyle = 'rgba(255, 75, 75, 0.75)';
              ctx.lineWidth = 3;
              ctx.beginPath();
              ctx.moveTo(s.x, s.y);
              ctx.lineTo(playerHero.x, playerHero.y);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Tower body
          ctx.fillStyle = '#1f2d38';
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 6;
          ctx.stroke();
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(s.x, s.y, 16, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Engine body (octagon)
          ctx.save();
          ctx.translate(s.x, s.y);
          ctx.fillStyle = '#162430';
          ctx.strokeStyle = s.locked ? '#9eb2bd' : col;
          ctx.lineWidth = 6;
          ctx.beginPath();
          for (let i = 0; i < 8; i++) {
            const ang = (i * Math.PI) / 4 + Math.PI / 8;
            const px = Math.cos(ang) * s.radius;
            const py = Math.sin(ang) * s.radius;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = s.locked ? '#6b7f8a' : col;
          ctx.beginPath();
          ctx.arc(0, 0, 22, 0, Math.PI * 2);
          ctx.fill();
          if (s.locked) {
            // Padlock emblem
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 3;
            ctx.strokeRect(-10, -4, 20, 15);
            ctx.beginPath();
            ctx.arc(0, -4, 7, Math.PI, 0);
            ctx.stroke();
          }
          ctx.restore();
        }

        // Structure HP bar
        this.drawBar(ctx, s.x, s.y - s.radius - 18, 96, 10, s.hp, s.maxHp, 0, col);
        if (s.backdoorProtected && !s.locked) {
          ctx.fillStyle = 'rgba(228, 184, 98, 0.9)';
          ctx.font = 'bold 12px system-ui';
          ctx.textAlign = 'center';
          ctx.fillText('ARMORED (-80%)', s.x, s.y - s.radius - 26);
        }
      }

      // 6. Ground click markers
      input.markers = input.markers.filter((m) => now - m.createdAt < 450);
      for (const m of input.markers) {
        const t = (now - m.createdAt) / 450;
        const r = 10 + t * 28;
        ctx.save();
        ctx.strokeStyle = m.kind === 'attack' ? `rgba(240, 88, 88, ${1 - t})` : `rgba(85, 228, 145, ${1 - t})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 7. Ability indicator preview (when in Indicator cast mode)
      if (input.activeIndicator && playerHero && playerHero.alive) {
        this.drawCastIndicator(ctx, playerHero, input.activeIndicator, input.mouseWorldX, input.mouseWorldY);
      }
      if (input.attackMoveArmed && playerHero && playerHero.alive) {
        ctx.save();
        ctx.strokeStyle = 'rgba(240, 90, 90, 0.55)';
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(playerHero.x, playerHero.y, playerHero.hero === 'brin' ? 150 : 475, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 8. Minions
      for (const m of snap.minions) {
        if (!m.alive) continue;
        const pos = resolvePos('minion', m.id, m.x, m.y);
        const col = m.team === 'west' ? WEST_COLOR : EAST_COLOR;
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.fillStyle = col;
        ctx.strokeStyle = '#09141d';
        ctx.lineWidth = 3;
        if (m.minionKind === 'melee') {
          ctx.beginPath();
          ctx.arc(0, 0, m.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(m.facingX * m.radius * 1.15, m.facingY * m.radius * 1.15);
          ctx.lineTo(-m.facingY * m.radius * 0.9, m.facingX * m.radius * 0.9);
          ctx.lineTo(-m.facingX * m.radius * 0.9, -m.facingY * m.radius * 0.9);
          ctx.lineTo(m.facingY * m.radius * 0.9, -m.facingX * m.radius * 0.9);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
        this.drawBar(ctx, pos.x, pos.y - m.radius - 10, 38, 5, m.hp, m.maxHp, 0, col);
      }

      // 9. Heroes & windup telegraphs
      for (const h of snap.heroes) {
        if (!h.alive) continue;
        const pos = resolvePos('hero', h.id, h.x, h.y);
        this.drawHeroTelegraph(ctx, h, pos.x, pos.y);
        this.drawHero(ctx, h, pos.x, pos.y);
      }

      // 10. Projectiles
      for (const p of snap.projectiles) {
        const col = p.team === 'west' ? '#8ce0ff' : '#ffb098';
        ctx.save();
        ctx.fillStyle = p.isTowerShot ? '#ffd06b' : p.kind === 'probe' ? '#ffffff' : col;
        ctx.strokeStyle = p.isTowerShot ? '#ff5533' : col;
        ctx.lineWidth = p.kind === 'probe' ? 5 : 3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 11. Floating damage & scrap numbers
      this.floatingTexts = this.floatingTexts.filter((f) => now - f.createdAt < 750);
      for (const f of this.floatingTexts) {
        const t = (now - f.createdAt) / 750;
        ctx.save();
        ctx.globalAlpha = 1 - t;
        ctx.font = 'bold 18px system-ui';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#000';
        ctx.fillText(f.text, f.x + 1, f.y - t * 38 + 1);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y - t * 38);
        ctx.restore();
      }

      // 12. Engine lock tooltip on hover
      if (input.hoveredEngine && input.hoveredEngine.locked) {
        const e = input.hoveredEngine;
        const text = 'Engine Locked — Destroy opposing tower first';
        ctx.save();
        ctx.font = 'bold 14px system-ui';
        const tw = ctx.measureText(text).width + 20;
        ctx.fillStyle = 'rgba(10, 18, 26, 0.92)';
        ctx.strokeStyle = '#e4b862';
        ctx.lineWidth = 2;
        ctx.fillRect(e.x - tw / 2, e.y - e.radius - 68, tw, 30);
        ctx.strokeRect(e.x - tw / 2, e.y - e.radius - 68, tw, 30);
        ctx.fillStyle = '#f4f8fa';
        ctx.textAlign = 'center';
        ctx.fillText(text, e.x, e.y - e.radius - 48);
        ctx.restore();
      }
    }

    ctx.restore(); // end world clip

    // 13. Overview minimap (screen-space inside letterbox)
    if (snap) {
      this.drawMinimap(ctx, camera, snap, playerTeam);
    }

    ctx.restore();
  }

  private drawTideStrips(ctx: CanvasRenderingContext2D, snap: TeamSnapshot, now: number): void {
    const activeRect = TIDE_LANES[snap.activeTide];
    const nextRect = TIDE_LANES[snap.nextTide];

    // Active strip: bright cyan tint + moving chevrons (readable without color)
    ctx.save();
    ctx.fillStyle = 'rgba(72, 204, 232, 0.24)';
    ctx.fillRect(activeRect.x1, activeRect.y1, activeRect.x2 - activeRect.x1, activeRect.y2 - activeRect.y1);
    ctx.strokeStyle = '#80e5fa';
    ctx.lineWidth = 3;
    ctx.strokeRect(activeRect.x1, activeRect.y1, activeRect.x2 - activeRect.x1, activeRect.y2 - activeRect.y1);

    // Moving chevrons
    ctx.beginPath();
    ctx.rect(activeRect.x1, activeRect.y1, activeRect.x2 - activeRect.x1, activeRect.y2 - activeRect.y1);
    ctx.clip();
    const offset = ((now * 0.14) % 90) - 45;
    const midY = (activeRect.y1 + activeRect.y2) / 2;
    ctx.strokeStyle = 'rgba(210, 248, 255, 0.65)';
    ctx.lineWidth = 5;
    for (let x = activeRect.x1 - 90 + offset; x < activeRect.x2 + 90; x += 90) {
      ctx.beginPath();
      ctx.moveTo(x - 18, midY - 46);
      ctx.lineTo(x + 18, midY);
      ctx.lineTo(x - 18, midY + 46);
      ctx.stroke();
    }
    ctx.restore();

    // Upcoming strip telegraph: pulsing dashed outline 2s beforehand
    if (snap.tideTelegraph) {
      const pulse = 0.4 + 0.6 * Math.abs(Math.sin(now * 0.012));
      ctx.save();
      ctx.strokeStyle = `rgba(244, 205, 102, ${pulse})`;
      ctx.lineWidth = 4;
      ctx.setLineDash([18, 14]);
      ctx.strokeRect(nextRect.x1, nextRect.y1, nextRect.x2 - nextRect.x1, nextRect.y2 - nextRect.y1);
      ctx.restore();
    }
  }

  private drawMistPatch(ctx: CanvasRenderingContext2D, now: number): void {
    const w = MIST_PATCH.x2 - MIST_PATCH.x1;
    const h = MIST_PATCH.y2 - MIST_PATCH.y1;
    ctx.save();
    ctx.fillStyle = `rgba(170, 218, 228, ${0.22 + Math.sin(now * 0.002) * 0.05})`;
    ctx.fillRect(MIST_PATCH.x1, MIST_PATCH.y1, w, h);
    ctx.strokeStyle = 'rgba(180, 232, 240, 0.45)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 10]);
    ctx.strokeRect(MIST_PATCH.x1, MIST_PATCH.y1, w, h);
    ctx.fillStyle = 'rgba(215, 244, 250, 0.65)';
    ctx.font = 'bold 13px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('SEA MIST (CONCEALED)', (MIST_PATCH.x1 + MIST_PATCH.x2) / 2, MIST_PATCH.y1 + 22);
    ctx.restore();
  }

  private drawHeroTelegraph(ctx: CanvasRenderingContext2D, h: HeroView, x: number, y: number): void {
    if (!h.pendingCast || h.pendingCast.ability !== 'q') return;
    const c = h.pendingCast;
    const ang = Math.atan2(c.dirY, c.dirX);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    if (h.hero === 'brin') {
      // Rivet Line impact rectangle (300 x 100)
      ctx.fillStyle = 'rgba(232, 168, 86, 0.35)';
      ctx.strokeStyle = '#f6c270';
      ctx.lineWidth = 3;
      ctx.fillRect(0, -BRIN_Q.halfWidth, BRIN_Q.length, BRIN_Q.width);
      ctx.strokeRect(0, -BRIN_Q.halfWidth, BRIN_Q.length, BRIN_Q.width);
    } else {
      // Sounding aim line
      ctx.strokeStyle = 'rgba(140, 235, 255, 0.85)';
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(SELA_Q.range, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawCastIndicator(
    ctx: CanvasRenderingContext2D,
    h: HeroView,
    ability: 'q' | 'w',
    tx: number,
    ty: number
  ): void {
    const dx = tx - h.x;
    const dy = ty - h.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const ang = Math.atan2(uy, ux);

    ctx.save();
    ctx.translate(h.x, h.y);
    if (h.hero === 'brin' && ability === 'q') {
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(228, 184, 98, 0.25)';
      ctx.strokeStyle = '#f2cc77';
      ctx.lineWidth = 2;
      ctx.fillRect(0, -BRIN_Q.halfWidth, BRIN_Q.length, BRIN_Q.width);
      ctx.strokeRect(0, -BRIN_Q.halfWidth, BRIN_Q.length, BRIN_Q.width);
    } else if (h.hero === 'brin' && ability === 'w') {
      ctx.strokeStyle = '#f2cc77';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, BRIN_W.radius, 0, Math.PI * 2);
      ctx.stroke();
    } else if (h.hero === 'sela' && ability === 'q') {
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(120, 225, 255, 0.2)';
      ctx.strokeStyle = '#80e5fa';
      ctx.lineWidth = 2;
      ctx.fillRect(0, -SELA_Q.radius, SELA_Q.range, SELA_Q.radius * 2);
      ctx.strokeRect(0, -SELA_Q.radius, SELA_Q.range, SELA_Q.radius * 2);
    } else if (h.hero === 'sela' && ability === 'w') {
      ctx.rotate(ang);
      ctx.strokeStyle = '#80e5fa';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(SELA_W.maxDist, 0);
      ctx.stroke();
      ctx.fillStyle = 'rgba(128, 229, 250, 0.45)';
      ctx.beginPath();
      ctx.arc(SELA_W.maxDist, 0, h.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawHero(ctx: CanvasRenderingContext2D, h: HeroView, x: number, y: number): void {
    const col = h.team === 'west' ? WEST_COLOR : EAST_COLOR;
    const ang = Math.atan2(h.facingY, h.facingX);

    ctx.save();
    ctx.translate(x, y);
    if (h.concealed) ctx.globalAlpha = 0.55;

    // Ground selection ring + tide haste glow
    if (h.inActiveTide) {
      ctx.strokeStyle = 'rgba(128, 240, 255, 0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, h.radius + 9, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.rotate(ang);
    if (h.hero === 'brin') {
      // Brin: Copper Shipwright silhouette + broad copper mallet
      ctx.fillStyle = col;
      ctx.strokeStyle = '#0c1820';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Broad copper mallet
      const swing = h.pendingAttack ? -0.6 : 0;
      ctx.rotate(swing);
      ctx.fillStyle = '#8a5d3b';
      ctx.fillRect(6, 12, 34, 7);
      ctx.fillStyle = '#d48244';
      ctx.strokeStyle = '#3a1f0f';
      ctx.lineWidth = 2;
      ctx.fillRect(30, -2, 18, 34);
      ctx.strokeRect(30, -2, 18, 34);
    } else {
      // Sela: Tide Surveyor silhouette + triangular sail
      ctx.fillStyle = col;
      ctx.strokeStyle = '#0c1820';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Crisp triangular sail wing
      ctx.fillStyle = '#f2f7fa';
      ctx.strokeStyle = '#204558';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(28, 0);
      ctx.lineTo(-16, -24);
      ctx.lineTo(-8, 0);
      ctx.lineTo(-16, 24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // Overhead HP bar + white shield segment + scrap threshold bar
    this.drawBar(ctx, x, y - h.radius - 20, 74, 9, h.hp, h.maxHp, h.shield, col);
    const nextThresh = h.upgrades >= SCRAP_MAX_UPGRADES ? 1 : (h.scrap % SCRAP_PER_UPGRADE) / SCRAP_PER_UPGRADE;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(x - 37, y - h.radius - 9, 74, 4);
    ctx.fillStyle = '#e4b862';
    ctx.fillRect(x - 37, y - h.radius - 9, 74 * nextThresh, 4);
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
    col: string
  ): void {
    const x = cx - w / 2;
    const total = Math.max(maxHp, hp + shield);
    ctx.fillStyle = 'rgba(4, 10, 14, 0.78)';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w * (hp / total), h);
    if (shield > 0) {
      ctx.fillStyle = '#f3f8ff';
      ctx.fillRect(x + w * (hp / total), y, w * (shield / total), h);
    }
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    snap: TeamSnapshot,
    playerTeam: Team
  ): void {
    const mm = camera.getMinimapRect();
    const sx = mm.width / WORLD_WIDTH;
    const sy = mm.height / WORLD_HEIGHT;

    ctx.save();
    ctx.fillStyle = 'rgba(9, 20, 30, 0.9)';
    ctx.strokeStyle = 'rgba(140, 198, 222, 0.45)';
    ctx.lineWidth = 2;
    ctx.fillRect(mm.x, mm.y, mm.width, mm.height);
    ctx.strokeRect(mm.x, mm.y, mm.width, mm.height);

    // Center causeway
    ctx.fillStyle = 'rgba(120, 148, 162, 0.35)';
    ctx.fillRect(mm.x, mm.y + 1020 * sy, mm.width, 360 * sy);

    // Reefs
    ctx.fillStyle = '#4e5861';
    for (const r of REEFS) {
      ctx.fillRect(mm.x + r.x1 * sx, mm.y + r.y1 * sy, (r.x2 - r.x1) * sx, (r.y2 - r.y1) * sy);
    }

    // Active tide strip highlight
    const act = TIDE_LANES[snap.activeTide];
    ctx.fillStyle = 'rgba(110, 228, 255, 0.55)';
    ctx.fillRect(mm.x + act.x1 * sx, mm.y + act.y1 * sy, (act.x2 - act.x1) * sx, (act.y2 - act.y1) * sy);

    // Mist patch
    ctx.fillStyle = 'rgba(180, 232, 240, 0.25)';
    ctx.fillRect(
      mm.x + MIST_PATCH.x1 * sx,
      mm.y + MIST_PATCH.y1 * sy,
      (MIST_PATCH.x2 - MIST_PATCH.x1) * sx,
      (MIST_PATCH.y2 - MIST_PATCH.y1) * sy
    );

    // Structures
    for (const s of snap.structures) {
      if (!s.alive) continue;
      ctx.fillStyle = s.team === 'west' ? WEST_COLOR : EAST_COLOR;
      const sz = s.structureKind === 'engine' ? 6 : 4;
      ctx.fillRect(mm.x + s.x * sx - sz / 2, mm.y + s.y * sy - sz / 2, sz, sz);
    }

    // Minions
    for (const m of snap.minions) {
      if (!m.alive) continue;
      ctx.fillStyle = m.team === 'west' ? WEST_COLOR : EAST_COLOR;
      ctx.fillRect(mm.x + m.x * sx - 1, mm.y + m.y * sy - 1, 2, 2);
    }

    // Heroes
    for (const h of snap.heroes) {
      if (!h.alive) continue;
      ctx.fillStyle = h.team === playerTeam ? '#fff' : EAST_COLOR;
      ctx.strokeStyle = h.team === 'west' ? WEST_COLOR : EAST_COLOR;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mm.x + h.x * sx, mm.y + h.y * sy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Camera viewport box
    ctx.strokeStyle = '#e4b862';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      mm.x + camera.worldLeft * sx,
      mm.y + camera.worldTop * sy,
      camera.viewWidth * sx,
      camera.viewHeight * sy
    );

    ctx.restore();
  }
}

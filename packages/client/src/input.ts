import {
  dist,
  type CommandIntent,
  type HeroView,
  type PlayerCommand,
  type StructureView,
  type Team,
  type TeamSnapshot
} from '@glasswake/shared';
import type { Camera } from './camera.js';

export type CastMode = 'quick' | 'indicator';

export interface GroundMarker {
  x: number;
  y: number;
  kind: 'move' | 'attack';
  createdAt: number;
}

/**
 * Authentic LoL controls bound ONLY during active play:
 * - Suppresses contextmenu only on arena canvas
 * - Right-click ground = Move, Right-click enemy = Attack
 * - A + Left-click = Attack-Move
 * - S = Stop
 * - Q / W = Quick Cast or Indicator preview
 * - Space = Hold to center camera
 * - window.blur cancels active indicator / attack-move cleanly
 */
export class InputController {
  public castMode: CastMode = 'quick';
  public activeIndicator: 'q' | 'w' | null = null;
  public attackMoveArmed = false;
  public spaceHeld = false;
  public mouseClientX = 0;
  public mouseClientY = 0;
  public mouseWorldX = 3200;
  public mouseWorldY = 1200;
  public hoveredEngine: StructureView | null = null;
  public markers: GroundMarker[] = [];

  private canvas: HTMLCanvasElement;
  private camera: Camera;
  private active = false;
  private seq = 0;
  private minimapDragging = false;
  private getSnapshot: () => TeamSnapshot | null;
  private getPlayerTeam: () => Team;
  private onCommand: (cmd: Omit<PlayerCommand, 'slot'>) => void;

  private boundContextMenu: (e: MouseEvent) => void;
  private boundMouseDown: (e: MouseEvent) => void;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundMouseUp: (e: MouseEvent) => void;
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundBlur: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    camera: Camera,
    getSnapshot: () => TeamSnapshot | null,
    getPlayerTeam: () => Team,
    onCommand: (cmd: Omit<PlayerCommand, 'slot'>) => void
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.getSnapshot = getSnapshot;
    this.getPlayerTeam = getPlayerTeam;
    this.onCommand = onCommand;

    this.boundContextMenu = (e) => {
      e.preventDefault();
    };
    this.boundMouseMove = (e) => this.handleMouseMove(e);
    this.boundMouseDown = (e) => this.handleMouseDown(e);
    this.boundMouseUp = (e) => this.handleMouseUp(e);
    this.boundKeyDown = (e) => this.handleKeyDown(e);
    this.boundKeyUp = (e) => this.handleKeyUp(e);
    this.boundBlur = () => {
      this.activeIndicator = null;
      this.attackMoveArmed = false;
      this.spaceHeld = false;
      this.minimapDragging = false;
    };

    canvas.addEventListener('contextmenu', this.boundContextMenu);
    canvas.addEventListener('mousemove', this.boundMouseMove);
    canvas.addEventListener('mousedown', this.boundMouseDown);
    window.addEventListener('mouseup', this.boundMouseUp);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.activeIndicator = null;
      this.attackMoveArmed = false;
      this.spaceHeld = false;
      this.minimapDragging = false;
    }
  }

  public updateEdgePan(dtSec: number, playerHero: HeroView | undefined): void {
    if (!this.active) return;
    if (this.spaceHeld && playerHero) {
      this.camera.centerOn(playerHero.x, playerHero.y);
      return;
    }
    const edge = 24;
    const speed = 1050 * dtSec;
    let dx = 0;
    let dy = 0;
    if (this.mouseClientX > 0 && this.mouseClientX < edge) dx -= speed;
    else if (this.mouseClientX > this.camera.cssWidth - edge) dx += speed;
    if (this.mouseClientY > 0 && this.mouseClientY < edge) dy -= speed;
    else if (this.mouseClientY > this.camera.cssHeight - edge) dy += speed;
    if (dx !== 0 || dy !== 0) {
      this.camera.pan(dx, dy);
    }
  }

  private emit(intent: CommandIntent, extra?: { x?: number; y?: number; targetId?: number }): void {
    this.seq++;
    this.onCommand({ seq: this.seq, intent, ...extra });
  }

  private handleMouseMove(e: MouseEvent): void {
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    const w = this.camera.screenToWorld(this.canvas, e.clientX, e.clientY);
    this.mouseWorldX = w.x;
    this.mouseWorldY = w.y;

    if (this.minimapDragging && this.active) {
      const mw = this.camera.screenToMinimapWorld(this.canvas, e.clientX, e.clientY);
      if (mw) this.camera.centerOn(mw.x, mw.y);
    }

    // Track hovered locked engine for tooltip
    const snap = this.getSnapshot();
    this.hoveredEngine = null;
    if (snap) {
      for (const s of snap.structures) {
        if (s.alive && s.structureKind === 'engine' && dist(w.x, w.y, s.x, s.y) <= s.radius + 16) {
          this.hoveredEngine = s;
          break;
        }
      }
    }
  }

  private findEnemyAt(wx: number, wy: number): { id: number; x: number; y: number } | null {
    const snap = this.getSnapshot();
    if (!snap) return null;
    const myTeam = this.getPlayerTeam();

    for (const h of snap.heroes) {
      if (h.alive && h.team !== myTeam && dist(wx, wy, h.x, h.y) <= h.radius + 16) {
        return { id: h.id, x: h.x, y: h.y };
      }
    }
    for (const m of snap.minions) {
      if (m.alive && m.team !== myTeam && dist(wx, wy, m.x, m.y) <= m.radius + 16) {
        return { id: m.id, x: m.x, y: m.y };
      }
    }
    for (const s of snap.structures) {
      if (s.alive && !s.locked && s.team !== myTeam && dist(wx, wy, s.x, s.y) <= s.radius + 14) {
        return { id: s.id, x: s.x, y: s.y };
      }
    }
    return null;
  }

  private handleMouseDown(e: MouseEvent): void {
    if (!this.active) return;

    // Minimap interaction
    const mm = this.camera.screenToMinimapWorld(this.canvas, e.clientX, e.clientY);
    if (mm) {
      if (e.button === 0) {
        this.minimapDragging = true;
        this.camera.centerOn(mm.x, mm.y);
      } else if (e.button === 2) {
        this.emit('move', { x: mm.x, y: mm.y });
        this.markers.push({ x: mm.x, y: mm.y, kind: 'move', createdAt: performance.now() });
      }
      return;
    }

    const w = this.camera.screenToWorld(this.canvas, e.clientX, e.clientY);
    this.mouseWorldX = w.x;
    this.mouseWorldY = w.y;

    if (e.button === 2) {
      // Cancel pending indicator on right-click
      this.activeIndicator = null;
      this.attackMoveArmed = false;
      const target = this.findEnemyAt(w.x, w.y);
      if (target) {
        this.emit('attack', { targetId: target.id });
        this.markers.push({ x: target.x, y: target.y, kind: 'attack', createdAt: performance.now() });
      } else {
        this.emit('move', { x: w.x, y: w.y });
        this.markers.push({ x: w.x, y: w.y, kind: 'move', createdAt: performance.now() });
      }
      return;
    }

    if (e.button === 0) {
      if (this.activeIndicator) {
        const ab = this.activeIndicator;
        this.activeIndicator = null;
        this.emit(ab === 'q' ? 'cast_q' : 'cast_w', { x: w.x, y: w.y });
        return;
      }
      if (this.attackMoveArmed) {
        this.attackMoveArmed = false;
        this.emit('attack_move', { x: w.x, y: w.y });
        this.markers.push({ x: w.x, y: w.y, kind: 'attack', createdAt: performance.now() });
      }
    }
  }

  private handleMouseUp(e: MouseEvent): void {
    if (e.button === 0) this.minimapDragging = false;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.active) return;
    if (e.repeat) return;
    const key = e.key.toLowerCase();

    if (key === ' ') {
      e.preventDefault();
      this.spaceHeld = true;
      return;
    }
    if (key === 's') {
      this.activeIndicator = null;
      this.attackMoveArmed = false;
      this.emit('stop');
      return;
    }
    if (key === 'a') {
      this.activeIndicator = null;
      this.attackMoveArmed = true;
      return;
    }
    if (key === 'escape') {
      this.activeIndicator = null;
      this.attackMoveArmed = false;
      return;
    }
    if (key === 'q' || key === 'w') {
      this.attackMoveArmed = false;
      if (this.castMode === 'quick') {
        this.emit(key === 'q' ? 'cast_q' : 'cast_w', { x: this.mouseWorldX, y: this.mouseWorldY });
      } else {
        this.activeIndicator = key;
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    const key = e.key.toLowerCase();
    if (key === ' ') this.spaceHeld = false;
  }

  public dispose(): void {
    this.canvas.removeEventListener('contextmenu', this.boundContextMenu);
    this.canvas.removeEventListener('mousemove', this.boundMouseMove);
    this.canvas.removeEventListener('mousedown', this.boundMouseDown);
    window.removeEventListener('mouseup', this.boundMouseUp);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
  }
}

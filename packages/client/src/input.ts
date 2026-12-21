import {
  dist,
  type AbilityKey,
  type PingKind,
  type PlayerCommand,
  type RiftSnapshot,
  type Team
} from '@glasswake/shared';
import type { Camera } from './camera.js';

export interface GroundMarker {
  x: number;
  y: number;
  kind: 'move' | 'attack';
  at: number;
}

export interface PingWheelState {
  active: boolean;
  source: 'mouse' | 'key';
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  selected: PingKind;
}

const GAME_MOD_KEYS = new Set([
  'q', 'w', 'e', 'r', 'd', 'f', 'a', 's', 'g', 'p', 'b', 'y',
  'z', 'x', 'c', 'v', '1', '2', '3', '4', '5', '6'
]);

export type CastMode = 'quick' | 'quick_indicator' | 'normal';

export class InputController {
  public castMode: CastMode = 'quick';
  public wasdPan = false;
  public indicatorAbility: AbilityKey | null = null;
  public attackMoveArmed = false;
  public spaceHeld = false;
  public tabHeld = false;
  public selectedTargetId: number | null = null;
  public hoveredUnitId: number | null = null;
  public mouseClientX = 0;
  public mouseClientY = 0;
  public mouseWorldX = 4000;
  public mouseWorldY = 4000;
  public markers: GroundMarker[] = [];
  public pingWheel: PingWheelState | null = null;
  private keysHeld = new Set<string>();

  public onOpenChat: (() => void) | null = null;
  public onEscape: (() => void) | null = null;
  public isSettingsOpen: (() => boolean) | null = null;
  private canvas: HTMLCanvasElement;
  private camera: Camera;
  private active = false;
  private seq = 0;
  private minimapDragging = false;
  private getSnap: () => RiftSnapshot | null;
  private getTeam: () => Team;
  private onCommand: (cmd: Omit<PlayerCommand, 'slot'>) => void;
  private onToggleShop: () => void;
  private onToggleLock: () => void;

  private bCtx = (e: MouseEvent) => e.preventDefault();
  private bMove = (e: MouseEvent) => this.onMouseMove(e);
  private bDown = (e: MouseEvent) => this.onMouseDown(e);
  private bUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.minimapDragging = false;
      if (this.pingWheel?.active && this.pingWheel.source === 'mouse') {
        this.commitPingWheel();
      }
    }
  };
  private bKeyDown = (e: KeyboardEvent) => this.onKeyDown(e);
  private bKeyUp = (e: KeyboardEvent) => this.onKeyUp(e);
  private bTouch = (e: TouchEvent) => this.onTouchStart(e);
  private bBlur = () => this.clearTransientState();

  public clearHeldKeys(): void {
    this.spaceHeld = false;
    this.tabHeld = false;
    this.keysHeld.clear();
  }

  public clearTransientState(): void {
    this.indicatorAbility = null;
    this.attackMoveArmed = false;
    this.minimapDragging = false;
    this.pingWheel = null;
    this.canvas.classList.remove('cursor-amove');
    this.clearHeldKeys();
  }

  constructor(
    canvas: HTMLCanvasElement,
    camera: Camera,
    getSnap: () => RiftSnapshot | null,
    getTeam: () => Team,
    onCommand: (cmd: Omit<PlayerCommand, 'slot'>) => void,
    onToggleShop: () => void,
    onToggleLock: () => void
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.getSnap = getSnap;
    this.getTeam = getTeam;
    this.onCommand = onCommand;
    this.onToggleShop = onToggleShop;
    this.onToggleLock = onToggleLock;

    canvas.addEventListener('contextmenu', this.bCtx);
    canvas.addEventListener('mousemove', this.bMove);
    canvas.addEventListener('mousedown', this.bDown);
    canvas.addEventListener('touchstart', this.bTouch, { passive: false });
    window.addEventListener('mouseup', this.bUp);
    window.addEventListener('keydown', this.bKeyDown);
    window.addEventListener('keyup', this.bKeyUp);
    window.addEventListener('blur', this.bBlur);
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (!active) this.bBlur();
  }

  public emit(intent: PlayerCommand['intent'], extra?: Partial<PlayerCommand>): void {
    this.seq++;
    this.onCommand({ seq: this.seq, intent, ...extra });
  }

  public updateCamera(dtSec: number, playerPos?: { x: number; y: number }): void {
    if (!this.active || this.minimapDragging) return;
    if ((this.spaceHeld || this.camera.locked) && playerPos) {
      this.camera.centerOn(playerPos.x, playerPos.y);
      return;
    }
    const edge = 26;
    const speed = 1350 * dtSec;
    let dx = 0;
    let dy = 0;
    if (this.keysHeld.has('arrowleft') || (this.wasdPan && this.keysHeld.has('a'))) dx -= speed;
    if (this.keysHeld.has('arrowright') || (this.wasdPan && this.keysHeld.has('d'))) dx += speed;
    if (this.keysHeld.has('arrowup') || (this.wasdPan && this.keysHeld.has('w'))) dy -= speed;
    if (this.keysHeld.has('arrowdown') || (this.wasdPan && this.keysHeld.has('s'))) dy += speed;
    if (this.mouseClientX > 0 && this.mouseClientX < edge) dx -= speed;
    else if (this.mouseClientX > this.camera.cssWidth - edge) dx += speed;
    if (this.mouseClientY > 0 && this.mouseClientY < edge) dy -= speed;
    else if (this.mouseClientY > this.camera.cssHeight - edge) dy += speed;
    if (dx !== 0 || dy !== 0) this.camera.pan(dx, dy);
  }

  private findAnyUnitAt(wx: number, wy: number): { id: number; x: number; y: number; enemy: boolean } | null {
    const snap = this.getSnap();
    if (!snap) return null;
    const myTeam = this.getTeam();
    for (const c of snap.champions) {
      if (c.alive && dist(wx, wy, c.x, c.y) <= c.radius + 18) return { id: c.id, x: c.x, y: c.y, enemy: c.team !== myTeam };
    }
    for (const mo of snap.monsters) {
      if (mo.alive && dist(wx, wy, mo.x, mo.y) <= mo.radius + 18) return { id: mo.id, x: mo.x, y: mo.y, enemy: true };
    }
    for (const s of snap.structures) {
      if (s.alive && dist(wx, wy, s.x, s.y) <= s.radius + 14) return { id: s.id, x: s.x, y: s.y, enemy: s.team !== myTeam };
    }
    for (const m of snap.minions) {
      if (m.alive && dist(wx, wy, m.x, m.y) <= m.radius + 16) return { id: m.id, x: m.x, y: m.y, enemy: m.team !== myTeam };
    }
    return null;
  }

  private findTargetAt(wx: number, wy: number): { id: number; x: number; y: number } | null {
    const snap = this.getSnap();
    if (!snap) return null;
    const myTeam = this.getTeam();
    for (const c of snap.champions) {
      if (c.alive && c.team !== myTeam && dist(wx, wy, c.x, c.y) <= c.radius + 18) return { id: c.id, x: c.x, y: c.y };
    }
    for (const mo of snap.monsters) {
      if (mo.alive && dist(wx, wy, mo.x, mo.y) <= mo.radius + 18) return { id: mo.id, x: mo.x, y: mo.y };
    }
    for (const m of snap.minions) {
      if (m.alive && m.team !== myTeam && dist(wx, wy, m.x, m.y) <= m.radius + 16) return { id: m.id, x: m.x, y: m.y };
    }
    for (const s of snap.structures) {
      if (s.alive && !s.invulnerable && s.team !== myTeam && dist(wx, wy, s.x, s.y) <= s.radius + 14) {
        return { id: s.id, x: s.x, y: s.y };
      }
    }
    return null;
  }

  private openPingWheel(source: 'mouse' | 'key', clientX: number, clientY: number, defaultKind: PingKind): void {
    const mw = this.camera.screenToMinimapWorld(this.canvas, clientX, clientY);
    const pt = mw ?? this.camera.screenToWorld(this.canvas, clientX, clientY);
    const rect = this.canvas.getBoundingClientRect();
    this.pingWheel = {
      active: true,
      source,
      screenX: clientX - rect.left,
      screenY: clientY - rect.top,
      worldX: pt.x,
      worldY: pt.y,
      selected: defaultKind
    };
  }

  private updatePingWheel(clientX: number, clientY: number): void {
    if (!this.pingWheel?.active) return;
    const rect = this.canvas.getBoundingClientRect();
    const dx = (clientX - rect.left) - this.pingWheel.screenX;
    const dy = (clientY - rect.top) - this.pingWheel.screenY;
    if (Math.hypot(dx, dy) < 24) return;
    const ang = Math.atan2(dy, dx);
    if (ang >= -Math.PI * 0.75 && ang < -Math.PI * 0.25) this.pingWheel.selected = 'danger';
    else if (ang >= -Math.PI * 0.25 && ang < Math.PI * 0.25) this.pingWheel.selected = 'omw';
    else if (ang >= Math.PI * 0.25 && ang < Math.PI * 0.75) this.pingWheel.selected = 'assist';
    else this.pingWheel.selected = 'missing';
  }

  private commitPingWheel(): void {
    if (!this.pingWheel?.active) return;
    const { selected, worldX, worldY } = this.pingWheel;
    this.pingWheel = null;
    this.emit('ping', { pingKind: selected, x: worldX, y: worldY });
  }

  private onMouseMove(e: MouseEvent): void {
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    if (this.pingWheel?.active) {
      this.updatePingWheel(e.clientX, e.clientY);
      return;
    }
    const w = this.camera.screenToWorld(this.canvas, e.clientX, e.clientY);
    this.mouseWorldX = w.x;
    this.mouseWorldY = w.y;
    const hovered = this.findAnyUnitAt(w.x, w.y);
    this.hoveredUnitId = hovered?.id ?? null;
    this.canvas.classList.toggle('cursor-attack', Boolean(hovered?.enemy && !this.attackMoveArmed));
    this.canvas.classList.toggle('cursor-amove', this.attackMoveArmed);
    if (this.minimapDragging && this.active) {
      const mw = this.camera.screenToMinimapWorld(this.canvas, e.clientX, e.clientY);
      if (mw) this.camera.centerOn(mw.x, mw.y);
    }
  }

  private onMouseDown(e: MouseEvent): void {
    if (!this.active) return;
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;

    // 4-way Smart Ping Radial Wheel with Alt+Left Click (drag or tap)
    if (e.button === 0 && e.altKey) {
      this.openPingWheel('mouse', e.clientX, e.clientY, 'assist');
      return;
    }

    const mm = this.camera.screenToMinimapWorld(this.canvas, e.clientX, e.clientY);
    if (mm) {
      if (e.button === 0) {
        this.minimapDragging = true;
        this.camera.centerOn(mm.x, mm.y);
      } else if (e.button === 2) {
        this.emit('move', { x: mm.x, y: mm.y });
        this.markers.push({ x: mm.x, y: mm.y, kind: 'move', at: performance.now() });
      }
      return;
    }

    const w = this.camera.screenToWorld(this.canvas, e.clientX, e.clientY);
    this.mouseWorldX = w.x;
    this.mouseWorldY = w.y;

    if (e.button === 2) {
      this.indicatorAbility = null;
      this.attackMoveArmed = false;
      // Right-click allied Thresh Lantern to dash to Thresh!
      const snap = this.getSnap();
      const myTeam = this.getTeam();
      if (snap) {
        const lantern = snap.zones.find(
          (z) => z.kind === 'thresh_lantern' && z.team === myTeam && dist(w.x, w.y, z.x, z.y) <= 135
        );
        if (lantern) {
          this.emit('take_lantern');
          this.markers.push({ x: lantern.x, y: lantern.y, kind: 'move', at: performance.now() });
          return;
        }
      }
      const target = this.findTargetAt(w.x, w.y);
      if (target) {
        this.emit('attack', { targetId: target.id });
        this.markers.push({ x: target.x, y: target.y, kind: 'attack', at: performance.now() });
      } else {
        this.emit('move', { x: w.x, y: w.y });
        this.markers.push({ x: w.x, y: w.y, kind: 'move', at: performance.now() });
      }
      return;
    }

    if (e.button === 0) {
      if (this.indicatorAbility) {
        const ab = this.indicatorAbility;
        this.indicatorAbility = null;
        const target = this.findTargetAt(w.x, w.y);
        this.emit(`cast_${ab}` as PlayerCommand['intent'], { x: w.x, y: w.y, targetId: target?.id });
        return;
      }
      if (this.attackMoveArmed) {
        this.attackMoveArmed = false;
        this.canvas.classList.remove('cursor-amove');
        this.emit('attack_move', { x: w.x, y: w.y });
        this.markers.push({ x: w.x, y: w.y, kind: 'attack', at: performance.now() });
        return;
      }
      // Left-click selects a unit for the Target Inspector frame
      const picked = this.findAnyUnitAt(w.x, w.y);
      this.selectedTargetId = picked?.id ?? null;
    }
  }

  private onTouchStart(e: TouchEvent): void {
    if (!this.active || e.touches.length !== 1) return;
    e.preventDefault();
    const t = e.touches[0]!;
    const mm = this.camera.screenToMinimapWorld(this.canvas, t.clientX, t.clientY);
    if (mm) {
      this.camera.centerOn(mm.x, mm.y);
      return;
    }
    const w = this.camera.screenToWorld(this.canvas, t.clientX, t.clientY);
    this.mouseWorldX = w.x;
    this.mouseWorldY = w.y;
    const target = this.findTargetAt(w.x, w.y);
    if (target) {
      this.emit('attack', { targetId: target.id });
      this.markers.push({ x: target.x, y: target.y, kind: 'attack', at: performance.now() });
    } else {
      this.emit('move', { x: w.x, y: w.y });
      this.markers.push({ x: w.x, y: w.y, kind: 'move', at: performance.now() });
    }
  }

  private resolveKey(e: KeyboardEvent): string {
    const code = e.code;
    if (code.startsWith('Key') && code.length === 4) return code[3]!.toLowerCase();
    if (code.startsWith('Digit') && code.length === 6) return code[5]!;
    if (code === 'Space') return ' ';
    if (code === 'Escape') return 'escape';
    if (code === 'Enter') return 'enter';
    if (code === 'Tab') return 'tab';
    if (code === 'ArrowLeft') return 'arrowleft';
    if (code === 'ArrowRight') return 'arrowright';
    if (code === 'ArrowUp') return 'arrowup';
    if (code === 'ArrowDown') return 'arrowdown';
    if (code === 'AltLeft' || code === 'AltRight') return 'alt';
    return e.key.toLowerCase();
  }

  private mapAbilityKey(k: string): AbilityKey | null {
    if (this.wasdPan) {
      if (k === 'z') return 'q';
      if (k === 'x') return 'w';
      if (k === 'c') return 'e';
      if (k === 'v') return 'r';
      return null;
    }
    if (k === 'q' || k === 'w' || k === 'e' || k === 'r') return k;
    return null;
  }

  private isTypingInInput(): boolean {
    const tag = document.activeElement?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (!this.active) return;
    if (this.isTypingInInput()) return;

    const k = this.resolveKey(e);

    // Block browser default shortcuts on game keys even on key repeat
    // (keep Ctrl+Shift+I / Ctrl+Shift+R / F11 / F12 working normally)
    if (k === 'tab' || k === ' ' || k.startsWith('arrow') || k === 'alt') {
      e.preventDefault();
    } else if (e.ctrlKey && !e.shiftKey && !e.metaKey && GAME_MOD_KEYS.has(k)) {
      e.preventDefault();
    } else if (e.altKey && !e.metaKey && GAME_MOD_KEYS.has(k)) {
      e.preventDefault();
    }

    // Handle Escape with LoL priority: cancel aim/ping -> close shop/settings -> open settings
    if (k === 'escape') {
      e.preventDefault();
      if (e.repeat) return;
      if (this.indicatorAbility || this.attackMoveArmed || this.pingWheel) {
        this.indicatorAbility = null;
        this.attackMoveArmed = false;
        this.pingWheel = null;
        this.canvas.classList.remove('cursor-amove');
        return;
      }
      if (this.onEscape) {
        this.onEscape();
        return;
      }
      this.selectedTargetId = null;
      return;
    }

    // While Settings modal is open, ignore gameplay hotkeys so spells aren't wasted
    if (this.isSettingsOpen?.()) return;

    this.keysHeld.add(k);

    if (k === 'enter') {
      e.preventDefault();
      if (e.repeat) return;
      this.clearHeldKeys();
      this.onOpenChat?.();
      return;
    }

    if (k === 'tab') {
      this.tabHeld = true;
      return;
    }
    if (e.repeat) return;

    // The world under a stationary cursor changes when panning or following.
    const cursor = this.camera.screenToMinimapWorld(this.canvas, this.mouseClientX, this.mouseClientY)
      ?? this.camera.screenToWorld(this.canvas, this.mouseClientX, this.mouseClientY);
    this.mouseWorldX = cursor.x;
    this.mouseWorldY = cursor.y;

    // Ctrl or Alt (browser-safe alternative for Ctrl+W) + ability key to level up
    const abMod = this.mapAbilityKey(k);
    if ((e.ctrlKey !== e.altKey) && !e.metaKey && abMod) {
      e.preventDefault();
      this.emit('level_up', { ability: abMod });
      return;
    }

    if (k === ' ') { this.spaceHeld = true; return; }
    if (k === 'y') { this.onToggleLock(); return; }
    if (k === 'p') { this.onToggleShop(); return; }
    if (k === 'b') { this.emit('recall'); return; }
    if (k === '4' && !e.shiftKey) { this.emit('ward', { x: this.mouseWorldX, y: this.mouseWorldY }); return; }
    if (k === '4' && e.shiftKey) {
      this.emit('use_item', { itemSlot: 3, x: this.mouseWorldX, y: this.mouseWorldY });
      return;
    }
    if (k === '1' || k === '2' || k === '3' || k === '5' || k === '6') {
      this.emit('use_item', { itemSlot: Number(k) - 1, x: this.mouseWorldX, y: this.mouseWorldY });
      return;
    }
    if (k === 's' && !this.wasdPan) { this.indicatorAbility = null; this.attackMoveArmed = false; this.canvas.classList.remove('cursor-amove'); this.emit('stop'); return; }
    if (k === 'a' && !this.wasdPan) { this.indicatorAbility = null; this.attackMoveArmed = true; this.canvas.classList.add('cursor-amove'); return; }
    if (k === 'g') { this.openPingWheel('key', this.mouseClientX, this.mouseClientY, 'danger'); return; }

    if ((k === 'd' && !this.wasdPan) || k === 'f' || (this.wasdPan && k === 'q')) {
      const target = this.findTargetAt(this.mouseWorldX, this.mouseWorldY);
      const isD = (k === 'd' && !this.wasdPan) || (this.wasdPan && k === 'q');
      this.emit(isD ? 'cast_d' : 'cast_f', { x: this.mouseWorldX, y: this.mouseWorldY, targetId: target?.id });
      return;
    }

    const ab = this.mapAbilityKey(k);
    if (ab) {
      this.attackMoveArmed = false;
      this.canvas.classList.remove('cursor-amove');
      if (this.castMode === 'quick') {
        const target = this.findTargetAt(this.mouseWorldX, this.mouseWorldY);
        this.emit(`cast_${ab}` as PlayerCommand['intent'], { x: this.mouseWorldX, y: this.mouseWorldY, targetId: target?.id });
      } else {
        this.indicatorAbility = ab;
      }
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    const k = this.resolveKey(e);
    this.keysHeld.delete(k);
    if (this.isTypingInInput()) return;
    if (k === ' ') this.spaceHeld = false;
    if (k === 'tab') this.tabHeld = false;
    if (k === 'g' && this.pingWheel?.active && this.pingWheel.source === 'key') {
      this.commitPingWheel();
    }
    // Quick Cast with Indicator: releasing the key fires the ability!
    const ab = this.mapAbilityKey(k);
    if (ab && this.castMode === 'quick_indicator' && this.indicatorAbility === ab) {
      this.indicatorAbility = null;
      const cursor = this.camera.screenToMinimapWorld(this.canvas, this.mouseClientX, this.mouseClientY)
        ?? this.camera.screenToWorld(this.canvas, this.mouseClientX, this.mouseClientY);
      this.mouseWorldX = cursor.x;
      this.mouseWorldY = cursor.y;
      const target = this.findTargetAt(this.mouseWorldX, this.mouseWorldY);
      this.emit(`cast_${ab}` as PlayerCommand['intent'], { x: this.mouseWorldX, y: this.mouseWorldY, targetId: target?.id });
    }
  }

  public dispose(): void {
    this.canvas.removeEventListener('contextmenu', this.bCtx);
    this.canvas.removeEventListener('mousemove', this.bMove);
    this.canvas.removeEventListener('mousedown', this.bDown);
    this.canvas.removeEventListener('touchstart', this.bTouch);
    window.removeEventListener('mouseup', this.bUp);
    window.removeEventListener('keydown', this.bKeyDown);
    window.removeEventListener('keyup', this.bKeyUp);
    window.removeEventListener('blur', this.bBlur);
  }
}

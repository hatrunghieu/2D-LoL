import { clamp, VIEW_ASPECT, VIEW_HEIGHT, VIEW_WIDTH, WORLD_HEIGHT, WORLD_WIDTH } from '@glasswake/shared';

export interface ViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Fixed 900-unit vertical 16:9 letterboxed camera with DPR-aware backing buffer
 * and exact pointer conversion across resize & browser zoom.
 */
export class Camera {
  public x = WORLD_WIDTH / 2;
  public y = WORLD_HEIGHT / 2;
  public readonly viewWidth = VIEW_WIDTH;
  public readonly viewHeight = VIEW_HEIGHT;

  // CSS pixel metrics
  public cssWidth = 1280;
  public cssHeight = 720;
  public dpr = 1;
  public viewport: ViewportRect = { x: 0, y: 0, width: 1280, height: 720 };

  public resize(canvas: HTMLCanvasElement): void {
    const rect = canvas.getBoundingClientRect();
    this.cssWidth = Math.max(1, rect.width || window.innerWidth);
    this.cssHeight = Math.max(1, rect.height || window.innerHeight);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);

    const backingW = Math.round(this.cssWidth * this.dpr);
    const backingH = Math.round(this.cssHeight * this.dpr);
    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    // Fit 16:9 letterbox inside cssWidth x cssHeight
    const screenAspect = this.cssWidth / this.cssHeight;
    if (screenAspect > VIEW_ASPECT) {
      const h = this.cssHeight;
      const w = h * VIEW_ASPECT;
      this.viewport = { x: (this.cssWidth - w) / 2, y: 0, width: w, height: h };
    } else {
      const w = this.cssWidth;
      const h = w / VIEW_ASPECT;
      this.viewport = { x: 0, y: (this.cssHeight - h) / 2, width: w, height: h };
    }
  }

  public centerOn(wx: number, wy: number): void {
    this.x = clamp(wx, this.viewWidth / 2, WORLD_WIDTH - this.viewWidth / 2);
    this.y = clamp(wy, this.viewHeight / 2, WORLD_HEIGHT - this.viewHeight / 2);
  }

  public pan(dx: number, dy: number): void {
    this.centerOn(this.x + dx, this.y + dy);
  }

  public get worldLeft(): number {
    return this.x - this.viewWidth / 2;
  }

  public get worldTop(): number {
    return this.y - this.viewHeight / 2;
  }

  /** Converts browser clientX/clientY into world coordinates through bounds, letterbox, and camera. */
  public screenToWorld(canvas: HTMLCanvasElement, clientX: number, clientY: number): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const scaleX = this.viewWidth / Math.max(1, this.viewport.width);
    const scaleY = this.viewHeight / Math.max(1, this.viewport.height);
    const wx = this.worldLeft + (sx - this.viewport.x) * scaleX;
    const wy = this.worldTop + (sy - this.viewport.y) * scaleY;
    return { x: wx, y: wy };
  }

  /** Converts world coordinates into CSS pixels relative to canvas top-left. */
  public worldToScreen(wx: number, wy: number): { x: number; y: number } {
    const sx = this.viewport.x + ((wx - this.worldLeft) / this.viewWidth) * this.viewport.width;
    const sy = this.viewport.y + ((wy - this.worldTop) / this.viewHeight) * this.viewport.height;
    return { x: sx, y: sy };
  }

  public getScale(): number {
    return this.viewport.width / this.viewWidth;
  }

  /** Minimap rect in CSS pixels inside the letterboxed viewport (bottom-right). */
  public getMinimapRect(): ViewportRect {
    const w = Math.round(Math.min(280, this.viewport.width * 0.24));
    const h = Math.round((w * WORLD_HEIGHT) / WORLD_WIDTH);
    return {
      x: this.viewport.x + this.viewport.width - w - 14,
      y: this.viewport.y + this.viewport.height - h - 14,
      width: w,
      height: h
    };
  }

  public screenToMinimapWorld(
    canvas: HTMLCanvasElement,
    clientX: number,
    clientY: number
  ): { x: number; y: number } | null {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const mm = this.getMinimapRect();
    if (sx < mm.x || sx > mm.x + mm.width || sy < mm.y || sy > mm.y + mm.height) {
      return null;
    }
    return {
      x: ((sx - mm.x) / mm.width) * WORLD_WIDTH,
      y: ((sy - mm.y) / mm.height) * WORLD_HEIGHT
    };
  }
}

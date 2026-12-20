import { clamp, VIEW_ASPECT, VIEW_HEIGHT, VIEW_WIDTH, WORLD_SIZE } from '@glasswake/shared';

export class Camera {
  public x = 4000;
  public y = 4000;
  public readonly viewWidth = VIEW_WIDTH;
  public readonly viewHeight = VIEW_HEIGHT;
  public locked = false;

  public cssWidth = 1280;
  public cssHeight = 720;
  public dpr = 1;
  public viewport = { x: 0, y: 0, width: 1280, height: 720 };

  public resize(canvas: HTMLCanvasElement): void {
    const rect = canvas.getBoundingClientRect();
    this.cssWidth = Math.max(1, rect.width || window.innerWidth);
    this.cssHeight = Math.max(1, rect.height || window.innerHeight);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const bw = Math.round(this.cssWidth * this.dpr);
    const bh = Math.round(this.cssHeight * this.dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }

    const aspect = this.cssWidth / this.cssHeight;
    if (aspect > VIEW_ASPECT) {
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
    this.x = clamp(wx, this.viewWidth / 2, WORLD_SIZE - this.viewWidth / 2);
    this.y = clamp(wy, this.viewHeight / 2, WORLD_SIZE - this.viewHeight / 2);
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

  public getScale(): number {
    return this.viewport.width / this.viewWidth;
  }

  public screenToWorld(canvas: HTMLCanvasElement, clientX: number, clientY: number): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: this.worldLeft + ((sx - this.viewport.x) / Math.max(1, this.viewport.width)) * this.viewWidth,
      y: this.worldTop + ((sy - this.viewport.y) / Math.max(1, this.viewport.height)) * this.viewHeight
    };
  }

  public getMinimapRect(): { x: number; y: number; size: number } {
    const size = Math.round(Math.min(206, Math.max(148, this.viewport.height * 0.27)));
    return {
      x: this.viewport.x + this.viewport.width - size - 12,
      y: this.viewport.y + this.viewport.height - size - 12,
      size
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
    if (sx < mm.x || sx > mm.x + mm.size || sy < mm.y || sy > mm.y + mm.size) return null;
    return {
      x: ((sx - mm.x) / mm.size) * WORLD_SIZE,
      y: ((sy - mm.y) / mm.size) * WORLD_SIZE
    };
  }
}

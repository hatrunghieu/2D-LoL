import type { ChampionId, SimEvent } from '@glasswake/shared';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'dot' | 'spark' | 'star' | 'ring';
}

interface Effect {
  kind:
    | 'garen_r_sword'
    | 'garen_q_hit'
    | 'melee_slash'
    | 'dash_trail'
    | 'lee_e_slam'
    | 'lee_r_kick'
    | 'ahri_w_cast'
    | 'ezreal_e_blink'
    | 'ezreal_w_pop'
    | 'lux_e_detonate'
    | 'lux_p_pop'
    | 'lux_r_beam'
    | 'flash_blink'
    | 'ignite_cast'
    | 'heal_burst'
    | 'exhaust_cast'
    | 'ghost_cast'
    | 'smite_bolt'
    | 'level_up'
    | 'zhonya_stasis'
    | 'ga_revive'
    | 'darius_q_swing'
    | 'darius_e_pull'
    | 'darius_r_dunk'
    | 'yi_q_alpha'
    | 'yasuo_q_thrust'
    | 'yasuo_q_circle'
    | 'yasuo_r_slashes'
    | 'jinx_r_boom'
    | 'thresh_e_flay'
    | 'thresh_r_box'
    | 'plate_break'
    | 'locket_shield'
    | 'banshee_pop'
    | 'kraken_proc'
    | 'ludens_proc'
    | 'sunfire_pulse'
    | 'elder_execute'
    | 'fountain_laser'
    | 'herald_charge';
  x: number;
  y: number;
  toX?: number;
  toY?: number;
  dirX?: number;
  dirY?: number;
  radius?: number;
  length?: number;
  halfWidth?: number;
  color: string;
  secondary: string;
  age: number;
  duration: number;
  champion?: ChampionId;
}

const MAX_PARTICLES = 450;
const MAX_EFFECTS = 80;

export class VfxSystem {
  private particles: Particle[] = [];
  private effects: Effect[] = [];
  public shakeIntensity = 0;

  public clear(): void {
    this.particles.length = 0;
    this.effects.length = 0;
    this.shakeIntensity = 0;
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(10, Math.max(this.shakeIntensity, amount));
  }

  private pushEffect(ef: Omit<Effect, 'age'>): void {
    if (this.effects.length >= MAX_EFFECTS) this.effects.shift();
    this.effects.push({ ...ef, age: 0 });
  }

  private emitBurst(
    x: number,
    y: number,
    count: number,
    speedMin: number,
    speedMax: number,
    sizeMin: number,
    sizeMax: number,
    lifeMin: number,
    lifeMax: number,
    colors: readonly string[],
    shape: Particle['shape'] = 'dot',
    gravity = 0,
    angleCenter = 0,
    spread = Math.PI * 2
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
      const ang = angleCenter + (Math.random() - 0.5) * spread;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const maxLife = lifeMin + Math.random() * (lifeMax - lifeMin);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        color: colors[i % colors.length]!,
        alpha: 1,
        life: 0,
        maxLife,
        gravity,
        shape
      });
    }
  }

  public spawnOrbTrail(x: number, y: number, color: string, size = 5): void {
    if (this.particles.length >= MAX_PARTICLES) return;
    this.particles.push({
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 14,
      vx: (Math.random() - 0.5) * 35,
      vy: (Math.random() - 0.5) * 35,
      size: size * (0.6 + Math.random() * 0.7),
      color,
      alpha: 0.75,
      life: 0,
      maxLife: 0.22 + Math.random() * 0.12,
      gravity: 0,
      shape: 'dot'
    });
  }

  public handleEvent(ev: SimEvent): void {
    if (ev.type === 'objective') {
      this.addShake(ev.kind === 'baron' || ev.kind === 'dragon' ? 7 : 5);
      return;
    }

    if (ev.type === 'beam_fire' && ev.kind === 'lux_r') {
      this.addShake(6.5);
      this.pushEffect({
        kind: 'lux_r_beam',
        x: ev.ox,
        y: ev.oy,
        dirX: ev.dirX,
        dirY: ev.dirY,
        length: ev.length,
        halfWidth: ev.halfWidth,
        color: '#fff9c4',
        secondary: '#ff6e7a',
        duration: 0.58
      });
      // Scatter starlight sparks along the laser path
      const steps = 16;
      for (let i = 1; i <= steps; i++) {
        const d = (ev.length / steps) * i;
        const px = ev.ox + ev.dirX * d;
        const py = ev.oy + ev.dirY * d;
        this.emitBurst(px, py, 2, 60, 240, 4, 8, 0.25, 0.48, ['#fffef0', '#ffe478', '#ff8aa0'], 'star');
      }
      return;
    }

    if (ev.type !== 'vfx') return;

    switch (ev.kind) {
      case 'garen_r_sword':
        this.pushEffect({
          kind: 'garen_r_sword',
          x: ev.x,
          y: ev.y,
          color: '#ffe478',
          secondary: '#fff9db',
          duration: 0.78
        });
        this.emitBurst(ev.x, ev.y, 28, 120, 420, 5, 11, 0.35, 0.7, ['#fff8c4', '#ffd84d', '#f5a623'], 'spark');
        break;

      case 'garen_q_hit':
        this.pushEffect({
          kind: 'garen_q_hit',
          x: ev.x,
          y: ev.y,
          dirX: ev.dirX ?? 1,
          dirY: ev.dirY ?? 0,
          color: '#ffe26a',
          secondary: '#ffffff',
          duration: 0.34
        });
        this.emitBurst(ev.x, ev.y, 14, 90, 290, 4, 8, 0.2, 0.42, ['#fff8c4', '#ffd447'], 'spark');
        break;

      case 'melee_slash':
        this.pushEffect({
          kind: 'melee_slash',
          x: ev.x,
          y: ev.y,
          dirX: ev.dirX ?? 1,
          dirY: ev.dirY ?? 0,
          color: ev.champion === 'lee_sin' ? '#ffbc5e' : '#e6f2ff',
          secondary: ev.champion === 'lee_sin' ? '#ff7c3a' : '#f4d36e',
          duration: 0.22,
          champion: ev.champion
        });
        break;

      case 'lee_q2_dash':
        this.pushEffect({
          kind: 'dash_trail',
          x: ev.x,
          y: ev.y,
          toX: ev.toX ?? ev.x,
          toY: ev.toY ?? ev.y,
          color: '#63e8ff',
          secondary: '#ffffff',
          duration: 0.38
        });
        this.emitBurst(ev.toX ?? ev.x, ev.toY ?? ev.y, 14, 80, 260, 4, 8, 0.18, 0.36, ['#9bf3ff', '#ffffff', '#39b8e6'], 'spark');
        break;

      case 'lee_w_dash':
        this.pushEffect({
          kind: 'dash_trail',
          x: ev.x,
          y: ev.y,
          toX: ev.toX ?? ev.x,
          toY: ev.toY ?? ev.y,
          color: '#ffe082',
          secondary: '#fff9e0',
          duration: 0.32
        });
        this.emitBurst(ev.toX ?? ev.x, ev.toY ?? ev.y, 10, 60, 180, 4, 7, 0.2, 0.35, ['#ffe082', '#fff9e0'], 'dot');
        break;

      case 'lee_e_slam':
        this.pushEffect({
          kind: 'lee_e_slam',
          x: ev.x,
          y: ev.y,
          radius: ev.radius ?? 275,
          color: '#ffbc42',
          secondary: '#ff6f28',
          duration: 0.45
        });
        this.emitBurst(ev.x, ev.y, 22, 120, 360, 4, 9, 0.25, 0.48, ['#ffd46b', '#ff8c3a', '#c9a675'], 'spark');
        break;

      case 'lee_r_kick':
        this.pushEffect({
          kind: 'lee_r_kick',
          x: ev.x,
          y: ev.y,
          dirX: ev.dirX ?? 1,
          dirY: ev.dirY ?? 0,
          color: '#ff8a2a',
          secondary: '#fff0a6',
          duration: 0.46
        });
        this.emitBurst(
          ev.x,
          ev.y,
          24,
          180,
          520,
          5,
          11,
          0.25,
          0.52,
          ['#fff0a6', '#ff9e32', '#ff4d28'],
          'spark',
          0,
          Math.atan2(ev.dirY ?? 0, ev.dirX ?? 1),
          1.1
        );
        break;

      case 'ahri_w_cast':
        this.pushEffect({
          kind: 'ahri_w_cast',
          x: ev.x,
          y: ev.y,
          color: '#7ef2ff',
          secondary: '#ffffff',
          duration: 0.45
        });
        this.emitBurst(ev.x, ev.y, 12, 70, 210, 4, 8, 0.22, 0.4, ['#7ef2ff', '#ffffff', '#c599ff'], 'star');
        break;

      case 'ahri_r_dash':
        this.pushEffect({
          kind: 'dash_trail',
          x: ev.x,
          y: ev.y,
          toX: ev.toX ?? ev.x,
          toY: ev.toY ?? ev.y,
          color: '#63e8ff',
          secondary: '#d4a6ff',
          duration: 0.44
        });
        this.emitBurst(ev.x, ev.y, 8, 40, 140, 4, 7, 0.22, 0.42, ['#7ef2ff', '#d4a6ff'], 'star');
        this.emitBurst(ev.toX ?? ev.x, ev.toY ?? ev.y, 12, 80, 240, 4, 8, 0.22, 0.4, ['#ffffff', '#7ef2ff', '#ff99d6'], 'star');
        break;

      case 'ezreal_e_blink':
        this.pushEffect({
          kind: 'ezreal_e_blink',
          x: ev.x,
          y: ev.y,
          toX: ev.toX ?? ev.x,
          toY: ev.toY ?? ev.y,
          color: '#ffe26a',
          secondary: '#7ef2ff',
          duration: 0.36
        });
        this.emitBurst(ev.x, ev.y, 10, 60, 190, 3, 7, 0.18, 0.34, ['#ffe26a', '#7ef2ff'], 'star');
        this.emitBurst(ev.toX ?? ev.x, ev.toY ?? ev.y, 12, 70, 230, 4, 8, 0.18, 0.36, ['#fff6b8', '#ffe26a', '#7ef2ff'], 'star');
        break;

      case 'ezreal_w_pop':
        this.pushEffect({
          kind: 'ezreal_w_pop',
          x: ev.x,
          y: ev.y,
          color: '#ffe26a',
          secondary: '#6ce8ff',
          duration: 0.4
        });
        this.emitBurst(ev.x, ev.y, 18, 110, 320, 4, 9, 0.24, 0.46, ['#fff7b8', '#ffd84d', '#6ce8ff'], 'star');
        break;

      case 'lux_e_detonate':
        this.pushEffect({
          kind: 'lux_e_detonate',
          x: ev.x,
          y: ev.y,
          radius: ev.radius ?? 260,
          color: '#fff8c4',
          secondary: '#8fd8ff',
          duration: 0.46
        });
        this.emitBurst(ev.x, ev.y, 26, 140, 420, 5, 11, 0.28, 0.56, ['#ffffff', '#fff29c', '#9be4ff', '#ffb3e6'], 'star');
        break;

      case 'lux_p_pop':
        this.pushEffect({
          kind: 'lux_p_pop',
          x: ev.x,
          y: ev.y,
          color: '#fff8c4',
          secondary: '#ffe26a',
          duration: 0.34
        });
        this.emitBurst(ev.x, ev.y, 10, 70, 220, 4, 8, 0.2, 0.36, ['#ffffff', '#fff099'], 'star');
        break;

      case 'flash_blink':
        this.pushEffect({
          kind: 'flash_blink',
          x: ev.x,
          y: ev.y,
          toX: ev.toX ?? ev.x,
          toY: ev.toY ?? ev.y,
          color: '#ffeb70',
          secondary: '#fffde0',
          duration: 0.36
        });
        this.emitBurst(ev.x, ev.y, 12, 80, 260, 4, 8, 0.2, 0.38, ['#fffde0', '#ffe45e'], 'star');
        this.emitBurst(ev.toX ?? ev.x, ev.toY ?? ev.y, 14, 90, 290, 4, 9, 0.2, 0.4, ['#fffde0', '#ffe45e'], 'star');
        break;

      case 'ignite_cast':
        this.pushEffect({
          kind: 'ignite_cast',
          x: ev.x,
          y: ev.y,
          color: '#ff6e32',
          secondary: '#ffd452',
          duration: 0.42
        });
        this.emitBurst(ev.x, ev.y, 16, 60, 210, 5, 10, 0.24, 0.48, ['#ffd452', '#ff6e32', '#ff3030'], 'dot', -80);
        break;

      case 'heal_burst':
        this.pushEffect({
          kind: 'heal_burst',
          x: ev.x,
          y: ev.y,
          color: '#57f29c',
          secondary: '#fff5b8',
          duration: 0.62
        });
        this.emitBurst(ev.x, ev.y, 18, 45, 190, 4, 9, 0.35, 0.65, ['#57f29c', '#baffd4', '#fff5b8'], 'star', -120);
        break;

      case 'exhaust_cast':
        this.pushEffect({
          kind: 'exhaust_cast',
          x: ev.x,
          y: ev.y,
          color: '#e8a238',
          secondary: '#593310',
          duration: 0.46
        });
        this.emitBurst(ev.x, ev.y, 14, 50, 175, 4, 8, 0.24, 0.48, ['#f2b84b', '#b86e20', '#4a2b10'], 'dot', 40);
        break;

      case 'ghost_cast':
        this.pushEffect({
          kind: 'ghost_cast',
          x: ev.x,
          y: ev.y,
          color: '#7ee0ff',
          secondary: '#ffffff',
          duration: 0.5
        });
        this.emitBurst(ev.x, ev.y, 16, 80, 240, 4, 9, 0.28, 0.52, ['#7ee0ff', '#d4f6ff', '#ffffff'], 'spark');
        break;

      case 'smite_bolt':
        this.pushEffect({
          kind: 'smite_bolt',
          x: ev.x,
          y: ev.y,
          color: '#ffea68',
          secondary: '#ffffff',
          duration: 0.42
        });
        this.emitBurst(ev.x, ev.y, 18, 110, 320, 4, 9, 0.2, 0.42, ['#ffffff', '#ffe868', '#ffad32'], 'spark');
        break;

      case 'level_up':
        this.pushEffect({
          kind: 'level_up',
          x: ev.x,
          y: ev.y,
          color: '#ffe478',
          secondary: '#fffbe0',
          duration: 0.9
        });
        this.emitBurst(ev.x, ev.y, 20, 40, 170, 4, 8, 0.45, 0.85, ['#fffbe0', '#ffe478', '#f0a832'], 'star', -140);
        break;

      case 'zhonya_stasis':
        this.pushEffect({
          kind: 'zhonya_stasis',
          x: ev.x,
          y: ev.y,
          color: '#ffd84d',
          secondary: '#fff7c2',
          duration: 0.7
        });
        this.emitBurst(ev.x, ev.y, 16, 40, 170, 4, 8, 0.3, 0.65, ['#ffd84d', '#fff7c2', '#f5a623'], 'star');
        break;

      case 'ga_revive':
        this.addShake(5);
        this.pushEffect({
          kind: 'ga_revive',
          x: ev.x,
          y: ev.y,
          color: '#ffe278',
          secondary: '#ffffff',
          duration: 0.85
        });
        this.emitBurst(ev.x, ev.y, 26, 90, 320, 5, 10, 0.35, 0.75, ['#ffffff', '#ffe278', '#f5b832'], 'star', -60);
        break;

      case 'darius_q_swing':
        this.pushEffect({
          kind: 'darius_q_swing',
          x: ev.x,
          y: ev.y,
          radius: ev.radius ?? 310,
          color: '#ff3b3b',
          secondary: '#ffd4c4',
          duration: 0.36
        });
        this.emitBurst(ev.x, ev.y, 18, 120, 310, 4, 8, 0.18, 0.35, ['#ff3b3b', '#b81414', '#ffb8a0'], 'spark');
        break;

      case 'darius_e_pull':
        this.pushEffect({
          kind: 'darius_e_pull',
          x: ev.x,
          y: ev.y,
          dirX: ev.dirX ?? 1,
          dirY: ev.dirY ?? 0,
          color: '#ff4848',
          secondary: '#ffe0d4',
          duration: 0.32
        });
        this.emitBurst(ev.x, ev.y, 12, 90, 260, 4, 7, 0.18, 0.32, ['#ff4848', '#b81c1c'], 'spark');
        break;

      case 'darius_r_dunk':
        this.addShake(8);
        this.pushEffect({
          kind: 'darius_r_dunk',
          x: ev.x,
          y: ev.y,
          color: '#e62222',
          secondary: '#ffb3a3',
          duration: 0.58
        });
        this.emitBurst(ev.x, ev.y, 32, 130, 460, 5, 12, 0.28, 0.62, ['#ff2a2a', '#990e0e', '#ffd4c4'], 'spark');
        break;

      case 'yi_q_alpha':
        this.pushEffect({
          kind: 'yi_q_alpha',
          x: ev.x,
          y: ev.y,
          toX: ev.toX ?? ev.x,
          toY: ev.toY ?? ev.y,
          color: '#7ef2ff',
          secondary: '#ffe985',
          duration: 0.32
        });
        this.emitBurst(ev.toX ?? ev.x, ev.toY ?? ev.y, 14, 110, 340, 4, 8, 0.16, 0.32, ['#7ef2ff', '#ffffff', '#ffe985'], 'spark');
        break;

      case 'yasuo_q_thrust':
        this.pushEffect({
          kind: 'yasuo_q_thrust',
          x: ev.x,
          y: ev.y,
          dirX: ev.dirX ?? 1,
          dirY: ev.dirY ?? 0,
          color: '#a8f0ff',
          secondary: '#ffffff',
          duration: 0.26
        });
        this.emitBurst(ev.x + (ev.dirX ?? 1) * 140, ev.y + (ev.dirY ?? 0) * 140, 10, 80, 250, 3, 7, 0.15, 0.28, ['#c4f5ff', '#ffffff'], 'spark');
        break;

      case 'yasuo_q_circle':
        this.pushEffect({
          kind: 'yasuo_q_circle',
          x: ev.x,
          y: ev.y,
          radius: ev.radius ?? 220,
          color: '#9ef0ff',
          secondary: '#ffffff',
          duration: 0.3
        });
        this.emitBurst(ev.x, ev.y, 16, 120, 300, 4, 8, 0.18, 0.32, ['#9ef0ff', '#ffffff'], 'spark');
        break;

      case 'yasuo_r_slashes':
        this.addShake(6.5);
        this.pushEffect({
          kind: 'yasuo_r_slashes',
          x: ev.x,
          y: ev.y,
          color: '#9ef0ff',
          secondary: '#ffffff',
          duration: 0.6
        });
        this.emitBurst(ev.x, ev.y, 26, 120, 380, 4, 10, 0.22, 0.5, ['#a8f0ff', '#ffffff', '#52b8e8'], 'spark');
        break;

      case 'jinx_r_boom':
        this.addShake(8.5);
        this.pushEffect({
          kind: 'jinx_r_boom',
          x: ev.x,
          y: ev.y,
          radius: ev.radius ?? 280,
          color: '#ff4eb8',
          secondary: '#4ef2ff',
          duration: 0.64
        });
        this.emitBurst(ev.x, ev.y, 34, 150, 520, 5, 13, 0.3, 0.68, ['#ff4eb8', '#4ef2ff', '#fff59c', '#ffffff'], 'star');
        break;

      case 'thresh_e_flay':
        this.pushEffect({
          kind: 'thresh_e_flay',
          x: ev.x,
          y: ev.y,
          dirX: ev.dirX ?? 1,
          dirY: ev.dirY ?? 0,
          color: '#2ef5a8',
          secondary: '#c8ffe8',
          duration: 0.34
        });
        this.emitBurst(ev.x, ev.y, 14, 90, 280, 4, 8, 0.18, 0.34, ['#2ef5a8', '#0d8c60', '#c8ffe8'], 'spark');
        break;

      case 'thresh_r_box':
        this.addShake(4.5);
        this.pushEffect({
          kind: 'thresh_r_box',
          x: ev.x,
          y: ev.y,
          radius: ev.radius ?? 275,
          color: '#2ef5a8',
          secondary: '#0d8c60',
          duration: 0.52
        });
        this.emitBurst(ev.x, ev.y, 20, 90, 290, 4, 9, 0.25, 0.5, ['#2ef5a8', '#b8ffe0', '#0a6e4c'], 'star');
        break;

      case 'plate_break':
        this.addShake(3.5);
        this.pushEffect({
          kind: 'plate_break',
          x: ev.x,
          y: ev.y,
          color: '#ffd24d',
          secondary: '#fff6c2',
          duration: 0.5
        });
        this.emitBurst(ev.x, ev.y, 18, 100, 320, 4, 9, 0.28, 0.55, ['#ffd24d', '#f5a623', '#fff6c2'], 'spark');
        break;

      case 'locket_shield':
        this.pushEffect({ kind: 'locket_shield', x: ev.x, y: ev.y, radius: ev.radius ?? 650, color: '#ffe478', secondary: '#ffffff', duration: 0.55 });
        this.emitBurst(ev.x, ev.y, 16, 90, 260, 4, 8, 0.25, 0.5, ['#ffe478', '#ffffff'], 'star');
        break;

      case 'banshee_pop':
        this.pushEffect({ kind: 'banshee_pop', x: ev.x, y: ev.y, color: '#b478ff', secondary: '#f2e0ff', duration: 0.36 });
        this.emitBurst(ev.x, ev.y, 12, 80, 240, 4, 7, 0.18, 0.34, ['#b478ff', '#e8c4ff'], 'star');
        break;

      case 'kraken_proc':
        this.pushEffect({ kind: 'kraken_proc', x: ev.x, y: ev.y, color: '#4ef2ff', secondary: '#fff6c2', duration: 0.3 });
        this.emitBurst(ev.x, ev.y, 12, 100, 280, 3, 7, 0.15, 0.3, ['#4ef2ff', '#ffffff'], 'spark');
        break;

      case 'ludens_proc':
        this.pushEffect({ kind: 'ludens_proc', x: ev.x, y: ev.y, radius: ev.radius ?? 320, color: '#c07aff', secondary: '#7ef2ff', duration: 0.4 });
        this.emitBurst(ev.x, ev.y, 14, 90, 290, 4, 8, 0.2, 0.38, ['#c07aff', '#7ef2ff', '#ffffff'], 'star');
        break;

      case 'sunfire_pulse':
        this.pushEffect({ kind: 'sunfire_pulse', x: ev.x, y: ev.y, radius: ev.radius ?? 260, color: '#ff8e32', secondary: '#ffd859', duration: 0.42 });
        break;

      case 'elder_execute':
        this.addShake(7.5);
        this.pushEffect({ kind: 'elder_execute', x: ev.x, y: ev.y, color: '#fff4c4', secondary: '#ff6e32', duration: 0.62 });
        this.emitBurst(ev.x, ev.y, 26, 120, 440, 5, 11, 0.25, 0.58, ['#ffffff', '#ffe478', '#ff6e32'], 'star');
        break;

      case 'fountain_laser':
        this.pushEffect({ kind: 'fountain_laser', x: ev.x, y: ev.y, toX: ev.toX ?? ev.x, toY: ev.toY ?? ev.y, color: ev.team === 'blue' ? '#60d7ff' : '#ff5555', secondary: '#ffffff', duration: 0.35 });
        break;

      case 'herald_charge':
        this.addShake(6);
        this.pushEffect({ kind: 'herald_charge', x: ev.x, y: ev.y, toX: ev.toX ?? ev.x, toY: ev.toY ?? ev.y, color: '#a864ff', secondary: '#e4c4ff', duration: 0.6 });
        break;
    }
  }

  public update(dtSec: number): void {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    if (this.shakeIntensity > 0) {
      this.shakeIntensity *= Math.pow(0.015, dt);
      if (this.shakeIntensity < 0.15) this.shakeIntensity = 0;
    }

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i]!;
      e.age += dt;
      if (e.age >= e.duration) this.effects.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
    }
  }

  public renderUnder(ctx: CanvasRenderingContext2D): void {
    for (const e of this.effects) {
      const t = e.age / e.duration;
      const inv = 1 - t;
      ctx.save();
      if (e.kind === 'lee_e_slam') {
        const rad = (e.radius ?? 275) * (0.25 + 0.75 * easeOutCubic(t));
        ctx.globalAlpha = inv * 0.9;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 10 * inv + 2;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();

        // Radial ground fracture lines
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 4 * inv;
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + 0.2;
          ctx.beginPath();
          ctx.moveTo(e.x + Math.cos(a) * 28, e.y + Math.sin(a) * 28);
          ctx.lineTo(e.x + Math.cos(a + 0.08) * rad * 0.65, e.y + Math.sin(a + 0.08) * rad * 0.65);
          ctx.lineTo(e.x + Math.cos(a - 0.06) * rad * 0.92, e.y + Math.sin(a - 0.06) * rad * 0.92);
          ctx.stroke();
        }
      } else if (e.kind === 'lux_e_detonate') {
        const rad = (e.radius ?? 260) * (0.2 + 0.9 * easeOutCubic(t));
        const grad = ctx.createRadialGradient(e.x, e.y, 10, e.x, e.y, rad);
        grad.addColorStop(0, `rgba(255,255,240,${inv * 0.85})`);
        grad.addColorStop(0.55, `rgba(255,236,130,${inv * 0.45})`);
        grad.addColorStop(0.85, `rgba(140,220,255,${inv * 0.25})`);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(255,250,200,${inv})`;
        ctx.lineWidth = 7 * inv;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'level_up') {
        const rad = 32 + easeOutCubic(t) * 95;
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 6 * inv + 1;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'dash_trail' && e.toX !== undefined && e.toY !== undefined) {
        // Luminous dash ribbon + afterimage ghosts
        ctx.globalAlpha = inv * 0.65;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 34 * inv + 4;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.toX, e.toY); ctx.stroke();
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 10 * inv;
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.toX, e.toY); ctx.stroke();
        for (let i = 0; i < 4; i++) {
          const f = i / 3;
          const gx = e.x + (e.toX - e.x) * f;
          const gy = e.y + (e.toY - e.y) * f;
          ctx.globalAlpha = inv * (0.18 + f * 0.25);
          ctx.fillStyle = e.color;
          ctx.beginPath(); ctx.arc(gx, gy, 24 - (1 - f) * 5, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  public renderOver(ctx: CanvasRenderingContext2D): void {
    for (const e of this.effects) {
      const t = e.age / e.duration;
      const inv = 1 - t;
      ctx.save();

      if (e.kind === 'garen_r_sword') {
        // Falling giant golden Demacian broadsword!
        const impactAt = 0.26;
        const dropT = Math.min(1, t / impactAt);
        const dropY = e.y - (1 - dropT * dropT) * 340;
        const fade = t < impactAt ? 1 : Math.max(0, 1 - (t - impactAt) / (1 - impactAt));

        // Vertical golden light pillar
        const pillarGrad = ctx.createLinearGradient(e.x - 56, e.y, e.x + 56, e.y);
        pillarGrad.addColorStop(0, 'rgba(255,220,90,0)');
        pillarGrad.addColorStop(0.5, `rgba(255,244,170,${fade * 0.65})`);
        pillarGrad.addColorStop(1, 'rgba(255,220,90,0)');
        ctx.fillStyle = pillarGrad;
        ctx.fillRect(e.x - 56, e.y - 360, 112, 390);

        if (t >= impactAt) {
          const it = (t - impactAt) / (1 - impactAt);
          const rad = 28 + easeOutCubic(it) * 145;
          ctx.strokeStyle = `rgba(255,232,110,${1 - it})`;
          ctx.lineWidth = 10 * (1 - it) + 1;
          ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
        }

        // Giant broadsword silhouette
        ctx.globalAlpha = fade;
        ctx.translate(e.x, dropY);
        ctx.shadowColor = '#ffd84d';
        ctx.shadowBlur = 24;
        // Blade
        ctx.fillStyle = '#fff9db';
        ctx.strokeStyle = '#e5a92b';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, 10);
        ctx.lineTo(-22, -45);
        ctx.lineTo(-17, -210);
        ctx.lineTo(17, -210);
        ctx.lineTo(22, -45);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Crossguard
        ctx.fillStyle = '#f2c14e';
        ctx.beginPath(); ctx.roundRect(-52, -225, 104, 22, 6); ctx.fill(); ctx.stroke();
        // Hilt & pommel
        ctx.fillRect(-10, -278, 20, 56);
        ctx.beginPath(); ctx.arc(0, -284, 15, 0, Math.PI * 2); ctx.fill();
      } else if (e.kind === 'garen_q_hit' || e.kind === 'melee_slash') {
        const ang = Math.atan2(e.dirY ?? 0, e.dirX ?? 1);
        ctx.translate(e.x, e.y);
        ctx.rotate(ang);
        ctx.globalAlpha = inv;
        const rad = e.kind === 'garen_q_hit' ? 78 : 54;
        const sweep = e.kind === 'garen_q_hit' ? 1.55 : 1.15;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = (e.kind === 'garen_q_hit' ? 18 : 11) * inv;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, rad, -sweep + t * 0.9, sweep * 0.65 + t * 0.9);
        ctx.stroke();
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = (e.kind === 'garen_q_hit' ? 6 : 4) * inv;
        ctx.beginPath();
        ctx.arc(0, 0, rad - 3, -sweep * 0.7 + t * 0.9, sweep * 0.45 + t * 0.9);
        ctx.stroke();
      } else if (e.kind === 'lee_r_kick') {
        const ang = Math.atan2(e.dirY ?? 0, e.dirX ?? 1);
        ctx.translate(e.x, e.y);
        ctx.rotate(ang);
        ctx.globalAlpha = inv;
        const distOut = 20 + easeOutCubic(t) * 140;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 14 * inv;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(distOut * 0.2, 0, distOut * 0.75, -0.85, 0.85); ctx.stroke();
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 6 * inv;
        ctx.beginPath(); ctx.arc(distOut * 0.3, 0, distOut * 0.52, -0.65, 0.65); ctx.stroke();
      } else if (e.kind === 'ahri_w_cast') {
        ctx.globalAlpha = inv;
        for (let i = 0; i < 3; i++) {
          const a = t * 5 + (i * Math.PI * 2) / 3;
          const r = 36 + t * 44;
          const px = e.x + Math.cos(a) * r;
          const py = e.y + Math.sin(a) * r;
          ctx.fillStyle = e.color;
          ctx.beginPath(); ctx.arc(px, py, 12 * inv + 3, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.arc(px, py, 5 * inv + 1, 0, Math.PI * 2); ctx.fill();
        }
      } else if (e.kind === 'ezreal_e_blink' || e.kind === 'flash_blink') {
        const points = [
          { x: e.x, y: e.y, r: 22 + easeOutCubic(t) * 62 },
          { x: e.toX ?? e.x, y: e.toY ?? e.y, r: 16 + easeOutCubic(t) * 70 }
        ];
        if (e.kind === 'ezreal_e_blink' && e.toX !== undefined && e.toY !== undefined) {
          ctx.globalAlpha = inv * 0.65;
          ctx.strokeStyle = e.secondary;
          ctx.lineWidth = 4 * inv;
          ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.toX, e.toY); ctx.stroke();
        }
        for (const pt of points) {
          ctx.globalAlpha = inv;
          ctx.strokeStyle = e.color;
          ctx.lineWidth = 6 * inv + 1;
          ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.stroke();
          drawFourPointStar(ctx, pt.x, pt.y, 26 * inv + 6, e.secondary);
        }
      } else if (e.kind === 'ezreal_w_pop') {
        const rad = 18 + easeOutCubic(t) * 88;
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 8 * inv + 1;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 4 * inv;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad * 0.72, 0, Math.PI * 2); ctx.stroke();
        drawFourPointStar(ctx, e.x, e.y, 38 * inv, '#fff9d6');
      } else if (e.kind === 'lux_p_pop') {
        ctx.globalAlpha = inv;
        drawFourPointStar(ctx, e.x, e.y, 44 * (0.4 + 0.8 * easeOutCubic(t)), e.color);
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 4 * inv;
        ctx.beginPath(); ctx.arc(e.x, e.y, 22 + t * 38, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'lux_r_beam') {
        const ang = Math.atan2(e.dirY ?? 0, e.dirX ?? 1);
        const len = e.length ?? 2400;
        const hw = (e.halfWidth ?? 55) * (0.65 + 0.65 * Math.sin(t * Math.PI));
        ctx.translate(e.x, e.y);
        ctx.rotate(ang);
        ctx.globalAlpha = Math.pow(inv, 0.7);
        // Outer soft rainbow-crimson halo
        ctx.fillStyle = 'rgba(255, 110, 128, 0.52)';
        ctx.fillRect(0, -hw * 1.45, len, hw * 2.9);
        // Vivid gold middle beam
        ctx.fillStyle = 'rgba(255, 228, 108, 0.88)';
        ctx.fillRect(0, -hw * 0.92, len, hw * 1.84);
        // Blinding white core
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, -hw * 0.42, len, hw * 0.84);
        // Muzzle flare star
        drawFourPointStar(ctx, 0, 0, hw * 2.2, '#ffffff');
      } else if (e.kind === 'smite_bolt') {
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 14 * inv + 3;
        ctx.shadowColor = '#ffd84d';
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(e.x - 16, e.y - 340);
        ctx.lineTo(e.x + 18, e.y - 240);
        ctx.lineTo(e.x - 14, e.y - 140);
        ctx.lineTo(e.x + 10, e.y - 55);
        ctx.lineTo(e.x, e.y);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5 * inv + 1;
        ctx.stroke();
        ctx.beginPath(); ctx.arc(e.x, e.y, 18 + easeOutCubic(t) * 62, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'ignite_cast') {
        const rad = 20 + easeOutCubic(t) * 52;
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 7 * inv;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'heal_burst') {
        const rad = 24 + easeOutCubic(t) * 78;
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 7 * inv + 1;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = e.secondary;
        const cw = 8 * inv + 3;
        const ch = 26 * (0.6 + 0.5 * easeOutCubic(t));
        ctx.fillRect(e.x - cw / 2, e.y - ch / 2 - t * 24, cw, ch);
        ctx.fillRect(e.x - ch / 2, e.y - cw / 2 - t * 24, ch, cw);
      } else if (e.kind === 'exhaust_cast') {
        const rad = 74 - easeOutCubic(t) * 42;
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 8 * inv + 2;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(e.x - 24, e.y - 24); ctx.lineTo(e.x + 24, e.y + 24); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(e.x + 24, e.y - 24); ctx.lineTo(e.x - 24, e.y + 24); ctx.stroke();
      } else if (e.kind === 'ghost_cast') {
        const rad = 20 + easeOutCubic(t) * 72;
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 6 * inv + 1;
        ctx.setLineDash([16, 12]);
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, t * 4, t * 4 + Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      } else if (e.kind === 'level_up') {
        const g = ctx.createLinearGradient(e.x - 40, e.y, e.x + 40, e.y);
        g.addColorStop(0, 'rgba(255,224,102,0)');
        g.addColorStop(0.5, `rgba(255,244,176,${inv * 0.55})`);
        g.addColorStop(1, 'rgba(255,224,102,0)');
        ctx.fillStyle = g;
        ctx.fillRect(e.x - 40, e.y - 240, 80, 260);
      } else if (e.kind === 'zhonya_stasis' || e.kind === 'ga_revive') {
        const rad = 28 + easeOutCubic(t) * (e.kind === 'ga_revive' ? 110 : 72);
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = (e.kind === 'ga_revive' ? 10 : 6) * inv + 2;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
        if (e.kind === 'ga_revive') {
          ctx.fillStyle = `rgba(255,232,120,${inv * 0.45})`;
          ctx.beginPath();
          ctx.ellipse(e.x - 42 - t * 22, e.y - 18, 36, 12, -0.45, 0, Math.PI * 2);
          ctx.ellipse(e.x + 42 + t * 22, e.y - 18, 36, 12, 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (e.kind === 'darius_q_swing') {
        const rad = e.radius ?? 310;
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 34 * inv + 6;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad * 0.88, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 6 * inv;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad * 0.96, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'darius_e_pull') {
        const ang = Math.atan2(e.dirY ?? 0, e.dirX ?? 1);
        ctx.translate(e.x, e.y);
        ctx.rotate(ang);
        ctx.globalAlpha = inv;
        ctx.fillStyle = `rgba(255,60,60,${inv * 0.3})`;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 390, -0.48, 0.48); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 10 * inv;
        ctx.beginPath(); ctx.arc(0, 0, 380 * (1 - t * 0.55), -0.48, 0.48); ctx.stroke();
      } else if (e.kind === 'darius_r_dunk') {
        const impact = Math.min(1, t / 0.25);
        const rad = 24 + easeOutCubic(t) * 165;
        ctx.globalAlpha = inv;
        const g = ctx.createLinearGradient(e.x - 45, e.y, e.x + 45, e.y);
        g.addColorStop(0, 'rgba(220,20,20,0)');
        g.addColorStop(0.5, `rgba(255,60,40,${inv * 0.72})`);
        g.addColorStop(1, 'rgba(220,20,20,0)');
        ctx.fillStyle = g;
        ctx.fillRect(e.x - 45, e.y - 300 * (1 - impact * 0.3), 90, 320);
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 12 * inv + 2;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'yi_q_alpha' && e.toX !== undefined && e.toY !== undefined) {
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 10 * inv + 2;
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.toX, e.toY); ctx.stroke();
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 4 * inv;
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.toX, e.toY); ctx.stroke();
      } else if (e.kind === 'yasuo_q_thrust') {
        const ang = Math.atan2(e.dirY ?? 0, e.dirX ?? 1);
        ctx.translate(e.x, e.y);
        ctx.rotate(ang);
        ctx.globalAlpha = inv;
        const len = 340 * (0.45 + 0.55 * easeOutCubic(t));
        ctx.fillStyle = e.color;
        ctx.beginPath(); ctx.moveTo(10, -14 * inv); ctx.lineTo(len, 0); ctx.lineTo(10, 14 * inv); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 4 * inv;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();
      } else if (e.kind === 'yasuo_q_circle') {
        const rad = (e.radius ?? 220) * (0.3 + 0.7 * easeOutCubic(t));
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 14 * inv + 2;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, t * 4, t * 4 + Math.PI * 1.75); ctx.stroke();
      } else if (e.kind === 'yasuo_r_slashes') {
        ctx.translate(e.x, e.y);
        ctx.globalAlpha = inv;
        for (let i = 0; i < 6; i++) {
          const a = i * 1.05 + t * 5;
          ctx.strokeStyle = i % 2 === 0 ? e.color : e.secondary;
          ctx.lineWidth = 6 * inv + 1;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * -95, Math.sin(a) * -95);
          ctx.lineTo(Math.cos(a) * 95, Math.sin(a) * 95);
          ctx.stroke();
        }
      } else if (e.kind === 'jinx_r_boom') {
        const rad = (e.radius ?? 280) * (0.18 + 0.9 * easeOutCubic(t));
        const grad = ctx.createRadialGradient(e.x, e.y, 12, e.x, e.y, rad);
        grad.addColorStop(0, `rgba(255,255,255,${inv * 0.9})`);
        grad.addColorStop(0.35, `rgba(255,78,184,${inv * 0.7})`);
        grad.addColorStop(0.75, `rgba(78,242,255,${inv * 0.45})`);
        grad.addColorStop(1, 'rgba(78,242,255,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(255,245,156,${inv})`;
        ctx.lineWidth = 8 * inv + 1;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad * 0.92, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'thresh_e_flay') {
        const ang = Math.atan2(e.dirY ?? 0, e.dirX ?? 1);
        ctx.translate(e.x, e.y);
        ctx.rotate(ang);
        ctx.globalAlpha = inv;
        const shift = -130 + t * 260;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 14 * inv + 2;
        ctx.beginPath(); ctx.moveTo(shift, -110); ctx.lineTo(shift, 110); ctx.stroke();
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 5 * inv;
        ctx.beginPath(); ctx.moveTo(shift + 12, -95); ctx.lineTo(shift + 12, 95); ctx.stroke();
      } else if (e.kind === 'thresh_r_box') {
        const rad = (e.radius ?? 275) * (0.55 + 0.45 * easeOutCubic(t));
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 8 * inv + 2;
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
          const px = e.x + Math.cos(a) * rad;
          const py = e.y + Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      } else if (e.kind === 'plate_break') {
        const rad = 18 + easeOutCubic(t) * 78;
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 7 * inv + 1;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'locket_shield' || e.kind === 'ludens_proc' || e.kind === 'sunfire_pulse') {
        const maxR = e.radius ?? 260;
        const rad = 24 + easeOutCubic(t) * (maxR - 24);
        ctx.globalAlpha = inv * 0.72;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = (e.kind === 'sunfire_pulse' ? 8 : 6) * inv + 2;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'banshee_pop' || e.kind === 'kraken_proc') {
        const rad = 18 + easeOutCubic(t) * 62;
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 6 * inv + 1;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
      } else if (e.kind === 'elder_execute') {
        const rad = 22 + easeOutCubic(t) * 145;
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 10 * inv + 2;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, Math.PI * 2); ctx.stroke();
        drawFourPointStar(ctx, e.x, e.y, 70 * (0.4 + 0.7 * inv), e.secondary);
      } else if ((e.kind === 'fountain_laser' || e.kind === 'herald_charge') && e.toX !== undefined && e.toY !== undefined) {
        ctx.globalAlpha = inv;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = (e.kind === 'fountain_laser' ? 16 : 22) * inv + 3;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.toX, e.toY); ctx.stroke();
        ctx.strokeStyle = e.secondary;
        ctx.lineWidth = 5 * inv;
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.toX, e.toY); ctx.stroke();
      }

      ctx.restore();
    }

    // Particles
    for (const p of this.particles) {
      const t = p.life / p.maxLife;
      const inv = 1 - t;
      ctx.save();
      ctx.globalAlpha = p.alpha * inv;
      if (p.shape === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size * 0.55;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
        ctx.stroke();
      } else if (p.shape === 'star') {
        drawFourPointStar(ctx, p.x, p.y, p.size * (0.7 + inv * 0.6), p.color);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * inv + 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function drawFourPointStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? r : r * 0.28;
    const px = x + Math.cos(a) * rad;
    const py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

import type { PingKind } from '@glasswake/shared';

/** Procedural Web Audio API SFX synthesizer for League 2D. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  public muted = false;
  public volume = 0.7;

  private ensure(): AudioContext | null {
    if (this.muted || this.volume <= 0) return null;
    if (!this.ctx && typeof AudioContext !== 'undefined') this.ctx = new AudioContext();
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private tone(freq: number, endFreq: number, dur: number, type: OscillatorType = 'triangle', vol = 0.06): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);
    const scaled = Math.max(0.001, vol * this.volume);
    g.gain.setValueAtTime(scaled, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur);
  }

  public playCast(ab: string): void {
    if (ab === 'r') this.tone(240, 620, 0.28, 'sawtooth', 0.08);
    else if (ab === 'flash') this.tone(900, 320, 0.14, 'sine', 0.08);
    else if (ab === 'heal') {
      this.tone(520, 780, 0.18, 'sine', 0.06);
      setTimeout(() => this.tone(780, 1040, 0.16, 'triangle', 0.05), 75);
    } else if (ab === 'exhaust') this.tone(360, 140, 0.22, 'sawtooth', 0.055);
    else if (ab === 'ghost') this.tone(480, 860, 0.2, 'triangle', 0.06);
    else this.tone(420, 210, 0.11, 'triangle', 0.05);
  }

  public playHit(ranged = false): void {
    this.tone(ranged ? 580 : 210, ranged ? 260 : 90, 0.06, ranged ? 'sine' : 'triangle', 0.032);
  }

  public playLevelUp(): void {
    this.tone(440, 554, 0.14, 'triangle', 0.065);
    setTimeout(() => this.tone(554, 659, 0.14, 'triangle', 0.065), 90);
    setTimeout(() => this.tone(659, 880, 0.22, 'sine', 0.075), 180);
  }

  public playZhonya(): void {
    this.tone(980, 1180, 0.28, 'sine', 0.08);
    setTimeout(() => this.tone(1320, 660, 0.35, 'triangle', 0.06), 60);
  }

  public playLocket(): void {
    this.tone(380, 760, 0.22, 'sine', 0.075);
    setTimeout(() => this.tone(570, 920, 0.2, 'triangle', 0.055), 70);
  }

  public playBansheePop(): void {
    this.tone(760, 220, 0.2, 'sawtooth', 0.06);
  }

  public playElderExecute(): void {
    this.tone(180, 60, 0.32, 'sawtooth', 0.1);
    setTimeout(() => this.tone(620, 90, 0.28, 'square', 0.06), 40);
  }

  public playFountainLaser(): void {
    this.tone(1100, 260, 0.24, 'sawtooth', 0.07);
  }

  public playGold(): void { this.tone(920, 1280, 0.08, 'triangle', 0.045); }
  public playPing(kind?: PingKind): void {
    if (kind === 'danger') {
      this.tone(880, 560, 0.12, 'sawtooth', 0.065);
      setTimeout(() => this.tone(880, 520, 0.14, 'sawtooth', 0.065), 110);
    } else if (kind === 'missing') {
      this.tone(540, 760, 0.11, 'triangle', 0.065);
      setTimeout(() => this.tone(720, 960, 0.14, 'triangle', 0.065), 110);
    } else if (kind === 'omw') {
      this.tone(620, 980, 0.16, 'sine', 0.065);
    } else {
      this.tone(760, 1020, 0.12, 'sine', 0.06);
    }
  }
  public playKill(): void { this.tone(320, 560, 0.22, 'sawtooth', 0.07); }
  public playAggro(): void { this.tone(680, 420, 0.16, 'square', 0.05); }
  public playEnd(win: boolean): void {
    if (win) {
      this.tone(440, 660, 0.3, 'triangle', 0.08);
      setTimeout(() => this.tone(660, 880, 0.4, 'triangle', 0.08), 160);
    } else {
      this.tone(300, 140, 0.45, 'sawtooth', 0.07);
    }
  }
}

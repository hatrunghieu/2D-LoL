import type { PingKind } from '@glasswake/shared';

/** Procedural Web Audio API SFX synthesizer for League 2D. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensure(): AudioContext | null {
    if (this.muted) return null;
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
    g.gain.setValueAtTime(vol, t);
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

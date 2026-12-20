/** Lightweight procedural Web Audio API synthesizer for Glasswake SFX. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      this.ctx = new AudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainLevel = 0.08
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    gain.gain.setValueAtTime(gainLevel, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  public playHit(ranged = false): void {
    if (ranged) this.tone(540, 220, 0.07, 'sine', 0.045);
    else this.tone(180, 75, 0.09, 'sawtooth', 0.05);
  }

  public playCast(ability: 'q' | 'w'): void {
    if (ability === 'q') this.tone(360, 180, 0.14, 'triangle', 0.07);
    else this.tone(280, 480, 0.16, 'sine', 0.06);
  }

  public playRefund(): void {
    this.tone(620, 980, 0.16, 'sine', 0.07);
  }

  public playScrap(): void {
    this.tone(880, 1180, 0.1, 'triangle', 0.06);
  }

  public playTowerAggro(): void {
    this.tone(720, 460, 0.18, 'square', 0.055);
  }

  public playMatchEnd(victory: boolean): void {
    if (victory) {
      this.tone(440, 660, 0.35, 'triangle', 0.09);
      setTimeout(() => this.tone(554, 880, 0.45, 'triangle', 0.09), 140);
    } else {
      this.tone(320, 180, 0.45, 'sawtooth', 0.07);
    }
  }
}

/** Deterministic 32-bit PRNG (Mulberry32) with serializable integer state. */
export class SeededRng {
  private s: number;

  constructor(seed: number) {
    this.s = seed | 0;
  }

  get state(): number {
    return this.s | 0;
  }

  set state(v: number) {
    this.s = v | 0;
  }

  /** Returns unsigned 32-bit integer and advances state. */
  nextUint32(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** Returns float in [0, 1). */
  nextFloat(): number {
    return this.nextUint32() / 4294967296;
  }

  /** Returns integer in [0, max). */
  nextInt(max: number): number {
    if (max <= 0) return 0;
    return Math.floor(this.nextFloat() * max);
  }
}

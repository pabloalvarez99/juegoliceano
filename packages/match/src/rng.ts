/**
 * Deterministic PRNG. The engine must never touch `Math.random()`: two runs of
 * the same seed and the same command sequence have to produce bit-identical
 * states, so every stochastic decision goes through here.
 *
 * mulberry32: 32 bits of state, good enough distribution for gameplay noise,
 * trivially serialisable (a single uint32) and identical on every platform.
 */
export class Rng {
  private s: number;

  constructor(seed: number) {
    // Force a uint32 so a float or a negative seed still behaves.
    this.s = (seed >>> 0) || 0x9e3779b9;
  }

  /** Raw state, for snapshot hashing and reproducing a run mid-match. */
  get state(): number {
    return this.s >>> 0;
  }

  set state(v: number) {
    this.s = v >>> 0;
  }

  /** Uniform in [0, 1). */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform in [a, b). */
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  /** Uniform in [-m, m]. */
  spread(m: number): number {
    return (this.next() * 2 - 1) * m;
  }

  /** Approximately normal, mean 0, std ~= m. Cheap sum of two uniforms. */
  gauss(m: number): number {
    return (this.next() + this.next() - 1) * m;
  }

  /** True with probability p. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  int(n: number): number {
    return Math.floor(this.next() * n) % Math.max(1, n);
  }
}

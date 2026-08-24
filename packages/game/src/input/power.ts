import type { ChargedAction } from './types.js';

export class PowerMeter {
  private kind: ChargedAction['kind'] | null = null;
  private elapsedMs = 0;

  constructor(private readonly fullChargeMs = 900, private readonly minimum = 0.12) {}

  get charging(): boolean { return this.kind !== null; }
  get charge(): number {
    return this.kind ? Math.min(1, this.minimum + this.elapsedMs / this.fullChargeMs) : 0;
  }

  begin(kind: ChargedAction['kind']): void {
    if (this.kind === null) {
      this.kind = kind;
      this.elapsedMs = 0;
    }
  }

  update(dtMs: number): void {
    if (this.kind) this.elapsedMs += Math.max(0, Number.isFinite(dtMs) ? dtMs : 0);
  }

  release(): ChargedAction | null {
    if (!this.kind) return null;
    const action = { kind: this.kind, power: this.charge };
    this.kind = null;
    this.elapsedMs = 0;
    return action;
  }

  cancel(): void {
    this.kind = null;
    this.elapsedMs = 0;
  }
}

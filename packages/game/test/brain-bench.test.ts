import { describe, expect, it } from 'vitest';
import { createBrain } from '../src/brain/index.js';
import { createStubEngine } from '../src/dev/stubEngine.js';
import { testConfig } from './helpers.js';

describe('brain bench', () => {
  it('runs two brains for a simulated match without escaping the pitch', () => {
    const config = { ...testConfig(), halfLengthMs: 45_000 };
    const engine = createStubEngine(config);
    const home = createBrain({ team: 'home', setup: config.home, difficulty: 'hard', seed: 41 });
    const away = createBrain({ team: 'away', setup: config.away, difficulty: 'hard', seed: 42 });

    for (let tick = 0; tick < 5_500; tick++) {
      const snapshot = engine.snapshot();
      const commands = new Map([
        ...home.decide(snapshot, 'home', null),
        ...away.decide(snapshot, 'away', null),
      ]);
      const next = engine.step(commands);
      for (const player of next.players) {
        expect(Number.isFinite(player.pos.x)).toBe(true);
        expect(Number.isFinite(player.pos.z)).toBe(true);
        expect(Math.abs(player.pos.x)).toBeLessThanOrEqual(52);
        expect(Math.abs(player.pos.z)).toBeLessThanOrEqual(34);
      }
    }
    expect(engine.snapshot().phase).toBe('full-time');
  }, 15_000);
});

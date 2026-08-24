import type { CommandMap, MatchSnapshot, PlayerCommand } from '@futbol/core';
import { HALF_LENGTH, HALF_WIDTH } from '@futbol/core';
import { describe, expect, it } from 'vitest';
import { createMatchEngine } from '../src';
import { makeConfig } from './support';

function sillyPolicy(snapshot: MatchSnapshot): CommandMap {
  const result = new Map<string, PlayerCommand>();
  for (const player of snapshot.players) {
    if (!player.onPitch) continue;
    const dx = snapshot.ball.pos.x - player.pos.x;
    const dz = snapshot.ball.pos.z - player.pos.z;
    const distance = Math.hypot(dx, dz) || 1;
    const action = player.hasBall
      ? {
          kind: 'shoot' as const,
          power: 0.82,
          aim: { x: player.team === 'home' ? HALF_LENGTH : -HALF_LENGTH, z: 0 },
        }
      : null;
    result.set(player.id, {
      move: { x: dx / distance, z: dz / distance },
      sprint: true,
      action,
    });
  }
  return result;
}

describe('complete match', () => {
  it('runs two five-minute halves without exceptions or invalid coordinates', () => {
    const engine = createMatchEngine(makeConfig());
    let snapshot = engine.snapshot();
    let validWorld = true;
    for (let ticks = 0; ticks < 50_000 && snapshot.phase !== 'full-time'; ticks++) {
      snapshot = engine.step(sillyPolicy(snapshot));
      validWorld &&= Number.isFinite(snapshot.ball.pos.x) &&
        Number.isFinite(snapshot.ball.pos.y) &&
        Number.isFinite(snapshot.ball.pos.z) &&
        Math.abs(snapshot.ball.pos.x) <= HALF_LENGTH + 2.1 &&
        Math.abs(snapshot.ball.pos.z) <= HALF_WIDTH + 0.2;
      for (const player of snapshot.players) {
        validWorld &&= Number.isFinite(player.pos.x) &&
          Number.isFinite(player.pos.z) &&
          Math.abs(player.pos.x) <= HALF_LENGTH + 3 &&
          Math.abs(player.pos.z) <= HALF_WIDTH + 3;
      }
    }
    expect(validWorld).toBe(true);
    expect(snapshot.phase).toBe('full-time');
    expect(snapshot.period).toBe(2);
    expect(snapshot.clockMs).toBeGreaterThanOrEqual(10 * 60 * 1000);
  }, 60_000);
});

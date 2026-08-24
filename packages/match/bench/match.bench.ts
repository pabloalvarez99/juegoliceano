import type { MatchSnapshot, PlayerCommand } from '@futbol/core';
import { bench, describe } from 'vitest';
import { createMatchEngine } from '../src';
import { makeConfig } from '../test/support';

describe('match engine throughput (ticks per second)', () => {
  const engine = createMatchEngine(makeConfig(30 * 60 * 1000, 77));
  let snapshot: MatchSnapshot = engine.snapshot();
  const commands = new Map<string, PlayerCommand>();
  for (const player of snapshot.players) {
    commands.set(player.id, { move: { x: player.team === 'home' ? 1 : -1, z: 0.2 }, sprint: true, action: null });
  }

  bench('fixed simulation tick', () => {
    snapshot = engine.step(commands);
    if (snapshot.phase === 'full-time') engine.reset(makeConfig(30 * 60 * 1000, 77));
  });
});

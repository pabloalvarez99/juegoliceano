import { describe, expect, it } from 'vitest';
import type { MatchSnapshot, PlayerState } from '@futbol/core';
import { interpolateFrame } from '../src/interpolate.js';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: 'home-7', team: 'home', shirt: 7,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, facing: 0,
    stamina: 1, anim: 'run', animPhase: 0.95,
    hasBall: false, onPitch: true, cards: 0,
    ...overrides,
  };
}

function snapshot(tick: number, p: PlayerState): MatchSnapshot {
  return {
    tick, clockMs: tick * (1000 / 60), period: 1, phase: 'open-play',
    score: { home: 0, away: 0 }, players: [p],
    ball: {
      pos: { x: p.pos.x, y: 0.11, z: p.pos.z },
      vel: { x: p.vel.x, y: 0, z: p.vel.z },
      spin: { x: 0, y: 1, z: 0 }, ownerId: null, lastTouchId: null,
    },
    restart: null, possession: null, events: [],
  };
}

describe('interpolateFrame', () => {
  it('interpolates positions, velocity, ball and time without mutating inputs', () => {
    const previous = snapshot(10, player());
    const next = snapshot(11, player({ pos: { x: 10, z: -4 }, vel: { x: 6, z: -2 }, stamina: 0.8 }));
    const previousCopy = structuredClone(previous);
    const nextCopy = structuredClone(next);
    const frame = interpolateFrame(previous, next, 0.25);
    expect(frame.players[0]).toMatchObject({ x: 2.5, z: -1, vx: 1.5, vz: -0.5, stamina: 0.95 });
    expect(frame.ball.pos).toMatchObject({ x: 2.5, y: 0.11, z: -1 });
    expect(frame.clockMs).toBeCloseTo(previous.clockMs + (next.clockMs - previous.clockMs) * 0.25);
    expect(previous).toEqual(previousCopy);
    expect(next).toEqual(nextCopy);
  });

  it('takes the short path across wrapped angles and animation phases', () => {
    const previous = snapshot(1, player({ facing: Math.PI - 0.1, animPhase: 0.95 }));
    const next = snapshot(2, player({ facing: -Math.PI + 0.1, animPhase: 0.05 }));
    const frame = interpolateFrame(previous, next, 0.5);
    expect(Math.abs(Math.abs(frame.players[0]!.facing) - Math.PI)).toBeLessThan(1e-8);
    expect(frame.players[0]!.animPhase).toBeCloseTo(0);
  });

  it('matches players by id rather than array position', () => {
    const a = player({ id: 'a', pos: { x: -10, z: 0 } });
    const b = player({ id: 'b', pos: { x: 10, z: 0 } });
    const previous = { ...snapshot(1, a), players: [a, b] };
    const next = { ...snapshot(2, b), players: [{ ...b, pos: { x: 12, z: 0 } }, { ...a, pos: { x: -8, z: 0 } }] };
    const frame = interpolateFrame(previous, next, 0.5);
    expect(frame.players.map((p) => [p.id, p.x])).toEqual([['b', 11], ['a', -9]]);
  });
});

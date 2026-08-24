import { BALL_RADIUS } from '@futbol/core';
import { describe, expect, it } from 'vitest';
import { integrateBall } from '../src/ball';
import type { BallSim } from '../src/types';

function ball(overrides: Partial<BallSim> = {}): BallSim {
  return {
    pos: { x: 0, y: BALL_RADIUS, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    spin: { x: 0, y: 0, z: 0 },
    ownerId: null,
    lastTouchId: null,
    lastTouchTeam: null,
    lastTouchTick: -1,
    lastKickerId: null,
    lastKickerTeam: null,
    priorKickerId: null,
    priorKickerTeam: null,
    heldBy: null,
    heldFor: 0,
    restartImmunity: false,
    controlLock: 0,
    ...overrides,
  };
}

describe('ball physics', () => {
  it('curves in the direction dictated by sidespin', () => {
    const b = ball({
      pos: { x: 0, y: 2, z: 0 },
      vel: { x: 24, y: 5, z: 0 },
      spin: { x: 0, y: 65, z: 0 },
    });
    for (let i = 0; i < 60; i++) integrateBall(b, 1 / 60, []);
    expect(b.pos.z).toBeLessThan(-0.2);
  });

  it('does not invent motion for a resting ball', () => {
    const b = ball();
    for (let i = 0; i < 600; i++) integrateBall(b, 1 / 60, []);
    expect(b.pos).toEqual({ x: 0, y: BALL_RADIUS, z: 0 });
    expect(b.vel).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('brings a rolling ball to rest on grass', () => {
    const b = ball({ vel: { x: 10, y: 0, z: 0 } });
    for (let i = 0; i < 300; i++) integrateBall(b, 1 / 60, []);
    expect(b.vel).toEqual({ x: 0, y: 0, z: 0 });
    expect(b.pos.x).toBeGreaterThan(5);
    expect(b.pos.x).toBeLessThan(15);
  });
});

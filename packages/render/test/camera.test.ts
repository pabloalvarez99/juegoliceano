import { describe, expect, it } from 'vitest';
import type { CameraMode } from '@futbol/core';
import { CameraDirector } from '../src/camera.js';
import { framingMargin } from '../src/math.js';

const modes: CameraMode[] = ['broadcast', 'wide', 'replay', 'celebration'];

describe('CameraDirector', () => {
  it('keeps the ball inside the frustum at every pitch extreme', () => {
    for (const aspect of [16 / 9, 4 / 3, 9 / 16]) {
      const director = new CameraDirector(aspect);
      for (const mode of modes) {
        director.setMode(mode, true);
        for (const ball of [
          { x: -52.5, y: 0.11, z: -34 },
          { x: 52.5, y: 5, z: 34 },
          { x: 0, y: 18, z: 0 },
        ]) {
          const pose = director.snap({ ball, ballVel: { x: 24, y: 3, z: -12 }, subject: ball });
          expect(framingMargin(pose, aspect, ball)).toBeLessThanOrEqual(0.95);
        }
      }
    }
  });

  it('converges smoothly without overshooting after a long pass', () => {
    const director = new CameraDirector(16 / 9);
    director.snap({ ball: { x: -35, y: 0.11, z: 0 }, ballVel: { x: 0, y: 0, z: 0 }, subject: null });
    const focus = { ball: { x: 35, y: 0.11, z: 4 }, ballVel: { x: 8, y: 0, z: 0 }, subject: null };
    const targetX = director.desiredPose(focus, 0).position.x;
    let previousX = director.pose.position.x;
    for (let i = 0; i < 180; i += 1) {
      const pose = director.update(1 / 60, focus);
      expect(pose.position.x).toBeGreaterThanOrEqual(previousX - 1e-6);
      expect(pose.position.x).toBeLessThanOrEqual(targetX + 1e-5);
      expect(framingMargin(pose, 16 / 9, focus.ball)).toBeLessThanOrEqual(0.95);
      previousX = pose.position.x;
    }
    expect(Math.abs(previousX - targetX)).toBeLessThan(0.15);
  });

  it('anticipates play in the direction of ball velocity', () => {
    const director = new CameraDirector(16 / 9);
    const still = director.desiredPose({ ball: { x: 0, y: 0.11, z: 0 }, ballVel: { x: 0, y: 0, z: 0 }, subject: null }, 0);
    const moving = director.desiredPose({ ball: { x: 0, y: 0.11, z: 0 }, ballVel: { x: 20, y: 0, z: 0 }, subject: null }, 0);
    expect(moving.target.x).toBeGreaterThan(still.target.x + 5);
    expect(moving.position.x).toBeGreaterThan(still.position.x);
  });
});

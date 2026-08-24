import { describe, expect, it } from 'vitest';
import type { PlayerAnim } from '@futbol/core';
import { solvePose } from '../src/pose.js';

const actionPoses: PlayerAnim[] = ['pass', 'shoot', 'header', 'tackle', 'slide', 'fallen', 'celebrate', 'dive', 'catch', 'throw'];

describe('procedural player poses', () => {
  it('gives every action a distinct non-neutral silhouette', () => {
    for (const anim of actionPoses) {
      const pose = solvePose({ anim, phase: 0.52, speed: 2, turnRate: 0, lateral: 1, time: 1, hasBall: false });
      const energy = Math.abs(pose.rootY) + Math.abs(pose.lean) + Math.abs(pose.bank)
        + Math.abs(pose.armL.swing) + Math.abs(pose.armR.swing)
        + Math.abs(pose.legL.swing) + Math.abs(pose.legR.swing);
      expect(energy, anim).toBeGreaterThan(0.35);
    }
  });

  it('banks into a fast turn in the signed direction', () => {
    const left = solvePose({ anim: 'run', phase: 0.2, speed: 7, turnRate: -3, lateral: 0, time: 0, hasBall: false });
    const right = solvePose({ anim: 'run', phase: 0.2, speed: 7, turnRate: 3, lateral: 0, time: 0, hasBall: false });
    expect(left.bank).toBeLessThan(0);
    expect(right.bank).toBeGreaterThan(0);
  });
});

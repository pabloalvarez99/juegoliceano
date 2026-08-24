import type { FormationName, Vec2 } from '@futbol/core';
import { HALF_LENGTH, HALF_WIDTH } from '@futbol/core';
import { clamp } from './math';

/**
 * Formation anchors in normalised attacking space:
 *   x = -1 own goal line, +1 opponent goal line
 *   z = -1 near touchline, +1 far touchline
 * Order matches the contract: index 0 is the keeper, then back to front.
 */
const LAYOUTS: Record<FormationName, readonly (readonly [number, number])[]> = {
  '4-4-2': [
    [-0.94, 0.0],
    [-0.62, -0.62], [-0.72, -0.22], [-0.72, 0.22], [-0.62, 0.62],
    [-0.14, -0.74], [-0.24, -0.22], [-0.24, 0.22], [-0.14, 0.74],
    [0.26, -0.18], [0.26, 0.18],
  ],
  '4-3-3': [
    [-0.94, 0.0],
    [-0.60, -0.64], [-0.72, -0.24], [-0.72, 0.24], [-0.60, 0.64],
    [-0.36, 0.0], [-0.12, -0.26], [-0.12, 0.26],
    [0.22, -0.72], [0.34, 0.0], [0.22, 0.72],
  ],
  '4-2-3-1': [
    [-0.94, 0.0],
    [-0.60, -0.64], [-0.72, -0.24], [-0.72, 0.24], [-0.60, 0.64],
    [-0.40, -0.18], [-0.40, 0.18],
    [0.04, -0.64], [0.06, 0.0], [0.04, 0.64],
    [0.34, 0.0],
  ],
  '3-5-2': [
    [-0.94, 0.0],
    [-0.70, -0.32], [-0.76, 0.0], [-0.70, 0.32],
    [-0.10, -0.80], [-0.36, 0.0], [-0.16, -0.22], [-0.16, 0.22], [-0.10, 0.80],
    [0.28, -0.18], [0.28, 0.18],
  ],
  '5-3-2': [
    [-0.94, 0.0],
    [-0.44, -0.78], [-0.72, -0.32], [-0.80, 0.0], [-0.72, 0.32], [-0.44, 0.78],
    [-0.26, -0.26], [-0.32, 0.0], [-0.26, 0.26],
    [0.26, -0.18], [0.26, 0.18],
  ],
};

/** Normalised anchor for one slot; extra substitutes are parked on the bench row. */
export function anchorFor(formation: FormationName, slot: number): Vec2 {
  const layout = LAYOUTS[formation];
  const a = layout[slot];
  if (a) return { x: a[0], z: a[1] };
  return { x: -0.5, z: 0 };
}

/**
 * Turns a normalised anchor into pitch coordinates for a team attacking in
 * direction `dir` (+1 toward +x), with the block shifted by `ballX`.
 * The whole team slides with the ball, which is what makes a defensive line.
 */
export function anchorToPitch(anchor: Vec2, dir: number, ballX: number): Vec2 {
  const shift = clamp(ballX * 0.42, -18, 18);
  const x = clamp(anchor.x * (HALF_LENGTH - 4) * dir + shift, -HALF_LENGTH + 1.5, HALF_LENGTH - 1.5);
  const z = clamp(anchor.z * (HALF_WIDTH - 4), -HALF_WIDTH + 2, HALF_WIDTH - 2);
  return { x, z: z * dir };
}

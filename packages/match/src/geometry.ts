import type { Vec2, Vec3 } from '@futbol/core';
import {
  HALF_LENGTH,
  HALF_WIDTH,
  PENALTY_AREA_DEPTH,
  PENALTY_AREA_WIDTH,
  PENALTY_SPOT_DISTANCE,
  SIX_YARD_DEPTH,
  SIX_YARD_WIDTH,
} from '@futbol/core';
import { clamp } from './math';

/** Is the point inside the penalty area belonging to the goal at sign `sx`? */
export function inPenaltyArea(p: Vec2 | Vec3, sx: number): boolean {
  return (
    Math.abs(p.z) <= PENALTY_AREA_WIDTH / 2 &&
    (sx > 0 ? p.x >= HALF_LENGTH - PENALTY_AREA_DEPTH : p.x <= -HALF_LENGTH + PENALTY_AREA_DEPTH) &&
    Math.abs(p.x) <= HALF_LENGTH + 0.5
  );
}

export function inSixYardBox(p: Vec2 | Vec3, sx: number): boolean {
  return (
    Math.abs(p.z) <= SIX_YARD_WIDTH / 2 &&
    (sx > 0 ? p.x >= HALF_LENGTH - SIX_YARD_DEPTH : p.x <= -HALF_LENGTH + SIX_YARD_DEPTH) &&
    Math.abs(p.x) <= HALF_LENGTH + 0.5
  );
}

export const penaltySpot = (sx: number): Vec2 => ({
  x: sx * (HALF_LENGTH - PENALTY_SPOT_DISTANCE),
  z: 0,
});

export const goalCentre = (sx: number): Vec2 => ({ x: sx * HALF_LENGTH, z: 0 });

/** Clamps a point onto the field of play (used for restart spots). */
export const onPitch = (p: Vec2, inset = 0.2): Vec2 => ({
  x: clamp(p.x, -HALF_LENGTH + inset, HALF_LENGTH - inset),
  z: clamp(p.z, -HALF_WIDTH + inset, HALF_WIDTH - inset),
});

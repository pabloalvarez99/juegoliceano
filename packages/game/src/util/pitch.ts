import {
  HALF_LENGTH,
  HALF_WIDTH,
  PENALTY_AREA_DEPTH,
  PENALTY_AREA_WIDTH,
  type TeamId,
  type Vec2,
} from '@futbol/core';
import { clamp } from './math.js';

/** Slots are laid out in a normalised space; these margins keep them in play. */
export const SLOT_X_SPAN = HALF_LENGTH - 3;
export const SLOT_Z_SPAN = HALF_WIDTH - 2;

/** +1 for the team attacking +x (home), -1 for the team attacking -x (away). */
export const attackDir = (team: TeamId): 1 | -1 => (team === 'home' ? 1 : -1);

export const opponentOf = (team: TeamId): TeamId =>
  team === 'home' ? 'away' : 'home';

/** Centre of the goal this team attacks. */
export const attackingGoal = (team: TeamId): Vec2 => ({
  x: attackDir(team) * HALF_LENGTH,
  z: 0,
});

/** Centre of the goal this team defends. */
export const defendingGoal = (team: TeamId): Vec2 => ({
  x: -attackDir(team) * HALF_LENGTH,
  z: 0,
});

/**
 * Converts a world point into the team's attacking frame: nx runs -1 (own goal
 * line) to +1 (opponent goal line), nz runs -1 (own left) to +1 (own right).
 */
export function toTeamSpace(p: Vec2, team: TeamId): Vec2 {
  const d = attackDir(team);
  return { x: (d * p.x) / HALF_LENGTH, z: (d * p.z) / HALF_WIDTH };
}

/** Inverse of {@link toTeamSpace}, using the slot spans so results stay in play. */
export function slotToWorld(nx: number, nz: number, team: TeamId): Vec2 {
  const d = attackDir(team);
  return { x: d * nx * SLOT_X_SPAN, z: d * nz * SLOT_Z_SPAN };
}

/** Keeps a point inside the pitch, with an optional margin. */
export function containPitch(p: Vec2, margin = 0.5): Vec2 {
  return {
    x: clamp(p.x, -HALF_LENGTH + margin, HALF_LENGTH - margin),
    z: clamp(p.z, -HALF_WIDTH + margin, HALF_WIDTH - margin),
  };
}

/** True when p sits inside the penalty area defended by `team`. */
export function inOwnBox(p: Vec2, team: TeamId): boolean {
  const goal = defendingGoal(team);
  const depth = Math.abs(p.x - goal.x);
  return depth <= PENALTY_AREA_DEPTH && Math.abs(p.z) <= PENALTY_AREA_WIDTH / 2;
}

/** True when p sits inside the penalty area attacked by `team`. */
export function inOpponentBox(p: Vec2, team: TeamId): boolean {
  const goal = attackingGoal(team);
  const depth = Math.abs(p.x - goal.x);
  return depth <= PENALTY_AREA_DEPTH && Math.abs(p.z) <= PENALTY_AREA_WIDTH / 2;
}

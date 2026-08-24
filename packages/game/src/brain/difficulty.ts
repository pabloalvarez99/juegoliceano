import type { Difficulty } from '../tactics.js';

export interface DifficultyProfile {
  /** How long a player sticks with a decision before re-thinking it, in ms. */
  reactionMs: number;
  /** Extra ms of hesitation after the ball changes hands. */
  turnoverLagMs: number;
  /** 0..1; how accurately passes and shots are aimed. */
  precision: number;
  /** 0..1; how far a player travels to hunt the ball, and how often it tackles. */
  aggression: number;
  /** 0..1; how well pass lanes and shooting angles are read. */
  vision: number;
  /** Metres of noise added to off-ball target positions. */
  positionNoise: number;
}

export const DIFFICULTY_PROFILES: Record<Difficulty, DifficultyProfile> = {
  easy: {
    reactionMs: 340,
    turnoverLagMs: 420,
    precision: 0.6,
    aggression: 0.45,
    vision: 0.55,
    positionNoise: 2.6,
  },
  normal: {
    reactionMs: 180,
    turnoverLagMs: 200,
    precision: 0.8,
    aggression: 0.68,
    vision: 0.78,
    positionNoise: 1.4,
  },
  hard: {
    reactionMs: 90,
    turnoverLagMs: 70,
    precision: 0.94,
    aggression: 0.88,
    vision: 0.95,
    positionNoise: 0.6,
  },
};

export function profileFor(difficulty: Difficulty): DifficultyProfile {
  return DIFFICULTY_PROFILES[difficulty] ?? DIFFICULTY_PROFILES.normal;
}

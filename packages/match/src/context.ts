import type { MatchEvent, PlayerId, TeamId } from '@futbol/core';
import type { BallSim, PlayerSim } from './types';
import type { Rng } from './rng';

/**
 * The slice of engine state the simulation modules are allowed to see.
 * Keeping it explicit stops the physics from reaching into the referee.
 */
export interface SimCtx {
  readonly rng: Rng;
  readonly ball: BallSim;
  readonly players: readonly PlayerSim[];
  readonly events: MatchEvent[];
  readonly tick: number;
  /** +1 if `team` attacks toward +x this period. */
  dir(team: TeamId): number;
  byId(id: PlayerId | null): PlayerSim | undefined;
  /** Called whenever a player deliberately plays the ball. Drives offside. */
  onDeliberateKick(kicker: PlayerSim): void;
  /** Called when a player merely touches / controls the ball. */
  onTouch(player: PlayerSim): void;
}

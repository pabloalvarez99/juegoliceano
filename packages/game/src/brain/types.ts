import type {
  MatchSnapshot,
  PlayerCommand,
  PlayerId,
  PlayerState,
  Ratings,
  TeamId,
  TeamSetup,
  Vec2,
} from '@futbol/core';
import type { Difficulty, TeamTactics } from '../tactics.js';
import type { DifficultyProfile } from './difficulty.js';
import type { Formation, FormationSlot } from './formation.js';

export interface BrainOptions {
  /** The side this brain plays for. */
  team: TeamId;
  /** Squad and formation; the first eleven fill the formation slots in order. */
  setup: TeamSetup;
  tactics?: Partial<TeamTactics>;
  difficulty?: Difficulty;
  /** Fixes the small amount of noise the brain uses, so runs are repeatable. */
  seed?: number;
}

export type RoleIntent =
  | 'keeper'
  | 'keeper-rush'
  | 'distribute'
  | 'press'
  | 'cover'
  | 'mark'
  | 'hold-line'
  | 'offside-trap'
  | 'recover'
  | 'carry'
  | 'support'
  | 'run-behind'
  | 'hold-width'
  | 'overlap';

/** A single player's movement and action choice for this tick. */
export interface PlayerDecision {
  intent: RoleIntent;
  /** Where the player wants to be, in world coordinates. */
  target: Vec2;
  sprint: boolean;
  action: PlayerCommand['action'];
  markId: PlayerId | null;
}

export interface PlayerPlan {
  id: PlayerId;
  slot: FormationSlot;
  intent: RoleIntent;
  /** Where the player wants to be, in world coordinates. */
  target: Vec2;
  sprint: boolean;
  action: PlayerCommand['action'];
  markId: PlayerId | null;
}

export interface TeamPlan {
  team: TeamId;
  attacking: boolean;
  /** Line depths in the attacking frame, -1 own goal line to +1 opponent's. */
  lines: { def: number; mid: number; att: number };
  /** World x of the back line. */
  defensiveLineX: number;
  trapActive: boolean;
  /** Centroid of the outfield block, world coordinates. */
  blockCenter: Vec2;
  players: PlayerPlan[];
}

export interface BrainContext {
  snapshot: MatchSnapshot;
  team: TeamId;
  opponent: TeamId;
  dir: 1 | -1;
  tactics: TeamTactics;
  profile: DifficultyProfile;
  formation: Formation;
  /** On-pitch team mates, keeper included. */
  mates: readonly PlayerState[];
  foes: readonly PlayerState[];
  ratings: ReadonlyMap<PlayerId, Ratings>;
  slotOf: ReadonlyMap<PlayerId, FormationSlot>;
  playerOfSlot: ReadonlyMap<number, PlayerState>;
  keeper: PlayerState | null;
  /** Ball position projected on the ground. */
  ball: Vec2;
  ballHeight: number;
  ballVel: Vec2;
  /** Where the ball will be in a short while, used to run onto it. */
  ballLead: Vec2;
  holder: PlayerState | null;
  attacking: boolean;
  loose: boolean;
  /** Ball in the attacking frame: -1 own goal line, +1 opponent goal line. */
  ballTeamSpace: Vec2;
  /** Depth (attacking frame) of the opponents' offside line. */
  offsideLine: number;
  /** Depth (attacking frame) of our own last line, for the trap. */
  ownLastLine: number;
  clockMs: number;
  rng: () => number;
}

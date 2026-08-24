// futbol-libre shared contract v1. Do not modify without updating all crews.

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

// Pitch is centred on the origin. +x runs toward the away goal, +z toward the
// far touchline, +y is up. All distances in metres, all speeds in m/s.
export const PITCH_LENGTH = 105;
export const PITCH_WIDTH = 68;
export const HALF_LENGTH = PITCH_LENGTH / 2;
export const HALF_WIDTH = PITCH_WIDTH / 2;
export const GOAL_WIDTH = 7.32;
export const GOAL_HEIGHT = 2.44;
export const GOAL_DEPTH = 2.0;
export const PENALTY_AREA_DEPTH = 16.5;
export const PENALTY_AREA_WIDTH = 40.32;
export const SIX_YARD_DEPTH = 5.5;
export const SIX_YARD_WIDTH = 18.32;
export const PENALTY_SPOT_DISTANCE = 11.0;
export const CENTRE_CIRCLE_RADIUS = 9.15;
export const CORNER_ARC_RADIUS = 1.0;
export const BALL_RADIUS = 0.11;
export const BALL_MASS = 0.43;
export const DEFAULT_HALF_MS = 5 * 60 * 1000;

export interface Vec2 { x: number; z: number }
export interface Vec3 { x: number; y: number; z: number }

export type TeamId = 'home' | 'away';
export type PlayerId = string;

export type Position =
  | 'GK' | 'CB' | 'LB' | 'RB' | 'DM' | 'CM' | 'AM'
  | 'LM' | 'RM' | 'LW' | 'RW' | 'ST';

export interface Ratings {
  pace: number; accel: number; stamina: number; strength: number;
  passing: number; shooting: number; dribbling: number;
  defending: number; heading: number; keeping: number;
}

export interface PlayerDef {
  id: PlayerId; shirt: number; name: string;
  position: Position; ratings: Ratings;
}

export type PlayerAnim =
  | 'idle' | 'walk' | 'run' | 'sprint' | 'turn' | 'pass' | 'shoot'
  | 'header' | 'tackle' | 'slide' | 'fallen' | 'celebrate'
  | 'dive' | 'catch' | 'throw';

export interface PlayerState {
  id: PlayerId; team: TeamId; shirt: number;
  pos: Vec2; vel: Vec2; facing: number;
  stamina: number;
  anim: PlayerAnim; animPhase: number;
  hasBall: boolean; onPitch: boolean; cards: 0 | 1 | 2;
}

export interface BallState {
  pos: Vec3; vel: Vec3; spin: Vec3;
  ownerId: PlayerId | null; lastTouchId: PlayerId | null;
}

export type MatchPhase =
  | 'pre-kickoff' | 'kickoff' | 'open-play' | 'throw-in' | 'corner'
  | 'goal-kick' | 'free-kick' | 'penalty' | 'goal-celebration'
  | 'half-time' | 'full-time';

export interface RestartState {
  phase: MatchPhase; team: TeamId; spot: Vec2;
  takerId: PlayerId | null; readyInMs: number;
}

export type MatchEvent =
  | { t: 'kickoff'; team: TeamId }
  | { t: 'goal'; team: TeamId; scorerId: PlayerId; assistId: PlayerId | null }
  | { t: 'own-goal'; team: TeamId; scorerId: PlayerId }
  | { t: 'shot'; playerId: PlayerId; onTarget: boolean }
  | { t: 'save'; keeperId: PlayerId }
  | { t: 'pass'; fromId: PlayerId; toId: PlayerId | null; complete: boolean }
  | { t: 'tackle'; playerId: PlayerId; targetId: PlayerId; won: boolean }
  | { t: 'foul'; playerId: PlayerId; victimId: PlayerId; spot: Vec2 }
  | { t: 'card'; playerId: PlayerId; color: 'yellow' | 'red' }
  | { t: 'offside'; playerId: PlayerId }
  | { t: 'out'; side: 'touch' | 'goal-home' | 'goal-away'; spot: Vec2 }
  | { t: 'restart'; phase: MatchPhase; team: TeamId }
  | { t: 'woodwork'; part: 'post' | 'bar' }
  | { t: 'half-time' }
  | { t: 'full-time' };

export interface MatchSnapshot {
  tick: number; clockMs: number; period: 1 | 2; phase: MatchPhase;
  score: { home: number; away: number };
  players: readonly PlayerState[];
  ball: BallState;
  restart: RestartState | null;
  possession: TeamId | null;
  /** Events produced during THIS tick only. Never a running log. */
  events: readonly MatchEvent[];
}

export type ActionKind =
  | 'pass' | 'through' | 'lob' | 'cross' | 'shoot'
  | 'tackle' | 'slide' | 'shield' | 'keeper-rush';

export interface PlayerCommand {
  /** Desired direction; magnitude 0..1 acts as intensity. */
  move: Vec2;
  sprint: boolean;
  action: { kind: ActionKind; power: number; aim?: Vec2 } | null;
}

export type CommandMap = ReadonlyMap<PlayerId, PlayerCommand>;

export type FormationName = '4-4-2' | '4-3-3' | '4-2-3-1' | '3-5-2' | '5-3-2';

export interface TeamSetup {
  id: TeamId; name: string; shortName: string;
  colors: { primary: string; secondary: string; keeper: string };
  formation: FormationName;
  /** First 11 are the starters, in formation order beginning with the keeper. */
  players: PlayerDef[];
}

export interface MatchConfig {
  home: TeamSetup; away: TeamSetup;
  halfLengthMs: number; seed: number;
}

/** Implemented by @futbol/match (crew A). Pure simulation, no rendering. */
export interface MatchEngine {
  reset(config: MatchConfig): void;
  /** Advances exactly one tick of DT seconds. */
  step(commands: CommandMap): MatchSnapshot;
  snapshot(): MatchSnapshot;
  readonly config: MatchConfig;
}

/** Implemented by @futbol/game (crew C). Produces commands for one team. */
export interface Brain {
  decide(
    s: MatchSnapshot,
    team: TeamId,
    controlledId: PlayerId | null,
  ): CommandMap;
}

export type CameraMode = 'broadcast' | 'replay' | 'celebration' | 'wide';

/** Implemented by @futbol/render (crew B). Draws, never simulates. */
export interface Renderer {
  mount(el: HTMLElement, config: MatchConfig): Promise<void>;
  /** alpha is the 0..1 interpolation factor between the last two snapshots. */
  render(prev: MatchSnapshot, next: MatchSnapshot, alpha: number): void;
  setCamera(mode: CameraMode): void;
  setControlledPlayer(id: PlayerId | null): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export const vec2 = (x = 0, z = 0): Vec2 => ({ x, z });
export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const NO_COMMAND: PlayerCommand = {
  move: { x: 0, z: 0 }, sprint: false, action: null,
};

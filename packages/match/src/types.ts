import type {
  MatchPhase,
  PlayerAnim,
  PlayerDef,
  PlayerId,
  TeamId,
  Vec2,
  Vec3,
} from '@futbol/core';

/** Internal, mutable player record. Snapshots are rebuilt from these. */
export interface PlayerSim {
  readonly def: PlayerDef;
  readonly id: PlayerId;
  readonly team: TeamId;
  readonly shirt: number;
  /** 0..10 slot in the starting XI; slot 0 is the keeper. */
  readonly slot: number;
  readonly isKeeper: boolean;
  /** Formation home position, normalised: x -1 own line .. +1 opponent line. */
  readonly anchor: Vec2;

  pos: Vec2;
  vel: Vec2;
  facing: number;
  stamina: number;
  anim: PlayerAnim;
  animPhase: number;
  onPitch: boolean;
  cards: 0 | 1 | 2;

  /** Seconds until this player may touch the ball again. */
  touchCooldown: number;
  /** Seconds of committed animation during which input is ignored. */
  actionLock: number;
  /** Remaining seconds of a slide / of lying on the floor. */
  slideTimer: number;
  fallenTimer: number;
  /** Keeper dive: -1/+1 side, 0 when not diving. */
  diveSide: number;
  shielding: boolean;
  /** Seconds until the next dribble touch. */
  dribbleTimer: number;
}

export interface BallSim {
  pos: Vec3;
  vel: Vec3;
  spin: Vec3;
  ownerId: PlayerId | null;
  lastTouchId: PlayerId | null;
  lastTouchTeam: TeamId | null;
  lastTouchTick: number;
  /** Last deliberate kicker, used to credit assists. */
  lastKickerId: PlayerId | null;
  lastKickerTeam: TeamId | null;
  /** The pass before the last one by the same team, also for assists. */
  priorKickerId: PlayerId | null;
  priorKickerTeam: TeamId | null;
  /** Keeper currently holding the ball, and for how much longer. */
  heldBy: PlayerId | null;
  heldFor: number;
  /** True while the ball is still the untouched delivery of a restart that
   *  cannot produce an offside (throw-in, goal kick, corner). */
  restartImmunity: boolean;
  /** Seconds during which nobody may claim control (just after a kick). */
  controlLock: number;
}

/** Attackers caught beyond the line at the instant a pass was played. */
export interface OffsideWatch {
  team: TeamId;
  /** Where each flagged attacker stood when the ball was played. */
  spots: Map<PlayerId, Vec2>;
  passerId: PlayerId;
}

export type CardColor = 'none' | 'yellow' | 'red';

export interface PendingFoul {
  offenderId: PlayerId;
  victimId: PlayerId;
  /** Team that gets the free kick. */
  awardTo: TeamId;
  spot: Vec2;
  inBox: boolean;
  card: CardColor;
  /** Seconds of advantage still on the clock; 0 means whistle now. */
  advantage: number;
}

export interface RestartSim {
  phase: MatchPhase;
  team: TeamId;
  spot: Vec2;
  takerId: PlayerId | null;
  readyInMs: number;
  /** Milliseconds since the restart became takeable, for the auto-take. */
  waitingMs: number;
  taken: boolean;
}

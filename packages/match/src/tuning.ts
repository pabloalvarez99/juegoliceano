/**
 * Every hand-tuned constant of the simulation lives here.
 *
 * House rule (from the brief): the match has to PLAY well before it has to be
 * physically exact. Where a value is deliberately unrealistic because the game
 * feels better with it, the comment says so and gives the real-world figure.
 */

// ---------------------------------------------------------------- ball flight

export const GRAVITY = 9.81;

/**
 * Quadratic air drag folded into a single coefficient:
 *   a_drag = AIR_DRAG * |v| * v,  AIR_DRAG = 0.5 * rho * Cd * A / m
 * with rho 1.225, Cd 0.25, A = pi * 0.11^2, m 0.43 -> 0.0135. Kept honest;
 * it is what makes a 30 m/s shot lose its sting over 30 metres.
 */
export const AIR_DRAG = 0.0135;

/**
 * Magnus: a = MAGNUS * (spin x vel), spin in rad/s.
 * The physical figure is around 0.0015 for a match ball; we run it ~3x hot so
 * that a cross or a curled shot bends visibly within the 40 m it has to work
 * with. This is a feel value, not a physics value.
 */
export const MAGNUS = 0.0048;

/** Spin bleeds off with this time constant (s). */
export const SPIN_DECAY_TAU = 5.5;

/** Restitution of a ball bouncing off the turf. */
export const BOUNCE_RESTITUTION = 0.56;

/** Tangential velocity kept through a bounce (turf grabs the ball). */
export const BOUNCE_TANGENT_KEEP = 0.72;

/** Below this vertical speed a bouncing ball settles into a roll. */
export const BOUNCE_SETTLE_SPEED = 0.85;

/**
 * Rolling deceleration on grass, m/s^2. Real grass is nearer 1.2; we use 4.6
 * so a firm 18 m/s pass dies after ~35 m instead of crossing the whole pitch.
 * This single number does more for the feel of passing than anything else.
 */
export const ROLL_DECEL = 4.6;

/** Sidespin curls a rolling ball a little. Multiplies spin.y. */
export const ROLL_CURL = 0.035;

/** Ball speeds below this are treated as stopped, so a still ball stays still. */
export const BALL_REST_SPEED = 0.06;

/** Post / crossbar tube radius (m). */
export const WOODWORK_RADIUS = 0.06;

/** Restitution off the frame; the ball pings off woodwork. */
export const WOODWORK_RESTITUTION = 0.72;

/** Restitution off the goal net; the net kills the ball. */
export const NET_RESTITUTION = 0.12;

// -------------------------------------------------------------- player motion

/** Top speed range in m/s across pace 1..99. Elite pace ~ 9.2 m/s. */
export const SPEED_BASE = 5.4;
export const SPEED_SPAN = 3.8;

/** Jogging (no sprint) fraction of top speed. */
export const JOG_FRACTION = 0.68;

/** Acceleration range in m/s^2 across accel 1..99. */
export const ACCEL_BASE = 6.0;
export const ACCEL_SPAN = 6.5;

/** Braking is stronger than acceleration; legs stop faster than they start. */
export const BRAKE_FACTOR = 1.7;

/**
 * Turn rate falls off with speed: omega = TURN_BASE / (1 + speed / TURN_REF).
 * At a standstill a player pivots at ~9 rad/s; at 8 m/s the radius is ~3.3 m.
 * This is what gives the legs their inertia — no instant direction changes.
 */
export const TURN_BASE = 9.0;
export const TURN_REF = 3.0;

/** Beyond this angle to the desired heading the player must slow down first. */
export const TURN_BRAKE_ANGLE = Math.PI / 3;

/** Facing turns faster than the body travels (a player can look while running). */
export const FACING_TURN_RATE = 11.0;

/** Body radius used for pushing and jostling. */
export const BODY_RADIUS = 0.34;

/** How hard bodies separate per second of overlap. */
export const PUSH_STIFFNESS = 26.0;

/** Extra shove the stronger player wins in a shoulder-to-shoulder duel. */
export const JOSTLE_GAIN = 1.6;

/** Players may stray this far past the touchline before being pushed back. */
export const PITCH_MARGIN = 3.0;

// -------------------------------------------------------------------- stamina

/** Seconds of flat-out sprinting to drain a full stamina bar, at stamina 1..99. */
export const SPRINT_DRAIN_SECONDS_BASE = 55;
export const SPRINT_DRAIN_SECONDS_SPAN = 85;

/** Seconds of trotting to refill the bar. */
export const RECOVER_SECONDS = 110;

/** Speed retained at zero stamina. */
export const TIRED_FLOOR = 0.72;

// ------------------------------------------------------------ ball possession

/** A player within this radius of the ball may claim control of it. */
export const CONTROL_RADIUS = 1.05;

/** Control is lost once the ball drifts past this. */
export const LOSE_RADIUS = 2.35;

/** A player may kick a ball this far away (reach of the leg). */
export const KICK_RADIUS = 1.45;

/** Ball must be at or below this height to be played with the feet. */
export const FOOT_HEIGHT = 0.75;

/** Ball between FOOT_HEIGHT and this can be played with the head. */
export const HEAD_HEIGHT = 2.55;

/** Seconds between dribble touches at walking pace / at top speed. */
export const TOUCH_INTERVAL_SLOW = 0.46;
export const TOUCH_INTERVAL_FAST = 0.26;

/** How far ahead the ball is pushed, as a base plus a speed term. */
export const TOUCH_LEAD_BASE = 0.55;
export const TOUCH_LEAD_PER_SPEED = 0.30;

/** Chance of a heavy touch at top speed for a poor dribbler. */
export const BAD_TOUCH_MAX = 0.22;

/** Cooldown after any deliberate kick, so a player cannot machine-gun the ball. */
export const KICK_COOLDOWN = 0.30;

/** After a kick, nobody may re-take the ball for this long (incl. the kicker). */
export const KICK_LOCKOUT = 0.16;

/** Shielding slows the player but makes him very hard to dispossess. */
export const SHIELD_SPEED_FACTOR = 0.55;
export const SHIELD_DEFENCE_BONUS = 22;

// ---------------------------------------------------------------- kick powers

/** Ground pass speed at power 0 / power 1 (m/s). */
export const PASS_SPEED_MIN = 7.5;
export const PASS_SPEED_MAX = 22.0;

/** Through balls are weighted a touch heavier and stay low. */
export const THROUGH_SPEED_MIN = 9.5;
export const THROUGH_SPEED_MAX = 25.0;

/** Lob and cross launch angles (radians). */
export const LOB_ANGLE = 0.62;
export const CROSS_ANGLE = 0.40;

export const LOB_SPEED_MIN = 9.0;
export const LOB_SPEED_MAX = 24.0;
export const CROSS_SPEED_MIN = 12.0;
export const CROSS_SPEED_MAX = 27.0;

/** Shot speed; 34 m/s is a proper thunderbolt. */
export const SHOT_SPEED_MIN = 16.0;
export const SHOT_SPEED_MAX = 34.0;

/** Headers are weaker than feet and scale hard with the heading rating. */
export const HEADER_SPEED_MIN = 5.0;
export const HEADER_SPEED_MAX = 17.0;

/** Base angular error (rad) of a kick at rating 99 / rating 1. */
export const AIM_ERROR_BEST = 0.010;
export const AIM_ERROR_WORST = 0.085;

/** Aim error multiplier from nearby opponents (full pressure) and from running. */
export const PRESSURE_ERROR_GAIN = 1.5;
export const RUNNING_ERROR_GAIN = 0.8;

/** Relative error on the power of a kick. */
export const POWER_ERROR = 0.09;

/** Radius within which an opponent counts as pressuring the ball carrier. */
export const PRESSURE_RADIUS = 3.6;

/** Backspin put on a lofted ball, and sidespin from curling a shot. */
export const LOFT_BACKSPIN = 26.0;
export const CURL_SPIN_MAX = 78.0;

// ------------------------------------------------------------------- tackling

/** Reach of a standing tackle and of a slide. */
export const TACKLE_REACH = 1.9;
export const SLIDE_REACH = 2.5;

/** Committed animation time (s). */
export const TACKLE_LOCK = 0.32;
export const SLIDE_LOCK = 0.95;
export const FALLEN_LOCK = 1.25;

/** Launch speed of a slide tackle. */
export const SLIDE_SPEED = 7.6;

/** Width of the duel logistic; smaller = ratings matter more. */
export const DUEL_K = 16.0;

/** Base foul probability for a clean-looking standing tackle / slide. */
export const FOUL_BASE_TACKLE = 0.05;
export const FOUL_BASE_SLIDE = 0.14;

/** Added foul probability for contact from behind, and for a late challenge. */
export const FOUL_FROM_BEHIND = 0.42;
export const FOUL_LATE = 0.40;

/** A slide launched above this speed with no ball to win is a studs-up lunge. */
export const RECKLESS_SPEED = 7.2;

// ------------------------------------------------------------------- keeper

/** How far off his line the keeper naturally stands, as a fraction of the
 *  distance to the ball (capped by KEEPER_MAX_ADVANCE). */
export const KEEPER_ADVANCE_FRACTION = 0.16;
export const KEEPER_MAX_ADVANCE = 5.5;

/** Keeper reaction time (s) at keeping 99 / keeping 1. */
export const KEEPER_REACTION_BEST = 0.16;
export const KEEPER_REACTION_WORST = 0.42;

/** How far a keeper can throw himself, in metres, at keeping 99. */
export const KEEPER_DIVE_REACH_BASE = 1.5;
export const KEEPER_DIVE_REACH_SPAN = 2.3;

/** Dive animation lock and the speed the keeper travels while diving. */
export const KEEPER_DIVE_LOCK = 0.85;
export const KEEPER_DIVE_SPEED = 6.2;

/** Chance a save is held cleanly rather than parried, at keeping 99. */
export const KEEPER_CATCH_BEST = 0.80;
export const KEEPER_CATCH_WORST = 0.25;

/** A held ball is released after this long. */
export const KEEPER_HOLD_SECONDS = 1.6;

/** Speed of a keeper's parry and of his distribution throw / kick. */
export const PARRY_SPEED = 7.0;
export const KEEPER_THROW_SPEED = 16.0;

// -------------------------------------------------------------------- referee

/** Ball must be this far past the line, on top of its radius, to be out.
 *  A hair of slack keeps a ball resting exactly on the line in play. */
export const OUT_EPSILON = 0.005;

/** Defensive wall / opponent distance at a free kick or corner. */
export const RESTART_KEEP_OUT = 9.15;

/** How long the presentation gets to show a restart before it may be taken. */
export const READY_MS_KICKOFF = 1500;
export const READY_MS_THROW_IN = 900;
export const READY_MS_CORNER = 1600;
export const READY_MS_GOAL_KICK = 1200;
export const READY_MS_FREE_KICK = 1800;
export const READY_MS_PENALTY = 2600;

/** If nobody takes a ready restart within this long, the engine takes it.
 *  The engine never decides play — this only stops a match from deadlocking
 *  when the brains upstream send no command at all. */
export const AUTO_TAKE_MS = 2200;

/** Goal celebration length, and the pause at half time. */
export const CELEBRATION_MS = 4000;
export const HALF_TIME_MS = 3000;

/** Seconds the referee lets an advantage run before pulling the foul back. */
export const ADVANTAGE_SECONDS = 3.0;

/** Offside margin: a player must be clearly beyond the line, not level with it. */
export const OFFSIDE_MARGIN = 0.12;

/** Fraction of real time added on during a stoppage. */
export const STOPPAGE_RATE_DEAD = 1.0;
export const STOPPAGE_RATE_RESTART = 0.5;

/** Hard backstop: end a period this long past its nominal end no matter what. */
export const PERIOD_HARD_STOP_MS = 30000;

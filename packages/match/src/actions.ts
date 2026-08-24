import type { ActionKind, PlayerCommand, TeamId, Vec2, Vec3 } from '@futbol/core';
import { BALL_RADIUS, GOAL_HEIGHT, GOAL_WIDTH, HALF_LENGTH } from '@futbol/core';
import type { SimCtx } from './context';
import type { PlayerSim } from './types';
import * as T from './tuning';
import {
  angleDelta,
  angleOf,
  clamp,
  distFlat,
  fromAngle,
  lerp,
  norm,
  sigmoid,
} from './math';
import { topSpeed } from './kinematics';

/** Sum of nearby opponents, 0 (free) .. ~1.5 (swarmed). */
export function pressureOn(ctx: SimCtx, p: PlayerSim): number {
  let sum = 0;
  for (const o of ctx.players) {
    if (!o.onPitch || o.team === p.team) continue;
    const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
    if (d < T.PRESSURE_RADIUS) sum += 1 - d / T.PRESSURE_RADIUS;
  }
  return Math.min(1.5, sum);
}

/**
 * `aim` is under-specified by the contract, so both readings are accepted:
 * a unit-length (or shorter) vector is a DIRECTION, anything longer is a
 * WORLD-SPACE TARGET POINT. A target point within a metre of the centre spot
 * is the only ambiguous case and it is harmless.
 */
export function aimPoint(p: PlayerSim, aim: Vec2 | undefined, fallbackDist: number): Vec2 {
  if (!aim) {
    const f = fromAngle(p.facing, fallbackDist);
    return { x: p.pos.x + f.x, z: p.pos.z + f.z };
  }
  const l = Math.hypot(aim.x, aim.z);
  if (l <= 1.001) {
    if (l < 1e-6) {
      const f = fromAngle(p.facing, fallbackDist);
      return { x: p.pos.x + f.x, z: p.pos.z + f.z };
    }
    return { x: p.pos.x + (aim.x / l) * fallbackDist, z: p.pos.z + (aim.z / l) * fallbackDist };
  }
  return { x: aim.x, z: aim.z };
}

/** Angular error added by the engine on top of whatever the brain asked for. */
function aimError(ctx: SimCtx, p: PlayerSim, rating: number, pressure: number): number {
  const base = lerp(T.AIM_ERROR_WORST, T.AIM_ERROR_BEST, norm(rating));
  const running = Math.hypot(p.vel.x, p.vel.z) / Math.max(1e-3, topSpeed(p));
  const sigma =
    base * (1 + T.PRESSURE_ERROR_GAIN * pressure) * (1 + T.RUNNING_ERROR_GAIN * running);
  return ctx.rng.gauss(sigma);
}

function powerError(ctx: SimCtx, rating: number): number {
  return 1 + ctx.rng.gauss(T.POWER_ERROR * (1.6 - norm(rating)));
}

/** Can this player legally put a foot (or a head) on the ball right now? */
export function canReachBall(ctx: SimCtx, p: PlayerSim): 'foot' | 'head' | null {
  if (!p.onPitch || p.fallenTimer > 0 || p.touchCooldown > 0) return null;
  const reach = p.slideTimer > 0 ? T.SLIDE_REACH : T.KICK_RADIUS;
  const d = distFlat(ctx.ball.pos, p.pos);
  if (d > reach) return null;
  const h = ctx.ball.pos.y;
  if (h <= T.FOOT_HEIGHT) return 'foot';
  if (h <= T.HEAD_HEIGHT && p.slideTimer <= 0) return 'head';
  return null;
}

function commitKick(ctx: SimCtx, p: PlayerSim, vel: Vec3, spin: Vec3, anim: PlayerSim['anim']): void {
  const b = ctx.ball;
  b.pos.y = Math.max(b.pos.y, BALL_RADIUS);
  b.vel.x = vel.x;
  b.vel.y = vel.y;
  b.vel.z = vel.z;
  b.spin.x = spin.x;
  b.spin.y = spin.y;
  b.spin.z = spin.z;
  b.ownerId = null;
  b.heldBy = null;
  b.heldFor = 0;
  b.controlLock = T.KICK_LOCKOUT;
  p.touchCooldown = T.KICK_COOLDOWN;
  p.actionLock = Math.max(p.actionLock, 0.14);
  p.anim = anim;
  p.dribbleTimer = 0;
  ctx.onDeliberateKick(p);
}

/** Low-angle ballistic solution: launch angle that lands `h` high at range `d`. */
function elevationFor(d: number, v: number, h: number): number {
  const g = T.GRAVITY;
  const theta = h / Math.max(1, d) + (g * Math.max(1, d)) / (2 * v * v);
  return clamp(theta, -0.06, 0.72);
}

/** Speed needed to reach `d` metres at launch angle `theta` (drag ignored). */
function ballisticSpeed(d: number, theta: number): number {
  const s = Math.sin(2 * theta);
  if (s < 1e-3) return T.CROSS_SPEED_MAX;
  return Math.sqrt((T.GRAVITY * d) / s);
}

export interface KickOutcome {
  kind: ActionKind;
  /** Set for shots so the referee can log them. */
  onTarget?: boolean;
}

/**
 * Resolves a kicking action. Returns null if the player could not get to the
 * ball this tick — the brain's command is simply dropped, which is correct:
 * you cannot pass a ball that is not there.
 */
export function resolveKick(
  ctx: SimCtx,
  p: PlayerSim,
  cmd: PlayerCommand,
): KickOutcome | null {
  const action = cmd.action;
  if (!action) return null;
  const reach = canReachBall(ctx, p);
  if (!reach) return null;

  const power = clamp(action.power, 0, 1);
  const pressure = pressureOn(ctx, p);
  const r = p.def.ratings;

  if (reach === 'head') return header(ctx, p, action.kind, power, pressure, action.aim);

  switch (action.kind) {
    case 'pass':
      return groundPass(ctx, p, power, pressure, action.aim, false);
    case 'through':
      return groundPass(ctx, p, power, pressure, action.aim, true);
    case 'lob':
      return lofted(ctx, p, power, pressure, action.aim, T.LOB_ANGLE, T.LOB_SPEED_MIN, T.LOB_SPEED_MAX, 'lob');
    case 'cross':
      return lofted(ctx, p, power, pressure, action.aim, T.CROSS_ANGLE, T.CROSS_SPEED_MIN, T.CROSS_SPEED_MAX, 'cross');
    case 'shoot':
      return shoot(ctx, p, power, pressure, action.aim);
    default:
      void r;
      return null;
  }
}

function groundPass(
  ctx: SimCtx,
  p: PlayerSim,
  power: number,
  pressure: number,
  aim: Vec2 | undefined,
  through: boolean,
): KickOutcome {
  const minS = through ? T.THROUGH_SPEED_MIN : T.PASS_SPEED_MIN;
  const maxS = through ? T.THROUGH_SPEED_MAX : T.PASS_SPEED_MAX;
  const target = aimPoint(p, aim, 12 + power * 18);
  const dx = target.x - ctx.ball.pos.x;
  const dz = target.z - ctx.ball.pos.z;
  const dist = Math.max(0.5, Math.hypot(dx, dz));

  // Weight the pass to the target: a brain asking for a 10 m pass at full
  // power should still get a 10 m pass, just a firm one.
  const wanted = Math.sqrt(2 * T.ROLL_DECEL * dist) * (through ? 1.18 : 1.0);
  let speed = clamp(lerp(wanted * 0.85, wanted * 1.25, power), minS, maxS);
  speed *= powerError(ctx, p.def.ratings.passing);

  const ang = angleOf({ x: dx, z: dz }) + aimError(ctx, p, p.def.ratings.passing, pressure);
  const d = fromAngle(ang, speed);
  // A touch of lift keeps the ball from grinding along the turf instantly.
  commitKick(ctx, p, { x: d.x, y: 0.35, z: d.z }, { x: 0, y: ctx.rng.spread(6), z: 0 }, 'pass');
  return { kind: through ? 'through' : 'pass' };
}

function lofted(
  ctx: SimCtx,
  p: PlayerSim,
  power: number,
  pressure: number,
  aim: Vec2 | undefined,
  angle: number,
  minS: number,
  maxS: number,
  kind: ActionKind,
): KickOutcome {
  const target = aimPoint(p, aim, 18 + power * 22);
  const dx = target.x - ctx.ball.pos.x;
  const dz = target.z - ctx.ball.pos.z;
  const dist = Math.max(1, Math.hypot(dx, dz));
  let speed = clamp(ballisticSpeed(dist, angle), minS, maxS) * (0.86 + 0.28 * power);
  speed *= powerError(ctx, p.def.ratings.passing);

  const ang = angleOf({ x: dx, z: dz }) + aimError(ctx, p, p.def.ratings.passing, pressure);
  const horiz = Math.cos(angle) * speed;
  const d = fromAngle(ang, horiz);
  // Crosses are struck across the ball: sidespin bends them back in.
  const curl =
    kind === 'cross'
      ? clamp(angleDelta(p.facing, ang) / 0.8, -1, 1) * T.CURL_SPIN_MAX * 0.7 + ctx.rng.spread(8)
      : ctx.rng.spread(10);
  commitKick(
    ctx,
    p,
    { x: d.x, y: Math.sin(angle) * speed, z: d.z },
    { x: 0, y: curl, z: T.LOFT_BACKSPIN },
    'pass',
  );
  return { kind };
}

function shoot(
  ctx: SimCtx,
  p: PlayerSim,
  power: number,
  pressure: number,
  aim: Vec2 | undefined,
): KickOutcome {
  const goalX = ctx.dir(p.team) * HALF_LENGTH;
  const target = aimPoint(p, aim, Math.max(6, Math.abs(goalX - p.pos.x)));
  const dx = target.x - ctx.ball.pos.x;
  const dz = target.z - ctx.ball.pos.z;
  const dist = Math.max(1, Math.hypot(dx, dz));

  let speed = lerp(T.SHOT_SPEED_MIN, T.SHOT_SPEED_MAX, power) *
    lerp(0.82, 1.0, norm(p.def.ratings.shooting));
  speed *= powerError(ctx, p.def.ratings.shooting);

  const ang = angleOf({ x: dx, z: dz }) + aimError(ctx, p, p.def.ratings.shooting, pressure) * 1.15;
  // Aim height: a placed shot stays down, a blast is lifted.
  const wantHeight = clamp(0.35 + power * 1.1 + ctx.rng.gauss(0.35), 0.05, 2.6);
  const theta = elevationFor(dist, speed, wantHeight);
  const horiz = Math.cos(theta) * speed;
  const d = fromAngle(ang, horiz);

  // Curl comes from striking across the ball: the wider the angle between the
  // body and the shot, the more the ball bends.
  const across = clamp(angleDelta(p.facing, ang) / 0.9, -1, 1);
  const curl = across * T.CURL_SPIN_MAX * lerp(0.5, 1.0, norm(p.def.ratings.shooting));

  commitKick(
    ctx,
    p,
    { x: d.x, y: Math.sin(theta) * speed, z: d.z },
    { x: 0, y: curl, z: T.LOFT_BACKSPIN * 0.5 },
    'shoot',
  );

  return { kind: 'shoot', onTarget: predictOnTarget(ctx, p.team) };
}

/** Rough forward projection: would this shot hit the frame if nobody touched it? */
export function predictOnTarget(ctx: SimCtx, team: TeamId): boolean {
  const goalX = ctx.dir(team) * HALF_LENGTH;
  const b = ctx.ball;
  const dx = goalX - b.pos.x;
  if (dx * b.vel.x <= 0) return false;
  const t = dx / b.vel.x;
  if (!Number.isFinite(t) || t <= 0 || t > 4) return false;
  const z = b.pos.z + b.vel.z * t;
  const y = b.pos.y + b.vel.y * t - 0.5 * T.GRAVITY * t * t;
  return Math.abs(z) < GOAL_WIDTH / 2 && y > 0 && y < GOAL_HEIGHT;
}

function header(
  ctx: SimCtx,
  p: PlayerSim,
  kind: ActionKind,
  power: number,
  pressure: number,
  aim: Vec2 | undefined,
): KickOutcome | null {
  if (kind === 'tackle' || kind === 'slide' || kind === 'shield' || kind === 'keeper-rush') {
    return null;
  }
  const h = norm(p.def.ratings.heading);
  const target = aimPoint(p, aim, 10 + power * 14);
  const dx = target.x - ctx.ball.pos.x;
  const dz = target.z - ctx.ball.pos.z;
  let speed = lerp(T.HEADER_SPEED_MIN, T.HEADER_SPEED_MAX, power) * lerp(0.65, 1.05, h);
  speed *= powerError(ctx, p.def.ratings.heading);

  // Headers are much less accurate than feet, especially for poor headers.
  const ang = angleOf({ x: dx, z: dz }) + aimError(ctx, p, p.def.ratings.heading, pressure) * 2.2;
  const theta = kind === 'shoot' ? 0.05 + ctx.rng.spread(0.08) : 0.24 + ctx.rng.spread(0.1);
  const d = fromAngle(ang, Math.cos(theta) * speed);
  commitKick(
    ctx,
    p,
    { x: d.x, y: Math.sin(theta) * speed, z: d.z },
    { x: 0, y: ctx.rng.spread(14), z: 0 },
    'header',
  );
  return kind === 'shoot'
    ? { kind: 'shoot', onTarget: predictOnTarget(ctx, p.team) }
    : { kind: 'pass' };
}

// ------------------------------------------------------------------ tackling

export interface ChallengeResult {
  targetId: string;
  won: boolean;
  foul: boolean;
  fromBehind: boolean;
  late: boolean;
  reckless: boolean;
}

/** Nearest opponent in front of `p` that is worth challenging. */
function challengeTarget(ctx: SimCtx, p: PlayerSim, reach: number): PlayerSim | null {
  let best: PlayerSim | null = null;
  let bestD = reach;
  for (const o of ctx.players) {
    if (!o.onPitch || o.team === p.team || o.fallenTimer > 0) continue;
    const dx = o.pos.x - p.pos.x;
    const dz = o.pos.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > bestD) continue;
    const forward = Math.cos(p.facing) * dx + Math.sin(p.facing) * dz;
    if (forward < -0.3 * d) continue;
    best = o;
    bestD = d;
  }
  return best;
}

export function resolveTackle(
  ctx: SimCtx,
  p: PlayerSim,
  sliding: boolean,
): ChallengeResult | null {
  if (p.actionLock > 0 || p.fallenTimer > 0) return null;

  const reach = sliding ? T.SLIDE_REACH : T.TACKLE_REACH;
  const speed = Math.hypot(p.vel.x, p.vel.z);

  if (sliding) {
    p.slideTimer = T.SLIDE_LOCK;
    p.actionLock = T.SLIDE_LOCK;
    p.anim = 'slide';
    const launch = fromAngle(p.facing, Math.max(speed, T.SLIDE_SPEED));
    p.vel.x = launch.x;
    p.vel.z = launch.z;
  } else {
    p.actionLock = T.TACKLE_LOCK;
    p.anim = 'tackle';
  }

  const ballDist = distFlat(ctx.ball.pos, p.pos);
  const winsBall = ballDist <= reach && ctx.ball.pos.y < T.HEAD_HEIGHT;
  const target = challengeTarget(ctx, p, reach + 0.3);

  // Poking the loose ball away with nobody to challenge is always clean.
  if (!target) {
    if (winsBall && p.touchCooldown <= 0) knockLoose(ctx, p, sliding ? 0.9 : 0.6);
    return null;
  }

  const carrier = ctx.ball.ownerId === target.id;
  const att =
    norm(target.def.ratings.dribbling) * 60 +
    norm(target.def.ratings.strength) * 30 +
    (target.shielding ? T.SHIELD_DEFENCE_BONUS : 0) +
    (carrier ? 8 : 0);
  const def =
    norm(p.def.ratings.defending) * 62 +
    norm(p.def.ratings.strength) * 28 +
    (sliding ? 10 : 0) +
    (winsBall ? 18 : -25);

  const won = ctx.rng.chance(sigmoid(def - att, T.DUEL_K));

  const toTarget = { x: target.pos.x - p.pos.x, z: target.pos.z - p.pos.z };
  const targetForward = { x: Math.cos(target.facing), z: Math.sin(target.facing) };
  const tl = Math.hypot(toTarget.x, toTarget.z) || 1;
  // Behind the man = approaching from the side his back is turned to.
  const fromBehind = (toTarget.x / tl) * targetForward.x + (toTarget.z / tl) * targetForward.z > 0.35;
  const late = !winsBall && ballDist > reach * 0.9;
  const reckless = sliding && speed > T.RECKLESS_SPEED && !winsBall;

  let foulP = sliding ? T.FOUL_BASE_SLIDE : T.FOUL_BASE_TACKLE;
  if (fromBehind) foulP += T.FOUL_FROM_BEHIND * (sliding ? 1.15 : 1);
  if (late) foulP += T.FOUL_LATE;
  if (!won) foulP += 0.18;
  // A good defender mistimes it less often.
  foulP *= lerp(1.5, 0.55, norm(p.def.ratings.defending));
  const foul = ctx.rng.chance(clamp(foulP, 0, 0.97));

  if (foul) {
    target.fallenTimer = T.FALLEN_LOCK;
    target.actionLock = T.FALLEN_LOCK;
    target.anim = 'fallen';
    target.vel.x *= 0.2;
    target.vel.z *= 0.2;
  } else if (won) {
    if (winsBall) knockLoose(ctx, p, sliding ? 1.1 : 0.7);
    target.actionLock = Math.max(target.actionLock, 0.22);
  } else {
    p.actionLock = Math.max(p.actionLock, sliding ? T.SLIDE_LOCK : 0.5);
  }

  ctx.events.push({ t: 'tackle', playerId: p.id, targetId: target.id, won: won && !foul });

  return { targetId: target.id, won: won && !foul, foul, fromBehind, late, reckless };
}

/** Pokes the ball away from the tackler, roughly forward. */
function knockLoose(ctx: SimCtx, p: PlayerSim, strength: number): void {
  const b = ctx.ball;
  const ang = p.facing + ctx.rng.spread(0.9);
  const sp = lerp(2.5, 8.0, strength) * ctx.rng.range(0.7, 1.2);
  const d = fromAngle(ang, sp);
  b.vel.x = d.x;
  b.vel.y = Math.max(b.vel.y, 0.6);
  b.vel.z = d.z;
  b.ownerId = null;
  b.controlLock = T.KICK_LOCKOUT;
  p.touchCooldown = T.KICK_COOLDOWN;
  ctx.onTouch(p);
}

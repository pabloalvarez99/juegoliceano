import type { PlayerCommand, Vec2 } from '@futbol/core';
import { BALL_RADIUS, GOAL_HEIGHT, GOAL_WIDTH, HALF_LENGTH } from '@futbol/core';
import type { SimCtx } from './context';
import type { PlayerSim } from './types';
import * as T from './tuning';
import { angleOf, clamp, distFlat, fromAngle, lerp, norm } from './math';
import { inPenaltyArea } from './geometry';

const HALF_GOAL_W = GOAL_WIDTH / 2;

const reactionOf = (k: PlayerSim): number =>
  lerp(T.KEEPER_REACTION_WORST, T.KEEPER_REACTION_BEST, norm(k.def.ratings.keeping));

const diveReachOf = (k: PlayerSim): number =>
  T.KEEPER_DIVE_REACH_BASE + T.KEEPER_DIVE_REACH_SPAN * norm(k.def.ratings.keeping);

/**
 * Where the keeper wants to stand: on the bisector of the shooting angle,
 * a little off his line. Narrowing the angle is most of goalkeeping.
 */
export function keeperSlot(ctx: SimCtx, k: PlayerSim): Vec2 {
  const sx = -ctx.dir(k.team); // sign of the goal he defends
  const gx = sx * HALF_LENGTH;
  const b = ctx.ball.pos;

  const dx = Math.abs(b.x - gx);
  const dz = b.z;
  const advance = Math.min(T.KEEPER_MAX_ADVANCE, dx * T.KEEPER_ADVANCE_FRACTION);
  // Track the ball across the mouth, but never leave a post exposed.
  const z = clamp(dz * 0.32, -HALF_GOAL_W * 0.82, HALF_GOAL_W * 0.82);
  return { x: gx - sx * (0.35 + advance), z };
}

/**
 * Fallback goalkeeper behaviour. Crew C owns the brains, so this only runs
 * when the keeper is given no input at all: it stops the goal standing empty.
 */
export function keeperAutoCommand(ctx: SimCtx, k: PlayerSim, cmd: PlayerCommand): PlayerCommand {
  const idle = Math.hypot(cmd.move.x, cmd.move.z) < 1e-3 && cmd.action === null;
  if (!idle) return cmd;

  const sx = -ctx.dir(k.team);
  const b = ctx.ball.pos;
  const loose = ctx.ball.ownerId === null || ctx.byId(ctx.ball.ownerId)?.team !== k.team;
  const nearBall = distFlat(b, k.pos) < 6.5 && inPenaltyArea(b, sx) && loose;

  const target: Vec2 = nearBall ? { x: b.x, z: b.z } : keeperSlot(ctx, k);
  const dx = target.x - k.pos.x;
  const dz = target.z - k.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.25) return { move: { x: 0, z: 0 }, sprint: false, action: null };
  const intensity = clamp(d / 3, 0.25, 1);
  return {
    move: { x: (dx / d) * intensity, z: (dz / d) * intensity },
    sprint: nearBall || d > 6,
    action: null,
  };
}

/** `keeper-rush`: commit to coming off the line for the ball. */
export function keeperRush(ctx: SimCtx, k: PlayerSim): void {
  const b = ctx.ball.pos;
  const dx = b.x - k.pos.x;
  const dz = b.z - k.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const sp = Math.min(T.KEEPER_DIVE_SPEED, 5.5 + norm(k.def.ratings.keeping) * 2.5);
  k.vel.x = (dx / d) * sp;
  k.vel.z = (dz / d) * sp;
  k.facing = angleOf({ x: dx, z: dz });
  k.anim = 'run';
}

/**
 * Shot-stopping. Runs every tick for both keepers: anticipate, throw yourself,
 * then either hold it or push it away.
 */
export function keeperReflex(ctx: SimCtx, k: PlayerSim, dt: number): void {
  if (!k.onPitch || !k.isKeeper) return;
  const b = ctx.ball;
  if (b.heldBy) return;

  const sx = -ctx.dir(k.team);
  const gx = sx * HALF_LENGTH;

  anticipate(ctx, k, sx, gx, dt);

  // Contact: hands on the ball.
  if (!inPenaltyArea(k.pos, sx)) return;
  const reach = k.fallenTimer > 0 || k.actionLock > 0 ? diveReachOf(k) * 0.85 : 1.05;
  const flat = distFlat(b.pos, k.pos);
  const high = b.pos.y;
  if (flat > reach || high > 2.5) return;
  if (b.controlLock > 0) return;

  const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
  if (speed < 0.5 && b.ownerId === k.id) return;

  const pSave = clamp(0.42 + 0.52 * norm(k.def.ratings.keeping) - speed * 0.011, 0.12, 0.97);
  if (!ctx.rng.chance(pSave)) return;

  ctx.events.push({ t: 'save', keeperId: k.id });
  const pCatch =
    lerp(T.KEEPER_CATCH_WORST, T.KEEPER_CATCH_BEST, norm(k.def.ratings.keeping)) -
    clamp((speed - 12) * 0.03, 0, 0.55);

  if (ctx.rng.chance(clamp(pCatch, 0.05, 0.95))) {
    b.heldBy = k.id;
    b.heldFor = T.KEEPER_HOLD_SECONDS;
    b.ownerId = k.id;
    b.vel.x = 0;
    b.vel.y = 0;
    b.vel.z = 0;
    k.anim = 'catch';
    ctx.onTouch(k);
  } else {
    // Parry: shove it away from the middle, out toward the flanks.
    const away = b.pos.z >= 0 ? 1 : -1;
    const ang = angleOf({ x: -sx, z: away * 1.4 }) + ctx.rng.spread(0.4);
    const v = fromAngle(ang, T.PARRY_SPEED * ctx.rng.range(0.7, 1.4));
    b.vel.x = v.x;
    b.vel.z = v.z;
    b.vel.y = Math.max(1.5, speed * 0.16);
    b.ownerId = null;
    b.controlLock = T.KICK_LOCKOUT;
    k.anim = 'dive';
    ctx.onTouch(k);
  }
}

/** Decide whether to launch a dive at an incoming shot. */
function anticipate(ctx: SimCtx, k: PlayerSim, sx: number, gx: number, dt: number): void {
  void dt;
  if (k.actionLock > 0 || k.fallenTimer > 0) return;
  const b = ctx.ball;
  const vx = b.vel.x;
  if (Math.abs(vx) < 3) return;
  const t = (gx - b.pos.x) / vx;
  if (!Number.isFinite(t) || t <= 0 || t > 1.5) return;

  const z = b.pos.z + b.vel.z * t;
  const y = b.pos.y + b.vel.y * t - 0.5 * T.GRAVITY * t * t;
  if (Math.abs(z) > HALF_GOAL_W + 1.0 || y > GOAL_HEIGHT + 0.4 || y < -0.2) return;

  const reaction = reactionOf(k);
  if (t > reaction + 0.30) return; // still time to shuffle across, no need to dive

  const gap = z - k.pos.z;
  const reach = diveReachOf(k);
  if (Math.abs(gap) < 0.45) return; // it is coming straight at him
  if (Math.abs(gap) > reach + 0.9) return; // hopeless, do not bother

  k.diveSide = gap > 0 ? 1 : -1;
  k.actionLock = T.KEEPER_DIVE_LOCK;
  k.fallenTimer = T.KEEPER_DIVE_LOCK;
  k.anim = 'dive';
  const dirX = (gx - k.pos.x) * 0.15;
  const v = { x: dirX, z: Math.sign(gap) * T.KEEPER_DIVE_SPEED };
  k.vel.x = v.x;
  k.vel.z = v.z;
  void sx;
}

/** Releases a held ball: a throw to a team-mate, or a punt if nobody is on. */
export function keeperDistribute(ctx: SimCtx, k: PlayerSim): void {
  const b = ctx.ball;
  const dir = ctx.dir(k.team);

  let best: PlayerSim | null = null;
  let bestScore = -Infinity;
  for (const m of ctx.players) {
    if (!m.onPitch || m.team !== k.team || m.id === k.id) continue;
    const d = distFlat({ x: k.pos.x, y: 0, z: k.pos.z }, m.pos);
    if (d > 34) continue;
    const score = (m.pos.x - k.pos.x) * dir - d * 0.25;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }

  b.heldBy = null;
  b.heldFor = 0;
  b.ownerId = null;
  b.controlLock = T.KICK_LOCKOUT;
  b.pos.y = Math.max(b.pos.y, BALL_RADIUS + 0.6);
  k.anim = 'throw';
  k.touchCooldown = T.KICK_COOLDOWN;

  if (best) {
    const dx = best.pos.x - b.pos.x;
    const dz = best.pos.z - b.pos.z;
    const d = Math.max(2, Math.hypot(dx, dz));
    const sp = clamp(Math.sqrt(2 * T.ROLL_DECEL * d), 8, T.KEEPER_THROW_SPEED);
    const ang = angleOf({ x: dx, z: dz }) + ctx.rng.spread(0.05);
    const v = fromAngle(ang, sp);
    b.vel.x = v.x;
    b.vel.y = 1.6;
    b.vel.z = v.z;
  } else {
    const ang = ctx.rng.spread(0.5) + (dir > 0 ? 0 : Math.PI);
    const v = fromAngle(ang, 21);
    b.vel.x = v.x;
    b.vel.y = 11;
    b.vel.z = v.z;
  }
  b.spin.x = 0;
  b.spin.y = ctx.rng.spread(6);
  b.spin.z = T.LOFT_BACKSPIN * 0.4;
  ctx.onDeliberateKick(k);
}

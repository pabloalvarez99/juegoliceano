import { BALL_RADIUS } from '@futbol/core';
import type { SimCtx } from './context';
import type { PlayerSim } from './types';
import * as T from './tuning';
import { angleOf, clamp, distFlat, fromAngle, lerp, norm } from './math';
import { topSpeed } from './kinematics';

/**
 * Possession is not a joint: `ownerId` only says who is controlling the ball
 * at this instant. The ball keeps rolling on its own between touches and a
 * heavy touch hands it to whoever is closest.
 */
export function updateControl(ctx: SimCtx, dt: number): void {
  const b = ctx.ball;
  b.controlLock = Math.max(0, b.controlLock - dt);

  if (b.heldBy) {
    holdByKeeper(ctx, dt);
    return;
  }

  const owner = ctx.byId(b.ownerId);
  if (owner && (!owner.onPitch || owner.fallenTimer > 0 || distFlat(b.pos, owner.pos) > T.LOSE_RADIUS)) {
    b.ownerId = null;
  }

  if (b.controlLock <= 0 && b.pos.y <= T.FOOT_HEIGHT + 0.35) {
    contestControl(ctx);
  }

  const nowOwner = ctx.byId(b.ownerId);
  if (nowOwner) dribble(ctx, nowOwner, dt);
}

function controlScore(p: PlayerSim, d: number): number {
  const skill = norm(p.def.ratings.dribbling) * 0.5 + norm(p.def.ratings.defending) * 0.3 +
    norm(p.def.ratings.strength) * 0.2;
  return (T.CONTROL_RADIUS - d) * 3 + skill;
}

function contestControl(ctx: SimCtx): void {
  const b = ctx.ball;
  let best: PlayerSim | null = null;
  let bestScore = -Infinity;

  for (const p of ctx.players) {
    if (!p.onPitch || p.fallenTimer > 0 || p.touchCooldown > 0) continue;
    const d = distFlat(b.pos, p.pos);
    if (d > T.CONTROL_RADIUS) continue;
    const s = controlScore(p, d) + (p.id === b.ownerId ? 0.45 : 0);
    if (s > bestScore) {
      bestScore = s;
      best = p;
    }
  }

  if (!best) return;
  if (best.id === b.ownerId) return;

  b.ownerId = best.id;
  best.dribbleTimer = 0;
  // Taking the ball off a moving ball costs a moment of control.
  const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
  const skill = norm(best.def.ratings.dribbling);
  const spill = clamp((speed - 6) * 0.06 * (1.4 - skill), 0, 0.9);
  b.vel.x *= spill;
  b.vel.y *= spill * 0.4;
  b.vel.z *= spill;
  ctx.onTouch(best);
}

function dribble(ctx: SimCtx, p: PlayerSim, dt: number): void {
  void dt;
  const b = ctx.ball;
  if (p.dribbleTimer > 0) return;
  if (b.pos.y > T.FOOT_HEIGHT) return;

  const speed = Math.hypot(p.vel.x, p.vel.z);
  const top = topSpeed(p);
  const effort = clamp(speed / Math.max(1e-3, top), 0, 1);
  const skill = norm(p.def.ratings.dribbling);

  const interval = lerp(T.TOUCH_INTERVAL_SLOW, T.TOUCH_INTERVAL_FAST, effort);
  // Running flat out pushes the ball further away — that is the whole point.
  let lead = T.TOUCH_LEAD_BASE + T.TOUCH_LEAD_PER_SPEED * speed * (1.35 - 0.6 * skill);
  if (p.shielding) lead = 0.42;

  let dir = speed > 0.5 ? angleOf(p.vel) : p.facing;
  if (p.shielding) dir = p.facing + Math.PI * 0.85;

  // Bad touch: fast feet and a poor first touch let the ball get away.
  const badChance = T.BAD_TOUCH_MAX * effort * (1 - skill * 0.85);
  if (!p.shielding && ctx.rng.chance(badChance)) {
    lead *= ctx.rng.range(1.9, 2.8);
    dir += ctx.rng.spread(0.55);
  } else {
    dir += ctx.rng.spread(0.06);
  }

  const targetX = p.pos.x + Math.cos(dir) * lead;
  const targetZ = p.pos.z + Math.sin(dir) * lead;
  const travel = Math.hypot(targetX - b.pos.x, targetZ - b.pos.z);
  const need = travel / interval;
  const kickSpeed = clamp(need, 0.4, 14);
  const kickDir = angleOf({ x: targetX - b.pos.x, z: targetZ - b.pos.z });
  const v = fromAngle(kickDir, kickSpeed);

  b.pos.y = Math.max(b.pos.y, BALL_RADIUS);
  b.vel.x = v.x;
  b.vel.z = v.z;
  b.vel.y = Math.max(b.vel.y, 0.0);
  b.spin.y = ctx.rng.spread(4);
  p.dribbleTimer = interval;
  ctx.onTouch(p);
}

function holdByKeeper(ctx: SimCtx, dt: number): void {
  const b = ctx.ball;
  const k = ctx.byId(b.heldBy);
  if (!k || !k.onPitch) {
    b.heldBy = null;
    return;
  }
  const f = fromAngle(k.facing, 0.35);
  b.pos.x = k.pos.x + f.x;
  b.pos.z = k.pos.z + f.z;
  b.pos.y = 1.0;
  b.vel.x = 0;
  b.vel.y = 0;
  b.vel.z = 0;
  b.spin.x = 0;
  b.spin.y = 0;
  b.spin.z = 0;
  b.ownerId = k.id;
  k.anim = 'catch';
  b.heldFor -= dt;
}

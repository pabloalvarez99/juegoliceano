import type { MatchEvent, Vec3 } from '@futbol/core';
import {
  BALL_RADIUS,
  GOAL_DEPTH,
  GOAL_HEIGHT,
  GOAL_WIDTH,
  HALF_LENGTH,
  HALF_WIDTH,
} from '@futbol/core';
import type { BallSim } from './types';
import * as T from './tuning';
import { cross3 } from './math';

const HALF_GOAL_W = GOAL_WIDTH / 2;

/**
 * Integrates the ball for `dt` seconds.
 *
 * The ball is a free body at all times — nothing in here knows about
 * possession. Substepping keeps a 34 m/s shot from tunnelling through a post
 * or through the goal line between two ticks.
 */
export function integrateBall(ball: BallSim, dt: number, out: MatchEvent[]): void {
  const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
  // One substep per 8 cm of travel, so the smallest thing we can hit (a post,
  // radius 6 cm) is never skipped over.
  const steps = Math.min(10, Math.max(1, Math.ceil((speed * dt) / 0.08)));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) substep(ball, h, out);
}

function substep(ball: BallSim, dt: number, out: MatchEvent[]): void {
  const v = ball.vel;
  const p = ball.pos;
  const airborne = p.y > BALL_RADIUS + 1e-4 || v.y > 0.01;

  const sp = Math.hypot(v.x, v.y, v.z);
  if (sp > 1e-6) {
    // Quadratic drag.
    const d = T.AIR_DRAG * sp * dt;
    v.x -= v.x * d;
    v.y -= v.y * d;
    v.z -= v.z * d;
  }

  if (airborne) {
    v.y -= T.GRAVITY * dt;
    // Magnus: this is what bends a cross away from the keeper.
    const m = cross3(ball.spin, v);
    v.x += m.x * T.MAGNUS * dt;
    v.y += m.y * T.MAGNUS * dt;
    v.z += m.z * T.MAGNUS * dt;
  }

  p.x += v.x * dt;
  p.y += v.y * dt;
  p.z += v.z * dt;

  // Spin bleeds off.
  const decay = Math.exp(-dt / T.SPIN_DECAY_TAU);
  ball.spin.x *= decay;
  ball.spin.y *= decay;
  ball.spin.z *= decay;

  groundContact(ball, dt);
  woodwork(ball, out);
  netting(ball);

  if (Math.hypot(v.x, v.y, v.z) < T.BALL_REST_SPEED && p.y <= BALL_RADIUS + 1e-3) {
    v.x = 0;
    v.y = 0;
    v.z = 0;
    p.y = BALL_RADIUS;
  }
}

function groundContact(ball: BallSim, dt: number): void {
  const p = ball.pos;
  const v = ball.vel;
  if (p.y > BALL_RADIUS) return;
  p.y = BALL_RADIUS;

  if (v.y < -T.BOUNCE_SETTLE_SPEED) {
    v.y = -v.y * T.BOUNCE_RESTITUTION;
    // Turf grabs the ball: it sheds tangential speed and the spin bites,
    // so backspin checks the ball up and topspin skids it on.
    v.x = v.x * T.BOUNCE_TANGENT_KEEP + ball.spin.z * 0.012;
    v.z = v.z * T.BOUNCE_TANGENT_KEEP - ball.spin.x * 0.012;
    ball.spin.x *= 0.6;
    ball.spin.z *= 0.6;
    return;
  }

  // Rolling.
  if (v.y < 0) v.y = 0;
  const s = Math.hypot(v.x, v.z);
  if (s <= 1e-6) return;
  const drop = T.ROLL_DECEL * dt;
  if (drop >= s) {
    v.x = 0;
    v.z = 0;
    return;
  }
  const k = (s - drop) / s;
  v.x *= k;
  v.z *= k;
  // Sidespin curls a rolling ball; small, but it sells a bending corner.
  const curl = ball.spin.y * T.ROLL_CURL * dt;
  const nx = v.x - v.z * curl;
  const nz = v.z + v.x * curl;
  v.x = nx;
  v.z = nz;
}

/** Posts and crossbar of both goals. Emits `woodwork` on contact. */
function woodwork(ball: BallSim, out: MatchEvent[]): void {
  const p = ball.pos;
  const v = ball.vel;
  const rr = BALL_RADIUS + T.WOODWORK_RADIUS;

  for (const sx of [-1, 1] as const) {
    const gx = sx * HALF_LENGTH;

    // Uprights: vertical cylinders at the two front corners of the frame.
    if (p.y < GOAL_HEIGHT + T.WOODWORK_RADIUS) {
      for (const sz of [-1, 1] as const) {
        const pz = sz * HALF_GOAL_W;
        const dx = p.x - gx;
        const dz = p.z - pz;
        const d = Math.hypot(dx, dz);
        if (d < rr && d > 1e-6) {
          const nx = dx / d;
          const nz = dz / d;
          const vn = v.x * nx + v.z * nz;
          if (vn < 0) {
            v.x -= (1 + T.WOODWORK_RESTITUTION) * vn * nx;
            v.z -= (1 + T.WOODWORK_RESTITUTION) * vn * nz;
            p.x = gx + nx * rr;
            p.z = pz + nz * rr;
            out.push({ t: 'woodwork', part: 'post' });
          }
        }
      }
    }

    // Crossbar: horizontal cylinder spanning the mouth.
    if (Math.abs(p.z) < HALF_GOAL_W) {
      const dx = p.x - gx;
      const dy = p.y - GOAL_HEIGHT;
      const d = Math.hypot(dx, dy);
      if (d < rr && d > 1e-6) {
        const nx = dx / d;
        const ny = dy / d;
        const vn = v.x * nx + v.y * ny;
        if (vn < 0) {
          v.x -= (1 + T.WOODWORK_RESTITUTION) * vn * nx;
          v.y -= (1 + T.WOODWORK_RESTITUTION) * vn * ny;
          p.x = gx + nx * rr;
          p.y = GOAL_HEIGHT + ny * rr;
          out.push({ t: 'woodwork', part: 'bar' });
        }
      }
    }
  }
}

/** Once the ball is inside the frame the net stops it dead-ish. */
function netting(ball: BallSim): void {
  const p = ball.pos;
  const v = ball.vel;
  const sx = p.x > 0 ? 1 : -1;
  const beyond = Math.abs(p.x) - HALF_LENGTH;
  if (beyond <= 0) return;
  if (Math.abs(p.z) > HALF_GOAL_W || p.y > GOAL_HEIGHT) return;

  const back = HALF_LENGTH + GOAL_DEPTH - BALL_RADIUS;
  if (Math.abs(p.x) > back) {
    p.x = sx * back;
    if (v.x * sx > 0) v.x = -v.x * T.NET_RESTITUTION;
  }
  const sideLimit = HALF_GOAL_W - BALL_RADIUS;
  if (Math.abs(p.z) > sideLimit) {
    const sz = p.z > 0 ? 1 : -1;
    p.z = sz * sideLimit;
    if (v.z * sz > 0) v.z = -v.z * T.NET_RESTITUTION;
  }
  if (p.y > GOAL_HEIGHT - BALL_RADIUS) {
    p.y = GOAL_HEIGHT - BALL_RADIUS;
    if (v.y > 0) v.y = -v.y * T.NET_RESTITUTION;
  }
}

/** Ball is entirely past the touchline. */
export function isOverTouchline(pos: Vec3): boolean {
  return Math.abs(pos.z) > HALF_WIDTH + BALL_RADIUS + T.OUT_EPSILON;
}

/** Ball is entirely past a goal line (the plane, regardless of the frame). */
export function isOverGoalLine(pos: Vec3): boolean {
  return Math.abs(pos.x) > HALF_LENGTH + BALL_RADIUS + T.OUT_EPSILON;
}

/**
 * A goal: the WHOLE ball past the line, between the posts and under the bar.
 * Returns the sign of the goal line it went through, or 0.
 */
export function goalCrossed(pos: Vec3): -1 | 0 | 1 {
  // Goals are stricter than generic out-of-play detection: no tolerance is
  // allowed here because the entire sphere must be beyond the plane.
  if (Math.abs(pos.x) <= HALF_LENGTH + BALL_RADIUS) return 0;
  if (Math.abs(pos.z) + BALL_RADIUS >= HALF_GOAL_W) return 0;
  if (pos.y + BALL_RADIUS >= GOAL_HEIGHT) return 0;
  return pos.x > 0 ? 1 : -1;
}

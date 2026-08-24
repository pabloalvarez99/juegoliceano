import type { PlayerCommand, Vec2 } from '@futbol/core';
import { HALF_LENGTH, HALF_WIDTH } from '@futbol/core';
import type { PlayerSim } from './types';
import * as T from './tuning';
import { angleDelta, angleOf, clamp, fromAngle, norm } from './math';

export const topSpeed = (p: PlayerSim): number =>
  T.SPEED_BASE + T.SPEED_SPAN * norm(p.def.ratings.pace);

export const accelOf = (p: PlayerSim): number =>
  T.ACCEL_BASE + T.ACCEL_SPAN * norm(p.def.ratings.accel);

/** Fatigue never freezes a player, it just takes the top off his legs. */
export const staminaFactor = (p: PlayerSim): number =>
  T.TIRED_FLOOR + (1 - T.TIRED_FLOOR) * clamp(p.stamina, 0, 1);

/**
 * One tick of legs.
 *
 * The model is deliberately two-stage: the direction of travel can only rotate
 * so fast (and slower the quicker you are going), and only then does the
 * player accelerate along it. That is where the PES-ish inertia comes from —
 * you cannot flick a sprinting player 90 degrees, you have to check first.
 */
export function stepPlayer(p: PlayerSim, cmd: PlayerCommand, dt: number): void {
  const intent = Math.min(1, Math.hypot(cmd.move.x, cmd.move.z));
  const locked = p.actionLock > 0 || p.fallenTimer > 0;

  let desiredSpeed = 0;
  let desiredDir = p.facing;

  if (!locked && intent > 1e-3) {
    desiredDir = angleOf(cmd.move);
    const sprinting = cmd.sprint && p.stamina > 0.02;
    const cap = topSpeed(p) * (sprinting ? 1 : T.JOG_FRACTION) * staminaFactor(p);
    desiredSpeed = cap * intent;
    if (p.shielding) desiredSpeed *= T.SHIELD_SPEED_FACTOR;
  }

  const speed = Math.hypot(p.vel.x, p.vel.z);
  let dir = speed > 1e-4 ? angleOf(p.vel) : p.facing;

  if (!locked) {
    const turnRate = T.TURN_BASE / (1 + speed / T.TURN_REF);
    const delta = angleDelta(dir, desiredDir);
    const maxTurn = turnRate * dt;
    // A hard change of direction forces a check: you have to shed speed to
    // pull it off, exactly like planting a foot to turn.
    const absDelta = Math.abs(delta);
    if (absDelta > T.TURN_BRAKE_ANGLE) {
      const over = (absDelta - T.TURN_BRAKE_ANGLE) / (Math.PI - T.TURN_BRAKE_ANGLE);
      desiredSpeed *= clamp(1 - over * 0.85, 0.1, 1);
    }
    dir += clamp(delta, -maxTurn, maxTurn);
  } else {
    desiredSpeed = 0;
  }

  const a = accelOf(p);
  let newSpeed: number;
  if (desiredSpeed > speed) {
    newSpeed = Math.min(desiredSpeed, speed + a * dt);
  } else {
    // Sliding players keep their momentum; everyone else brakes.
    const brake = p.slideTimer > 0 ? a * 0.55 : a * T.BRAKE_FACTOR;
    newSpeed = Math.max(desiredSpeed, speed - brake * dt);
  }

  const nv = fromAngle(dir, newSpeed);
  p.vel.x = nv.x;
  p.vel.z = nv.z;
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;

  // Facing follows the run, but can be overridden by an action that tick.
  if (!locked) {
    const want = newSpeed > 0.4 ? dir : desiredSpeed > 0 ? desiredDir : p.facing;
    p.facing += clamp(angleDelta(p.facing, want), -T.FACING_TURN_RATE * dt, T.FACING_TURN_RATE * dt);
  }

  updateStamina(p, cmd, newSpeed, dt);
  updateTimers(p, dt);
  advanceAnim(p, newSpeed, dt);
}

function updateStamina(p: PlayerSim, cmd: PlayerCommand, speed: number, dt: number): void {
  const drainSeconds =
    T.SPRINT_DRAIN_SECONDS_BASE + T.SPRINT_DRAIN_SECONDS_SPAN * norm(p.def.ratings.stamina);
  const effort = speed / Math.max(1e-3, topSpeed(p));
  if (cmd.sprint && effort > T.JOG_FRACTION * 0.9) {
    p.stamina -= dt / drainSeconds;
  } else {
    // Recovery scales with how easy you are taking it.
    p.stamina += (dt / T.RECOVER_SECONDS) * (1 - Math.min(1, effort));
  }
  p.stamina = clamp(p.stamina, 0, 1);
}

function updateTimers(p: PlayerSim, dt: number): void {
  p.touchCooldown = Math.max(0, p.touchCooldown - dt);
  p.dribbleTimer = Math.max(0, p.dribbleTimer - dt);
  p.actionLock = Math.max(0, p.actionLock - dt);
  if (p.slideTimer > 0) {
    p.slideTimer = Math.max(0, p.slideTimer - dt);
    if (p.slideTimer === 0) p.fallenTimer = Math.max(p.fallenTimer, 0.35);
  }
  if (p.fallenTimer > 0) {
    p.fallenTimer = Math.max(0, p.fallenTimer - dt);
    if (p.fallenTimer === 0) p.diveSide = 0;
  }
}

function advanceAnim(p: PlayerSim, speed: number, dt: number): void {
  if (p.slideTimer > 0) {
    p.anim = 'slide';
  } else if (p.fallenTimer > 0) {
    p.anim = p.diveSide !== 0 ? 'dive' : 'fallen';
  } else if (p.actionLock > 0 && p.anim !== 'idle') {
    // Keep whatever action animation was set this tick.
  } else if (speed > topSpeed(p) * 0.85) {
    p.anim = 'sprint';
  } else if (speed > topSpeed(p) * 0.45) {
    p.anim = 'run';
  } else if (speed > 0.35) {
    p.anim = 'walk';
  } else {
    p.anim = 'idle';
  }
  const rate = p.anim === 'idle' ? 0.8 : 0.55 + speed * 0.32;
  p.animPhase = (p.animPhase + rate * dt) % 1;
}

/**
 * Bodies cannot overlap. Separation is biased by strength, so a 90-strength
 * centre back shoves a winger off the ball rather than the other way round.
 */
export function resolveBodies(players: readonly PlayerSim[], dt: number): void {
  const n = players.length;
  for (let i = 0; i < n; i++) {
    const a = players[i];
    if (!a || !a.onPitch) continue;
    for (let j = i + 1; j < n; j++) {
      const b = players[j];
      if (!b || !b.onPitch) continue;
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const d2 = dx * dx + dz * dz;
      const min = T.BODY_RADIUS * 2;
      if (d2 >= min * min) continue;

      const d = Math.sqrt(d2);
      // Exact overlap has no geometric normal. Pick one from stable array
      // order rather than random noise, preserving determinism.
      const overlapAngle = ((i * 17 + j * 31) % 32) * (Math.PI / 16);
      const nx = d > 1e-6 ? dx / d : Math.cos(overlapAngle);
      const nz = d > 1e-6 ? dz / d : Math.sin(overlapAngle);
      const overlap = min - d;

      const sa = norm(a.def.ratings.strength) + (a.shielding ? 0.25 : 0);
      const sb = norm(b.def.ratings.strength) + (b.shielding ? 0.25 : 0);
      const total = sa + sb + 1e-6;
      // The weaker body gives more ground.
      const wa = sb / total;
      const wb = sa / total;

      a.pos.x -= nx * overlap * wa;
      a.pos.z -= nz * overlap * wa;
      b.pos.x += nx * overlap * wb;
      b.pos.z += nz * overlap * wb;

      const shove = T.PUSH_STIFFNESS * overlap * dt * T.JOSTLE_GAIN;
      a.vel.x -= nx * shove * wa;
      a.vel.z -= nz * shove * wa;
      b.vel.x += nx * shove * wb;
      b.vel.z += nz * shove * wb;
    }
  }
}

/** Keeps everyone on (or just beside) the pitch. */
export function confine(p: PlayerSim): void {
  const lx = HALF_LENGTH + T.PITCH_MARGIN;
  const lz = HALF_WIDTH + T.PITCH_MARGIN;
  if (p.pos.x < -lx) {
    p.pos.x = -lx;
    if (p.vel.x < 0) p.vel.x = 0;
  } else if (p.pos.x > lx) {
    p.pos.x = lx;
    if (p.vel.x > 0) p.vel.x = 0;
  }
  if (p.pos.z < -lz) {
    p.pos.z = -lz;
    if (p.vel.z < 0) p.vel.z = 0;
  } else if (p.pos.z > lz) {
    p.pos.z = lz;
    if (p.vel.z > 0) p.vel.z = 0;
  }
}

/** Nudges a player toward a target; used to dress restarts legally. */
export function walkToward(p: PlayerSim, target: Vec2, dt: number, speed = 3.2): void {
  const dx = target.x - p.pos.x;
  const dz = target.z - p.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) {
    p.vel.x = 0;
    p.vel.z = 0;
    return;
  }
  const s = Math.min(speed, d / Math.max(dt, 1e-4));
  p.vel.x = (dx / d) * s;
  p.vel.z = (dz / d) * s;
  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  p.facing = angleOf({ x: dx, z: dz } as Vec2);
  p.anim = s > 3.0 ? 'run' : 'walk';
  p.animPhase = (p.animPhase + (0.55 + s * 0.32) * dt) % 1;
}

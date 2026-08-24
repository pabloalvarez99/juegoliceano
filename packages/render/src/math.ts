// Small, dependency free maths used by the camera director, the interpolator
// and the pose solver. Nothing here imports three, so it all runs under vitest
// in plain node.

export interface V3 { x: number; y: number; z: number }
export interface V2 { x: number; z: number }

export const DEG = Math.PI / 180;

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Maps v from [inMin, inMax] into [0, 1], clamped. */
export const remap01 = (v: number, inMin: number, inMax: number): number =>
  inMax === inMin ? 0 : clamp((v - inMin) / (inMax - inMin), 0, 1);

export const smoothstep = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const length = (a: V3): number => Math.hypot(a.x, a.y, a.z);
export const distance = (a: V3, b: V3): number => length(sub(a, b));

export function normalize(a: V3): V3 {
  const l = length(a);
  return l > 1e-9 ? scale(a, 1 / l) : v3(0, 0, 0);
}

export function lerpV3(a: V3, b: V3, t: number): V3 {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
}

/** Clamps a vector's magnitude, keeping its direction. */
export function clampLength(a: V3, max: number): V3 {
  const l = length(a);
  return l > max && l > 1e-9 ? scale(a, max / l) : { ...a };
}

/** Signed shortest delta from a to b, in (-PI, PI]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/** Interpolates angles the short way round, so facing never spins backwards. */
export function lerpAngle(a: number, b: number, t: number): number {
  return a + angleDelta(a, b) * t;
}

/** Interpolates a cyclic 0..1 phase without a jump when it wraps past 1. */
export function lerpPhase(a: number, b: number, t: number): number {
  let d = (b - a) % 1;
  if (d > 0.5) d -= 1;
  if (d <= -0.5) d += 1;
  const v = (a + d * t) % 1;
  return v < 0 ? v + 1 : v;
}

/**
 * Critically damped smoothing (the classic Game Programming Gems spring).
 * It never overshoots, it is frame rate independent and, unlike an
 * exponential lerp, it keeps velocity continuous, which is what stops a chase
 * camera from feeling nauseating.
 */
export function smoothDamp(
  current: number,
  target: number,
  velocity: { v: number },
  smoothTime: number,
  dt: number,
  maxSpeed = Infinity,
): number {
  const st = Math.max(1e-4, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const maxChange = maxSpeed * st;
  const change = clamp(current - target, -maxChange, maxChange);
  const goal = current - change;
  const temp = (velocity.v + omega * change) * dt;
  velocity.v = (velocity.v - omega * temp) * exp;
  let output = goal + (change + temp) * exp;
  // Kill the tiny overshoot the discrete integration can introduce.
  if (target - current > 0 === output > target) {
    output = target;
    velocity.v = (output - target) / dt;
  }
  return output;
}

export function smoothDampV3(
  current: V3,
  target: V3,
  velocity: V3,
  smoothTime: number,
  dt: number,
  maxSpeed = Infinity,
): V3 {
  const vx = { v: velocity.x };
  const vy = { v: velocity.y };
  const vz = { v: velocity.z };
  const out = {
    x: smoothDamp(current.x, target.x, vx, smoothTime, dt, maxSpeed),
    y: smoothDamp(current.y, target.y, vy, smoothTime, dt, maxSpeed),
    z: smoothDamp(current.z, target.z, vz, smoothTime, dt, maxSpeed),
  };
  velocity.x = vx.v;
  velocity.y = vy.v;
  velocity.z = vz.v;
  return out;
}

export interface CameraPose {
  position: V3;
  target: V3;
  /** Vertical field of view in degrees. */
  fov: number;
}

export interface ViewBasis { forward: V3; right: V3; up: V3 }

const WORLD_UP: V3 = { x: 0, y: 1, z: 0 };

export function viewBasis(pose: CameraPose): ViewBasis {
  const forward = normalize(sub(pose.target, pose.position));
  let right = cross(forward, WORLD_UP);
  if (length(right) < 1e-6) right = { x: 1, y: 0, z: 0 };
  right = normalize(right);
  const up = normalize(cross(right, forward));
  return { forward, right, up };
}

/**
 * How far a world point sits from the centre of frame, as a fraction of the
 * half frustum: 0 is dead centre, 1 is exactly on the frame edge and anything
 * above 1 is off screen. Points behind the camera return Infinity.
 */
export function framingMargin(pose: CameraPose, aspect: number, point: V3): number {
  const basis = viewBasis(pose);
  const d = sub(point, pose.position);
  const depth = dot(d, basis.forward);
  if (depth <= 0.05) return Infinity;
  const tanV = Math.tan((pose.fov * DEG) / 2);
  const tanH = tanV * aspect;
  const h = Math.abs(dot(d, basis.right)) / (depth * tanH);
  const v = Math.abs(dot(d, basis.up)) / (depth * tanV);
  return Math.max(h, v);
}

export function isPointInView(
  pose: CameraPose,
  aspect: number,
  point: V3,
  safety = 1,
): boolean {
  return framingMargin(pose, aspect, point) <= safety;
}

/**
 * The vertical fov, in degrees, needed to hold `point` at `margin` of the half
 * frustum for this camera pose.
 */
export function fovToFit(
  pose: CameraPose,
  aspect: number,
  point: V3,
  margin: number,
): number {
  const basis = viewBasis(pose);
  const d = sub(point, pose.position);
  const depth = dot(d, basis.forward);
  if (depth <= 0.05) return pose.fov;
  const h = Math.abs(dot(d, basis.right));
  const v = Math.abs(dot(d, basis.up));
  const tanNeeded = Math.max(v / (depth * margin), h / (depth * margin * aspect));
  return (2 * Math.atan(tanNeeded)) / DEG;
}

import type { Vec2, Vec3 } from '@futbol/core';

export const TAU = Math.PI * 2;

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Maps a 0..99 rating onto 0..1, tolerating out-of-range data. */
export const norm = (rating: number): number => clamp(rating, 1, 99) / 99;

export const v2 = (x = 0, z = 0): Vec2 => ({ x, z });
export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

export const copy2 = (a: Vec2): Vec2 => ({ x: a.x, z: a.z });
export const copy3 = (a: Vec3): Vec3 => ({ x: a.x, y: a.y, z: a.z });

export const len2 = (a: Vec2): number => Math.hypot(a.x, a.z);
export const len3 = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);

export const dist2 = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Horizontal distance between a 3D point and a 2D one. */
export const distFlat = (a: Vec3, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);

export const dot2 = (a: Vec2, b: Vec2): number => a.x * b.x + a.z * b.z;

export function norm2(a: Vec2): Vec2 {
  const l = Math.hypot(a.x, a.z);
  return l < 1e-9 ? { x: 0, z: 0 } : { x: a.x / l, z: a.z / l };
}

export function scale2(a: Vec2, s: number): Vec2 {
  return { x: a.x * s, z: a.z * s };
}

export function sub2(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, z: a.z - b.z };
}

export function add2(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, z: a.z + b.z };
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/** Signed angle of a planar vector, measured from +x toward +z. */
export const angleOf = (a: Vec2): number => Math.atan2(a.z, a.x);

export const fromAngle = (a: number, r = 1): Vec2 => ({
  x: Math.cos(a) * r,
  z: Math.sin(a) * r,
});

/** Shortest signed difference between two angles, in (-PI, PI]. */
export function angleDelta(from: number, to: number): number {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d <= -Math.PI) d += TAU;
  return d;
}

export function rotate2(a: Vec2, rad: number): Vec2 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: a.x * c - a.z * s, z: a.x * s + a.z * c };
}

/** Logistic curve; `k` is the width of the transition band. */
export const sigmoid = (x: number, k = 1): number => 1 / (1 + Math.exp(-x / k));

export const isFinite2 = (a: Vec2): boolean =>
  Number.isFinite(a.x) && Number.isFinite(a.z);

export const isFinite3 = (a: Vec3): boolean =>
  Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);

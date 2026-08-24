// Procedural animation. There are no rigged assets in this project, so every
// pose the players hit is solved here from the snapshot fields: `anim` picks
// the movement, `animPhase` is the position inside its cycle, and speed and
// turn rate colour the result. Pure maths, no three, so it is unit testable.

import type { PlayerAnim } from '@futbol/core';
import { clamp, lerp, smoothstep } from './math.js';

export interface LimbPose {
  /** Rotation at the hip or shoulder: positive swings the limb forward. */
  swing: number;
  /** Rotation away from the body's midline; always outward. */
  spread: number;
  /** Knee or elbow bend; never negative. */
  bend: number;
}

export interface PlayerPose {
  /** Vertical offset of the whole figure: bob, jump or going to ground. */
  rootY: number;
  /** Body pitch; positive leans forward. */
  lean: number;
  /** Body roll; positive banks to the player's right. */
  bank: number;
  /** Yaw on top of `facing`, for shots and turns. */
  yaw: number;
  torsoTwist: number;
  headPitch: number;
  headYaw: number;
  armL: LimbPose;
  armR: LimbPose;
  legL: LimbPose;
  legR: LimbPose;
}

export interface PoseInput {
  anim: PlayerAnim;
  /** 0..1 position in the animation cycle. */
  phase: number;
  /** Ground speed in m/s. */
  speed: number;
  /** Yaw rate in rad/s; drives how hard the body banks into a turn. */
  turnRate: number;
  /** Velocity component to the player's right, in m/s; picks the dive side. */
  lateral: number;
  /** Seconds since mount, for idle breathing and other non cyclic motion. */
  time: number;
  hasBall: boolean;
}

/** Hip swing amplitude, in radians, for each locomotion state. */
export const STRIDE_AMPLITUDE: Record<string, number> = {
  idle: 0.06,
  walk: 0.48,
  run: 0.82,
  sprint: 1.12,
  turn: 0.6,
};

const BOB_AMPLITUDE: Record<string, number> = {
  idle: 0.005, walk: 0.03, run: 0.06, sprint: 0.085, turn: 0.05,
};

const limb = (swing = 0, spread = 0, bend = 0): LimbPose => ({ swing, spread, bend });

export function createPose(): PlayerPose {
  return {
    rootY: 0, lean: 0, bank: 0, yaw: 0, torsoTwist: 0,
    headPitch: 0, headYaw: 0,
    armL: limb(), armR: limb(), legL: limb(), legR: limb(),
  };
}

function reset(p: PlayerPose): PlayerPose {
  p.rootY = 0; p.lean = 0; p.bank = 0; p.yaw = 0; p.torsoTwist = 0;
  p.headPitch = 0; p.headYaw = 0;
  for (const l of [p.armL, p.armR, p.legL, p.legR]) {
    l.swing = 0; l.spread = 0; l.bend = 0;
  }
  return p;
}

const TAU = Math.PI * 2;

/**
 * Three phase kick: backswing, strike, follow through. Returns the hip swing
 * of the kicking leg, negative behind the body and positive in front.
 */
function kickCurve(phase: number, back: number, forward: number): number {
  const t = clamp(phase, 0, 1);
  if (t < 0.35) return -back * smoothstep(t / 0.35);
  if (t < 0.55) return lerp(-back, forward, smoothstep((t - 0.35) / 0.2));
  return forward * (1 - smoothstep((t - 0.55) / 0.45));
}

/** Ramps a held pose in over the first fifth of the phase. */
const holdIn = (phase: number): number => smoothstep(clamp(phase, 0, 1) / 0.2);

/** A single rise and fall across the phase. */
const arc = (phase: number): number => Math.sin(Math.PI * clamp(phase, 0, 1));

function locomotion(p: PlayerPose, input: PoseInput, key: string): void {
  const base = STRIDE_AMPLITUDE[key] ?? 0.5;
  const effort = clamp(input.speed / 7.5, 0.3, 1.15);
  const amp = base * (0.55 + 0.45 * effort);
  const theta = clamp(input.phase, 0, 1) * TAU;
  const s = Math.sin(theta);
  const c = Math.cos(theta);

  p.legL.swing = s * amp;
  p.legR.swing = -s * amp;
  // The knee folds while the leg is being brought forward, not on the plant.
  p.legL.bend = Math.max(0, c) * amp * 1.5 + 0.05;
  p.legR.bend = Math.max(0, -c) * amp * 1.5 + 0.05;

  const armAmp = amp * (key === 'sprint' ? 0.85 : 0.65);
  p.armL.swing = -s * armAmp;
  p.armR.swing = s * armAmp;
  p.armL.bend = 0.3 + Math.abs(p.armL.swing) * 0.55;
  p.armR.bend = 0.3 + Math.abs(p.armR.swing) * 0.55;
  p.armL.spread = 0.12 + effort * 0.1;
  p.armR.spread = p.armL.spread;

  const bob = BOB_AMPLITUDE[key] ?? 0.04;
  p.rootY = -bob * (0.5 - 0.5 * Math.cos(2 * theta));
  const leanBase = key === 'walk' ? 0.025 : key === 'run' ? 0.035 : 0.045;
  const leanRate = key === 'walk' ? 0.018 : key === 'run' ? 0.027 : 0.032;
  const leanMax = key === 'walk' ? 0.16 : key === 'run' ? 0.25 : 0.32;
  p.lean = leanBase + clamp(input.speed * leanRate, 0, leanMax - leanBase);
  p.torsoTwist = -s * amp * 0.18;
  p.headPitch = -p.lean * 0.55;
}

export function solvePose(input: PoseInput, out: PlayerPose = createPose()): PlayerPose {
  const p = reset(out);
  const phase = clamp(input.phase, 0, 1);

  switch (input.anim) {
    case 'idle': {
      const breath = Math.sin(input.time * 1.7);
      p.rootY = breath * 0.012;
      p.lean = 0.04 + (input.hasBall ? 0.06 : 0);
      p.bank = Math.sin(input.time * 0.63) * 0.045;
      p.armL.spread = 0.16;
      p.armR.spread = 0.16;
      p.armL.bend = 0.22 + breath * 0.04;
      p.armR.bend = 0.22 - breath * 0.04;
      p.legL.swing = 0.05;
      p.legR.swing = -0.05;
      p.headYaw = Math.sin(input.time * 0.41) * 0.18;
      break;
    }
    case 'walk':
    case 'run':
    case 'sprint':
      locomotion(p, input, input.anim);
      break;
    case 'turn':
      locomotion(p, input, 'turn');
      p.armL.spread += 0.3;
      p.armR.spread += 0.3;
      p.lean *= 0.7;
      break;
    case 'pass': {
      const k = kickCurve(phase, 0.6, 1.15);
      p.legR.swing = k;
      p.legR.bend = Math.max(0, -k) * 0.9 + 0.08;
      p.legL.swing = -k * 0.12;
      p.legL.bend = 0.24;
      p.torsoTwist = -k * 0.28;
      p.armL.swing = k * 0.55;
      p.armR.swing = -k * 0.45;
      p.armL.spread = 0.4;
      p.armR.spread = 0.34;
      p.lean = 0.1 + Math.max(0, k) * 0.12;
      break;
    }
    case 'shoot': {
      const k = kickCurve(phase, 0.98, 1.55);
      p.legR.swing = k;
      p.legR.bend = Math.max(0, -k) * 1.15 + 0.06;
      p.legL.swing = -k * 0.2;
      p.legL.bend = 0.34;
      p.torsoTwist = -k * 0.42;
      p.yaw = -k * 0.16;
      p.armL.swing = k * 0.8;
      p.armR.swing = -k * 0.65;
      p.armL.spread = 0.62;
      p.armR.spread = 0.5;
      p.bank = -k * 0.18;
      p.lean = 0.12 + Math.max(0, k) * 0.2;
      p.rootY = -0.05 * arc(phase);
      break;
    }
    case 'header': {
      const crouch = phase < 0.2 ? smoothstep(phase / 0.2) : 1 - smoothstep((phase - 0.2) / 0.25);
      const jump = phase < 0.2 ? 0 : arc((phase - 0.2) / 0.8);
      p.rootY = jump * 0.62 - crouch * 0.14;
      p.lean = -0.25 * jump + 0.5 * smoothstep(clamp((phase - 0.45) / 0.3, 0, 1));
      p.headPitch = -0.35 * jump + 0.5 * smoothstep(clamp((phase - 0.45) / 0.25, 0, 1));
      p.armL.swing = -0.5 - jump * 0.9;
      p.armR.swing = -0.5 - jump * 0.9;
      p.armL.spread = 0.75;
      p.armR.spread = 0.75;
      p.legL.swing = -0.3 + jump * 0.55;
      p.legR.swing = -0.35 + jump * 0.35;
      p.legL.bend = 0.55 + jump * 0.6;
      p.legR.bend = 0.5 + jump * 0.4;
      break;
    }
    case 'tackle': {
      const w = holdIn(phase);
      p.lean = 0.5 * w;
      p.rootY = -0.18 * w;
      p.legR.swing = 1.0 * w;
      p.legR.bend = 0.12;
      p.legL.swing = -0.55 * w;
      p.legL.bend = 0.95 * w;
      p.armL.swing = -0.9 * w;
      p.armR.swing = -0.7 * w;
      p.armL.spread = 0.7 * w;
      p.armR.spread = 0.6 * w;
      p.bank = 0.15 * w;
      break;
    }
    case 'slide': {
      const w = holdIn(phase);
      p.lean = -1.0 * w;
      p.rootY = -0.5 * w;
      p.legR.swing = 1.25 * w;
      p.legR.bend = 0.05;
      p.legL.swing = 0.35 * w;
      p.legL.bend = 1.3 * w;
      p.armL.swing = -1.1 * w;
      p.armR.swing = -0.95 * w;
      p.armL.spread = 0.9 * w;
      p.armR.spread = 0.8 * w;
      p.bank = 0.35 * w;
      break;
    }
    case 'fallen': {
      const w = holdIn(phase);
      p.lean = -1.45 * w;
      p.rootY = -0.78 * w;
      p.legL.swing = 0.35 * w;
      p.legR.swing = 0.15 * w;
      p.legL.bend = 0.5 * w;
      p.legR.bend = 0.2 * w;
      p.armL.swing = -0.6 * w;
      p.armR.swing = -0.4 * w;
      p.armL.spread = 1.0 * w;
      p.armR.spread = 0.9 * w;
      break;
    }
    case 'celebrate': {
      const theta = phase * TAU;
      p.rootY = Math.abs(Math.sin(theta)) * 0.3;
      p.armL.swing = 2.5 + Math.sin(theta) * 0.25;
      p.armR.swing = 2.5 - Math.sin(theta) * 0.25;
      p.armL.spread = 0.45;
      p.armR.spread = 0.45;
      p.armL.bend = 0.25;
      p.armR.bend = 0.25;
      p.legL.bend = 0.3 + Math.abs(Math.cos(theta)) * 0.35;
      p.legR.bend = 0.3 + Math.abs(Math.sin(theta)) * 0.35;
      p.lean = -0.12;
      p.headPitch = -0.2;
      p.yaw = Math.sin(theta * 0.5) * 0.25;
      break;
    }
    case 'dive': {
      const side = input.lateral >= 0 ? 1 : -1;
      const w = arc(phase * 0.85 + 0.08);
      p.bank = side * 1.4 * w;
      p.rootY = w * 0.95;
      p.lean = 0.15 * w;
      p.armL.swing = 2.3 * w;
      p.armR.swing = 2.3 * w;
      p.armL.spread = 0.5 * w;
      p.armR.spread = 0.5 * w;
      p.legL.swing = -0.35 * w;
      p.legR.swing = -0.2 * w;
      p.legL.bend = 0.3 * w;
      break;
    }
    case 'catch': {
      const w = holdIn(phase);
      p.lean = 0.28 * w;
      p.rootY = -0.14 * w;
      p.armL.swing = 1.5 * w;
      p.armR.swing = 1.5 * w;
      p.armL.bend = 0.55 * w;
      p.armR.bend = 0.55 * w;
      p.armL.spread = 0.22 * w;
      p.armR.spread = 0.22 * w;
      p.legL.bend = 0.55 * w;
      p.legR.bend = 0.55 * w;
      p.headPitch = -0.15 * w;
      break;
    }
    case 'throw': {
      const wind = phase < 0.45 ? smoothstep(phase / 0.45) : 1 - smoothstep((phase - 0.45) / 0.55);
      const release = smoothstep(clamp((phase - 0.45) / 0.4, 0, 1));
      p.armL.swing = 2.9 - release * 1.6;
      p.armR.swing = 2.9 - release * 1.6;
      p.armL.spread = 0.3;
      p.armR.spread = 0.3;
      p.lean = -0.3 * wind + 0.4 * release;
      p.headPitch = -0.25 * wind;
      p.legL.swing = 0.25;
      p.legR.swing = -0.3;
      p.legL.bend = 0.2;
      p.legR.bend = 0.35;
      break;
    }
    default:
      break;
  }

  // Banking into a turn is added on top of whatever the animation asked for,
  // and only while the player is actually carrying speed.
  const banking = clamp(input.turnRate, -6, 6) * clamp(input.speed, 0, 9) * (input.anim === 'walk' ? 0.014 : 0.022);
  p.bank += clamp(banking, -0.34, 0.34);
  return p;
}

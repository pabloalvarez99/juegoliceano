// The broadcast camera. This is the piece that decides whether the game reads
// as a televised match or as a tech demo, so it is deliberately pure maths:
// no three, no DOM, fully unit testable.
//
// Shape of the rig, in one line: a fixed side camera high on the near
// touchline that tracks the ball's x, leads it in the direction it is
// travelling, tightens as play enters the box, and is smoothed by a
// critically damped spring so it never overshoots or jitters. A final safety
// pass guarantees the ball is inside the frustum every single frame.

import {
  HALF_LENGTH,
  HALF_WIDTH,
  PENALTY_AREA_DEPTH,
} from '@futbol/core';
import type { CameraMode } from '@futbol/core';
import {
  clamp,
  clampLength,
  distance,
  fovToFit,
  framingMargin,
  lerp,
  lerpV3,
  remap01,
  scale,
  smoothDamp,
  smoothDampV3,
  smoothstep,
  v3,
} from './math.js';
import type { CameraPose, V3 } from './math.js';

export interface CameraFocus {
  /** Ball position, already interpolated for this frame. */
  ball: V3;
  /** Ball velocity in m/s, used for anticipation. */
  ballVel: V3;
  /** Player the camera should favour: the controlled player, or the scorer. */
  subject: V3 | null;
}

export interface ModeTuning {
  /** Camera height above the pitch in open play, and when play tightens. */
  height: number;
  heightTight: number;
  /** Distance beyond the touchline, in open play and when tightened. */
  side: number;
  sideTight: number;
  /** Which touchline the camera sits behind: -1 near, +1 far. */
  sideSign: number;
  /** How much of the focus x and z the camera rig tracks. */
  followX: number;
  followZ: number;
  /** Seconds of velocity anticipation, and the metres it is capped at. */
  lead: number;
  leadMax: number;
  /** Critically damped smoothing times, in seconds. */
  posSmooth: number;
  aimSmooth: number;
  fovSmooth: number;
  /** Vertical fov in open play and when play tightens near a box. */
  fovWide: number;
  fovTight: number;
  /** Height the camera aims at, above the pitch. */
  aimHeight: number;
  /** Orbit speed in rad/s (celebration only). */
  orbit: number;
  /** Orbit radius in metres (celebration only). */
  orbitRadius: number;
}

export const CAMERA_TUNING: Record<CameraMode, ModeTuning> = {
  broadcast: {
    height: 17.5, heightTight: 13.5,
    side: 27, sideTight: 21, sideSign: -1,
    followX: 0.78, followZ: 0.14,
    lead: 0.42, leadMax: 11,
    posSmooth: 0.42, aimSmooth: 0.26, fovSmooth: 0.55,
    fovWide: 30, fovTight: 23,
    aimHeight: 1.5,
    orbit: 0, orbitRadius: 0,
  },
  wide: {
    height: 44, heightTight: 40,
    side: 38, sideTight: 36, sideSign: -1,
    followX: 0.34, followZ: 0.05,
    lead: 0.2, leadMax: 6,
    posSmooth: 0.85, aimSmooth: 0.6, fovSmooth: 0.8,
    fovWide: 40, fovTight: 37,
    aimHeight: 1.0,
    orbit: 0, orbitRadius: 0,
  },
  replay: {
    height: 5.5, heightTight: 4.5,
    side: 17, sideTight: 13, sideSign: 1,
    followX: 0.92, followZ: 0.18,
    lead: 0.15, leadMax: 5,
    posSmooth: 0.5, aimSmooth: 0.28, fovSmooth: 0.5,
    fovWide: 27, fovTight: 21,
    aimHeight: 1.3,
    orbit: 0.12, orbitRadius: 0,
  },
  celebration: {
    height: 2.7, heightTight: 2.7,
    side: 0, sideTight: 0, sideSign: -1,
    followX: 1, followZ: 1,
    lead: 0, leadMax: 0,
    posSmooth: 0.6, aimSmooth: 0.35, fovSmooth: 0.6,
    fovWide: 31, fovTight: 31,
    aimHeight: 1.25,
    orbit: 0.38, orbitRadius: 6.8,
  },
};

/** Keep the ball inside this fraction of the half frustum when we can. */
const COMFORT_MARGIN = 0.62;
/** Hard limit: past this the safety pass steps in and re-frames. */
const SAFETY_MARGIN = 0.94;
const FOV_MIN = 18;
const FOV_MAX = 68;
const MAX_DT = 0.1;

/** Where play tightens: the last stretch of pitch in front of each box. */
const TIGHTEN_FROM = HALF_LENGTH - PENALTY_AREA_DEPTH * 1.9;
const TIGHTEN_TO = HALF_LENGTH - 3;

function pitchClamp(p: V3): V3 {
  return {
    x: clamp(p.x, -HALF_LENGTH - 5, HALF_LENGTH + 5),
    y: p.y,
    z: clamp(p.z, -HALF_WIDTH - 4, HALF_WIDTH + 4),
  };
}

export class CameraDirector {
  private currentMode: CameraMode = 'broadcast';
  private aspect: number;
  private posVel: V3 = v3();
  private aimVel: V3 = v3();
  private fovVel = { v: 0 };
  private orbitAngle = 0;
  private lastSubject: V3 = v3(0, 0, 0);
  readonly pose: CameraPose;

  constructor(aspect = 16 / 9) {
    this.aspect = aspect;
    this.pose = {
      position: v3(0, CAMERA_TUNING.broadcast.height, -(HALF_WIDTH + CAMERA_TUNING.broadcast.side)),
      target: v3(0, CAMERA_TUNING.broadcast.aimHeight, 0),
      fov: CAMERA_TUNING.broadcast.fovWide,
    };
  }

  get mode(): CameraMode {
    return this.currentMode;
  }

  setAspect(aspect: number): void {
    this.aspect = Math.max(0.2, aspect);
  }

  getAspect(): number {
    return this.aspect;
  }

  /** `cut` jumps straight to the new framing, the way a replay cut does. */
  setMode(mode: CameraMode, cut = false): void {
    if (mode === this.currentMode) return;
    this.currentMode = mode;
    if (mode === 'celebration' || mode === 'replay') this.orbitAngle = 0;
    if (cut) this.pendingCut = true;
  }

  private pendingCut = false;

  /** Places the camera on its mark with no easing. Use before the first frame. */
  snap(focus: CameraFocus): CameraPose {
    const desired = this.desiredPose(focus, 0);
    this.pose.position = desired.position;
    this.pose.target = desired.target;
    this.pose.fov = desired.fov;
    this.posVel = v3();
    this.aimVel = v3();
    this.fovVel = { v: 0 };
    this.applySafety(focus.ball);
    return this.pose;
  }

  update(dt: number, focus: CameraFocus): CameraPose {
    const step = clamp(dt, 0, MAX_DT);
    if (focus.subject) this.lastSubject = { ...focus.subject };
    if (this.pendingCut) {
      this.pendingCut = false;
      return this.snap(focus);
    }
    const desired = this.desiredPose(focus, step);
    const t = CAMERA_TUNING[this.currentMode];
    this.pose.position = smoothDampV3(
      this.pose.position, desired.position, this.posVel, t.posSmooth, step,
    );
    this.pose.target = smoothDampV3(
      this.pose.target, desired.target, this.aimVel, t.aimSmooth, step,
    );
    this.pose.fov = smoothDamp(
      this.pose.fov, desired.fov, this.fovVel, t.fovSmooth, step,
    );
    this.applySafety(focus.ball);
    return this.pose;
  }

  /** The mark the camera is easing toward. Exposed for tests and debugging. */
  desiredPose(focus: CameraFocus, dt: number): CameraPose {
    const t = CAMERA_TUNING[this.currentMode];
    if (this.currentMode === 'celebration') {
      return this.celebrationPose(focus, dt, t);
    }
    const lead = clampLength(scale(focus.ballVel, t.lead), t.leadMax);
    const aim = pitchClamp({
      x: focus.ball.x + lead.x,
      y: t.aimHeight + Math.min(focus.ball.y, 4) * 0.35,
      z: focus.ball.z + lead.z,
    });
    const tight = smoothstep(remap01(Math.abs(aim.x), TIGHTEN_FROM, TIGHTEN_TO));
    const height = lerp(t.height, t.heightTight, tight);
    const side = lerp(t.side, t.sideTight, tight);
    const fov = lerp(t.fovWide, t.fovTight, tight);
    // The rig slides along its own touchline; it never crosses the pitch.
    const rigZ = t.sideSign * (HALF_WIDTH + side) + aim.z * t.followZ * t.sideSign * -1;
    let position = {
      x: clamp(aim.x * t.followX, -HALF_LENGTH * 0.92, HALF_LENGTH * 0.92),
      y: height,
      z: rigZ,
    };
    if (t.orbit !== 0) {
      // The replay rig drifts slowly along the touchline for a moving angle.
      this.orbitAngle += t.orbit * dt;
      position = { ...position, x: position.x + Math.sin(this.orbitAngle) * 6 };
    }
    const pose: CameraPose = { position, target: aim, fov };
    // Widen before smoothing when a long ball would otherwise crowd the edge.
    pose.fov = clamp(
      Math.max(pose.fov, fovToFit(pose, this.aspect, focus.ball, COMFORT_MARGIN)),
      FOV_MIN,
      FOV_MAX,
    );
    return pose;
  }

  private celebrationPose(focus: CameraFocus, dt: number, t: ModeTuning): CameraPose {
    const subject = focus.subject ?? this.lastSubject;
    this.orbitAngle += t.orbit * dt;
    const position = pitchClamp({
      x: subject.x + Math.cos(this.orbitAngle) * t.orbitRadius,
      y: t.height,
      z: subject.z + Math.sin(this.orbitAngle) * t.orbitRadius,
    });
    return {
      position,
      target: { x: subject.x, y: t.aimHeight, z: subject.z },
      fov: t.fovWide,
    };
  }

  /**
   * Last line of defence: whatever the smoothing did, the ball is on screen
   * when this returns. It first opens the lens, then re-aims, so in practice
   * only violent teleports ever move the aim.
   */
  private applySafety(ball: V3): void {
    if (distance(this.pose.position, ball) < 1) {
      this.pose.position = { ...this.pose.position, y: this.pose.position.y + 2 };
    }
    if (framingMargin(this.pose, this.aspect, ball) <= SAFETY_MARGIN) return;
    this.pose.fov = clamp(
      fovToFit(this.pose, this.aspect, ball, 0.85),
      FOV_MIN,
      FOV_MAX,
    );
    for (let i = 0; i < 8; i += 1) {
      if (framingMargin(this.pose, this.aspect, ball) <= SAFETY_MARGIN) return;
      this.pose.target = lerpV3(this.pose.target, ball, 0.5);
    }
    this.pose.target = { ...ball };
  }
}

// The simulation runs at a fixed 60 Hz; the screen does not. Everything the
// renderer draws comes from here: a frame blended between the last two
// snapshots. Snapshots are read only inputs and are never written to.

import type {
  BallState,
  MatchEvent,
  MatchPhase,
  MatchSnapshot,
  PlayerAnim,
  PlayerId,
  PlayerState,
  TeamId,
} from '@futbol/core';
import { clamp, lerp, lerpAngle, lerpPhase } from './math.js';
import type { V3 } from './math.js';

export interface RenderPlayer {
  id: PlayerId;
  team: TeamId;
  shirt: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  facing: number;
  /** Signed yaw rate in rad/s, used to bank the body into turns. */
  turnRate: number;
  anim: PlayerAnim;
  animPhase: number;
  stamina: number;
  hasBall: boolean;
  onPitch: boolean;
  cards: 0 | 1 | 2;
}

export interface RenderBall {
  pos: V3;
  vel: V3;
  spin: V3;
  ownerId: PlayerId | null;
}

export interface RenderFrame {
  tick: number;
  clockMs: number;
  period: 1 | 2;
  phase: MatchPhase;
  score: { home: number; away: number };
  possession: TeamId | null;
  players: RenderPlayer[];
  ball: RenderBall;
  /** Events of the newer snapshot only, passed straight through. */
  events: readonly MatchEvent[];
}

export function createRenderFrame(): RenderFrame {
  return {
    tick: 0,
    clockMs: 0,
    period: 1,
    phase: 'pre-kickoff',
    score: { home: 0, away: 0 },
    possession: null,
    players: [],
    ball: {
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      spin: { x: 0, y: 0, z: 0 },
      ownerId: null,
    },
    events: [],
  };
}

function writePlayer(
  out: RenderPlayer,
  a: PlayerState,
  b: PlayerState,
  alpha: number,
  dt: number,
): void {
  out.id = b.id;
  out.team = b.team;
  out.shirt = b.shirt;
  out.x = lerp(a.pos.x, b.pos.x, alpha);
  out.z = lerp(a.pos.z, b.pos.z, alpha);
  out.vx = lerp(a.vel.x, b.vel.x, alpha);
  out.vz = lerp(a.vel.z, b.vel.z, alpha);
  out.speed = Math.hypot(out.vx, out.vz);
  out.facing = lerpAngle(a.facing, b.facing, alpha);
  out.turnRate = dt > 0 ? angleRate(a.facing, b.facing, dt) : 0;
  out.anim = b.anim;
  out.animPhase = lerpPhase(a.animPhase, b.animPhase, alpha);
  out.stamina = lerp(a.stamina, b.stamina, alpha);
  out.hasBall = b.hasBall;
  out.onPitch = b.onPitch;
  out.cards = b.cards;
}

function angleRate(a: number, b: number, dt: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d / dt;
}

function blankPlayer(): RenderPlayer {
  return {
    id: '', team: 'home', shirt: 0, x: 0, z: 0, vx: 0, vz: 0, speed: 0,
    facing: 0, turnRate: 0, anim: 'idle', animPhase: 0, stamina: 1,
    hasBall: false, onPitch: true, cards: 0,
  };
}

function writeBall(out: RenderBall, a: BallState, b: BallState, alpha: number): void {
  out.pos.x = lerp(a.pos.x, b.pos.x, alpha);
  out.pos.y = lerp(a.pos.y, b.pos.y, alpha);
  out.pos.z = lerp(a.pos.z, b.pos.z, alpha);
  out.vel.x = lerp(a.vel.x, b.vel.x, alpha);
  out.vel.y = lerp(a.vel.y, b.vel.y, alpha);
  out.vel.z = lerp(a.vel.z, b.vel.z, alpha);
  out.spin.x = lerp(a.spin.x, b.spin.x, alpha);
  out.spin.y = lerp(a.spin.y, b.spin.y, alpha);
  out.spin.z = lerp(a.spin.z, b.spin.z, alpha);
  out.ownerId = b.ownerId;
}

/**
 * Blends `prev` into `next` by `alpha`. Players are matched by id, not by
 * array order, so a substitution or a reordered roster cannot smear two
 * different players into each other. `out` is reused between frames to keep
 * the render loop free of allocations.
 */
export function interpolateFrame(
  prev: MatchSnapshot,
  next: MatchSnapshot,
  alpha: number,
  out: RenderFrame = createRenderFrame(),
  tickSeconds = 1 / 60,
): RenderFrame {
  const a = clamp(alpha, 0, 1);
  const ticks = Math.max(1, next.tick - prev.tick);
  const dt = ticks * tickSeconds;

  out.tick = next.tick;
  out.clockMs = lerp(prev.clockMs, next.clockMs, a);
  out.period = next.period;
  out.phase = next.phase;
  out.score.home = next.score.home;
  out.score.away = next.score.away;
  out.possession = next.possession;
  out.events = next.events;

  const byId = new Map<PlayerId, PlayerState>();
  for (const p of prev.players) byId.set(p.id, p);

  while (out.players.length < next.players.length) out.players.push(blankPlayer());
  out.players.length = next.players.length;

  for (let i = 0; i < next.players.length; i += 1) {
    const b = next.players[i];
    if (!b) continue;
    const slot = out.players[i];
    if (!slot) continue;
    // A player the previous snapshot did not have simply pops in at `next`.
    writePlayer(slot, byId.get(b.id) ?? b, b, a, dt);
  }

  writeBall(out.ball, prev.ball, next.ball, a);
  return out;
}

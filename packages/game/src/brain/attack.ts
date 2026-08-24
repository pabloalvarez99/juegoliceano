import {
  GOAL_WIDTH,
  PENALTY_AREA_DEPTH,
  type PlayerId,
  type PlayerState,
  type Vec2,
} from '@futbol/core';
import { clamp, dist, distToSegment, lerp, normalize, sub } from '../util/math.js';
import {
  attackingGoal,
  containPitch,
  slotToWorld,
  toTeamSpace,
  SLOT_Z_SPAN,
} from '../util/pitch.js';
import type { BlockShape } from './block.js';
import type { BrainContext, PlayerDecision } from './types.js';

export interface OnBallDecision extends PlayerDecision {
  /** Team mate the chosen action is aimed at, when there is one. */
  receiverId: PlayerId | null;
}

interface PassOption {
  receiver: PlayerState;
  kind: 'pass' | 'through' | 'cross' | 'lob';
  aim: Vec2;
  power: number;
  score: number;
}

/** How crowded the straight line between two points is. */
function laneRisk(ctx: BrainContext, from: Vec2, to: Vec2): number {
  const d = dist(from, to);
  let risk = 0;
  for (const foe of ctx.foes) {
    const lead = { x: foe.pos.x + foe.vel.x * 0.3, z: foe.pos.z + foe.vel.z * 0.3 };
    const gap = distToSegment(lead, from, to);
    const width = 1.8 + d * 0.07;
    if (gap < width) risk += 1 - gap / width;
  }
  return risk;
}

/** How much of the goal mouth is visible from a point, 0..1. */
function shotOpenness(ctx: BrainContext, from: Vec2): number {
  const goal = attackingGoal(ctx.team);
  const posts: Vec2[] = [
    { x: goal.x, z: -GOAL_WIDTH / 2 + 0.6 },
    { x: goal.x, z: 0 },
    { x: goal.x, z: GOAL_WIDTH / 2 - 0.6 },
  ];
  let clear = 0;
  for (const post of posts) {
    let blocked = false;
    for (const foe of ctx.foes) {
      if (distToSegment(foe.pos, from, post) < 0.9) {
        blocked = true;
        break;
      }
    }
    if (!blocked) clear++;
  }
  return clear / posts.length;
}

function aimNoise(ctx: BrainContext, metres: number): Vec2 {
  const spread = metres * (1 - ctx.profile.precision);
  return { x: (ctx.rng() - 0.5) * 2 * spread, z: (ctx.rng() - 0.5) * 2 * spread };
}

function passOptions(ctx: BrainContext, holder: PlayerState): PassOption[] {
  const options: PassOption[] = [];
  const holderDepth = toTeamSpace(holder.pos, ctx.team).x;
  const wide = Math.abs(holder.pos.z) > SLOT_Z_SPAN * 0.55;
  const advanced = holderDepth > 0.35;
  const riskWeight = lerp(2.6, 1.4, ctx.tactics.tempo);

  for (const mate of ctx.mates) {
    if (mate.id === holder.id) continue;
    const d = dist(holder.pos, mate.pos);
    if (d < 3 || d > 48) continue;

    const mateSpace = toTeamSpace(mate.pos, ctx.team);
    const gain = (mateSpace.x - holderDepth) * 3.4;
    const risk = laneRisk(ctx, holder.pos, mate.pos) * riskWeight;
    let pressure = 0;
    for (const foe of ctx.foes) {
      const g = dist(foe.pos, mate.pos);
      if (g < 6) pressure += (6 - g) / 6;
    }

    const keeperPass = ctx.keeper?.id === mate.id ? -1.6 : 0;
    const base = gain - risk - pressure * 0.9 - d * 0.018 + 0.6 + keeperPass;

    options.push({
      receiver: mate,
      kind: 'pass',
      aim: { x: mate.pos.x + mate.vel.x * 0.35, z: mate.pos.z + mate.vel.z * 0.35 },
      power: clamp(0.28 + d / 46, 0.2, 0.95),
      score: base,
    });

    // Through ball into the space behind the last defender.
    const runner = mateSpace.x > holderDepth && mateSpace.x > ctx.offsideLine - 0.16;
    if (runner && d > 8 && d < 38) {
      const ahead = slotToWorld(clamp(ctx.offsideLine + 0.16, -0.9, 0.94), mateSpace.z, ctx.team);
      const throughRisk = laneRisk(ctx, holder.pos, ahead) * riskWeight * 0.8;
      options.push({
        receiver: mate,
        kind: 'through',
        aim: ahead,
        power: clamp(0.42 + d / 52, 0.3, 0.95),
        score: base + 1.5 * ctx.profile.vision - throughRisk + 0.9,
      });
    }

    // Cross from a wide advanced position into the box.
    if (wide && advanced && mateSpace.x > 0.45 && Math.abs(mate.pos.z) < 18) {
      options.push({
        receiver: mate,
        kind: 'cross',
        aim: {
          x: attackingGoal(ctx.team).x - ctx.dir * PENALTY_AREA_DEPTH * 0.45,
          z: mate.pos.z * 0.6,
        },
        power: clamp(0.55 + d / 60, 0.4, 1),
        score: base + 1.2 - risk * 0.3,
      });
    }

    // Lofted ball over a crowded midfield.
    if (d > 20 && risk > 1.4) {
      options.push({
        receiver: mate,
        kind: 'lob',
        aim: { x: mate.pos.x + mate.vel.x * 0.5, z: mate.pos.z + mate.vel.z * 0.5 },
        power: clamp(0.5 + d / 55, 0.4, 1),
        score: base + risk * 0.7 - 0.4,
      });
    }
  }

  return options;
}

/** What the player carrying the ball does with it. */
export function decideOnBall(ctx: BrainContext, holder: PlayerState): OnBallDecision {
  const goal = attackingGoal(ctx.team);
  const ratings = ctx.ratings.get(holder.id);
  const shooting = (ratings?.shooting ?? 60) / 100;
  const dribbling = (ratings?.dribbling ?? 60) / 100;
  const passing = (ratings?.passing ?? 60) / 100;

  const goalDist = dist(holder.pos, goal);
  const range = lerp(17, 31, shooting) * (0.85 + 0.3 * ctx.profile.vision);
  const openness = shotOpenness(ctx, holder.pos);

  let shootScore = -Infinity;
  if (goalDist < range && openness > 0.3) {
    shootScore =
      (1 - goalDist / range) * 3.2 * openness * (0.65 + shooting * 0.7) +
      (goalDist < PENALTY_AREA_DEPTH ? 0.8 : 0);
  }

  let best: PassOption | null = null;
  for (const option of passOptions(ctx, holder)) {
    const scored = option.score * (0.7 + passing * 0.5);
    if (!best || scored > best.score) best = { ...option, score: scored };
  }

  // Carrying the ball is worth it when there is space straight ahead.
  const ahead = { x: holder.pos.x + ctx.dir * 8, z: holder.pos.z };
  const carryScore = (1.1 - laneRisk(ctx, holder.pos, ahead)) * (0.6 + dribbling * 1.1);

  let nearestFoe = Infinity;
  for (const foe of ctx.foes) nearestFoe = Math.min(nearestFoe, dist(foe.pos, holder.pos));

  if (shootScore > (best?.score ?? -Infinity) && shootScore > carryScore) {
    const noise = aimNoise(ctx, 3.2);
    return {
      intent: 'carry',
      target: goal,
      sprint: false,
      action: {
        kind: 'shoot',
        power: clamp(0.5 + goalDist / 38, 0.4, 1),
        aim: { x: goal.x, z: clamp(goal.z + noise.z, -GOAL_WIDTH / 2, GOAL_WIDTH / 2) },
      },
      markId: null,
      receiverId: null,
    };
  }

  if (best && best.score > carryScore) {
    const noise = aimNoise(ctx, 2.4);
    return {
      intent: 'carry',
      target: best.receiver.pos,
      sprint: false,
      action: {
        kind: best.kind,
        power: best.power,
        aim: containPitch({ x: best.aim.x + noise.x, z: best.aim.z + noise.z }, 0.2),
      },
      markId: null,
      receiverId: best.receiver.id,
    };
  }

  // Nothing on: drive into space, shielding when a defender is on top of us.
  const drive = containPitch({ x: holder.pos.x + ctx.dir * 10, z: holder.pos.z * 0.85 });
  return {
    intent: 'carry',
    target: drive,
    sprint: nearestFoe > 3.5,
    action: nearestFoe < 1.6 ? { kind: 'shield', power: 0.5 } : null,
    markId: null,
    receiverId: null,
  };
}

/**
 * Off-ball movement for the team in possession: width from the wide players,
 * overlapping full backs, runners in behind and short support angles.
 */
export function planAttack(
  ctx: BrainContext,
  block: BlockShape,
  onBall: OnBallDecision | null,
  holder: PlayerState | null,
): Map<PlayerId, PlayerDecision> {
  const out = new Map<PlayerId, PlayerDecision>();
  const outfield = ctx.mates.filter((p) => ctx.slotOf.get(p.id)?.line !== 0);

  const ballSide = Math.sign(ctx.ballTeamSpace.z) || 1;
  const holderDepth = holder ? toTeamSpace(holder.pos, ctx.team).x : ctx.ballTeamSpace.x;

  // The two closest team mates offer a short option.
  const supporters = new Set(
    [...outfield]
      .filter((p) => p.id !== holder?.id)
      .sort((a, b) => dist(a.pos, ctx.ball) - dist(b.pos, ctx.ball))
      .slice(0, 2)
      .map((p) => p.id),
  );

  for (const player of outfield) {
    const slot = ctx.slotOf.get(player.id);
    if (!slot) continue;
    if (holder && player.id === holder.id && onBall) {
      out.set(player.id, onBall);
      continue;
    }

    const normal = block.normalized.get(slot.index) ?? { x: slot.nx, z: slot.nz };
    let nx = normal.x;
    let nz = normal.z;
    let intent: PlayerDecision['intent'] = 'support';
    let sprint = false;
    const side = Math.sign(nz) || 1;

    if (slot.wide && slot.line >= 2) {
      // Wingers hug the touchline to stretch the defence.
      nz = side * clamp(Math.abs(nz) + lerp(0.05, 0.2, ctx.tactics.width), 0, 0.95);
      intent = 'hold-width';
    }

    if (slot.wide && slot.line === 1 && holderDepth > 0.1 && side === ballSide) {
      // Full back overlaps down the ball side.
      nx = clamp(nx + lerp(0.22, 0.42, ctx.tactics.tempo), -0.9, 0.7);
      nz = side * clamp(Math.abs(nz) + 0.08, 0, 0.95);
      intent = 'overlap';
      sprint = true;
    }

    if (slot.line === 3) {
      // Forwards attack the space behind, staying level with the last man
      // unless the ball is already being threaded through to them.
      const isTarget = onBall?.receiverId === player.id && onBall.action?.kind === 'through';
      const cap = isTarget ? ctx.offsideLine + 0.18 : ctx.offsideLine - 0.015;
      if (nx > cap) nx = cap;
      if (holderDepth > -0.2 && nx < cap - 0.05) {
        nx = clamp(nx + 0.12, -0.9, cap);
        intent = 'run-behind';
        sprint = true;
      }
    }

    if (supporters.has(player.id) && holder) {
      // Come short and open a clean lane rather than standing in a shadow.
      const toBall = normalize(sub(ctx.ball, player.pos));
      const across = { x: -toBall.z, z: toBall.x };
      const spot = containPitch({
        x: ctx.ball.x - toBall.x * 11 + across.x * 5 * side,
        z: ctx.ball.z - toBall.z * 11 + across.z * 5 * side,
      });
      const world = slotToWorld(nx, nz, ctx.team);
      out.set(player.id, {
        intent: 'support',
        target: { x: lerp(world.x, spot.x, 0.55), z: lerp(world.z, spot.z, 0.55) },
        sprint: dist(player.pos, spot) > 12,
        action: null,
        markId: null,
      });
      continue;
    }

    out.set(player.id, {
      intent,
      target: slotToWorld(nx, nz, ctx.team),
      sprint,
      action: null,
      markId: null,
    });
  }

  return out;
}

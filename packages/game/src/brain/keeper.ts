import { GOAL_WIDTH, PENALTY_AREA_DEPTH, type PlayerState, type Vec2 } from '@futbol/core';
import { clamp, dist, lerp, normalize, sub } from '../util/math.js';
import { containPitch, defendingGoal, inOwnBox, toTeamSpace } from '../util/pitch.js';
import type { BrainContext, PlayerDecision } from './types.js';

/** How far off the line the keeper will sweep when the ball is far away. */
const MAX_SWEEP = 13;

function distributionTarget(ctx: BrainContext, keeper: PlayerState): PlayerDecision {
  let best: PlayerState | null = null;
  let bestScore = -Infinity;

  for (const mate of ctx.mates) {
    if (mate.id === keeper.id) continue;
    const d = dist(keeper.pos, mate.pos);
    if (d < 5 || d > 55) continue;
    let pressure = 0;
    for (const foe of ctx.foes) {
      const g = dist(foe.pos, mate.pos);
      if (g < 8) pressure += (8 - g) / 8;
    }
    const forward = toTeamSpace(mate.pos, ctx.team).x;
    // Play short when it is safe, long when the press is on.
    const score = forward * 2.2 - pressure * 2.4 - Math.abs(d - 22) * 0.03;
    if (score > bestScore) {
      bestScore = score;
      best = mate;
    }
  }

  if (!best) {
    const upfield = containPitch({ x: keeper.pos.x + ctx.dir * 45, z: keeper.pos.z * 0.4 }, 2);
    return {
      intent: 'distribute',
      target: upfield,
      sprint: false,
      action: { kind: 'lob', power: 0.9, aim: upfield },
      markId: null,
    };
  }

  const d = dist(keeper.pos, best.pos);
  const long = d > 26 || bestScore < 0;
  return {
    intent: 'distribute',
    target: best.pos,
    sprint: false,
    action: {
      kind: long ? 'lob' : 'pass',
      power: clamp(0.3 + d / 55, 0.25, 1),
      aim: { x: best.pos.x + best.vel.x * 0.5, z: best.pos.z + best.vel.z * 0.5 },
    },
    markId: null,
  };
}

/** Positioning, sweeping and distribution for the goalkeeper. */
export function planKeeper(ctx: BrainContext, keeper: PlayerState): PlayerDecision {
  const goal = defendingGoal(ctx.team);

  if (keeper.hasBall || ctx.snapshot.ball.ownerId === keeper.id) {
    return distributionTarget(ctx, keeper);
  }

  const ballDist = dist(ctx.ball, goal);
  const ballInBox = inOwnBox(ctx.ball, ctx.team);

  // Come and claim a loose ball inside the area when we are closest to it.
  if (ballInBox && ctx.ballHeight < 2.2) {
    const keeperGap = dist(keeper.pos, ctx.ballLead);
    let foeGap = Infinity;
    for (const foe of ctx.foes) foeGap = Math.min(foeGap, dist(foe.pos, ctx.ballLead));
    if (ctx.loose && keeperGap < foeGap + 1.5 && keeperGap < 12) {
      return {
        intent: 'keeper-rush',
        target: ctx.ballLead,
        sprint: true,
        action: keeperGap < 3 ? { kind: 'keeper-rush', power: 0.8 } : null,
        markId: null,
      };
    }
    // A one-on-one: close the angle down aggressively.
    if (ctx.holder && ctx.holder.team === ctx.opponent && keeperGap < 9) {
      const towards = normalize(sub(ctx.holder.pos, goal));
      return {
        intent: 'keeper-rush',
        target: { x: goal.x + towards.x * 5.5, z: goal.z + towards.z * 5.5 },
        sprint: true,
        action: keeperGap < 3.2 ? { kind: 'keeper-rush', power: 0.9 } : null,
        markId: ctx.holder.id,
      };
    }
  }

  // Otherwise sit on the goal-ball line, further out the safer things are.
  const advance = clamp((ballDist - PENALTY_AREA_DEPTH) / 45, 0, 1);
  const depth = lerp(1.4, MAX_SWEEP, advance) * (0.7 + ctx.profile.aggression * 0.5);
  const towards = normalize(sub(ctx.ball, goal));
  const spot: Vec2 = {
    x: goal.x + towards.x * depth,
    z: clamp(goal.z + towards.z * depth, -GOAL_WIDTH / 2 - 2.5, GOAL_WIDTH / 2 + 2.5),
  };

  return {
    intent: 'keeper',
    target: containPitch(spot, 0.6),
    sprint: dist(keeper.pos, spot) > 6,
    action: null,
    markId: null,
  };
}

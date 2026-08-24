import type { PlayerId, PlayerState, Vec2 } from '@futbol/core';
import { clamp, dist, lerp, normalize } from '../util/math.js';
import { defendingGoal, inOwnBox, slotToWorld, toTeamSpace } from '../util/pitch.js';
import type { BlockShape } from './block.js';
import type { BrainContext, PlayerDecision, PlayerPlan } from './types.js';

export type DefenceDecision = PlayerDecision;

/**
 * Proposes a depth (attacking frame) for the back line to step up to, or null
 * when springing the trap would be reckless. The line must end up ahead of the
 * deepest opponent but never ahead of the ball.
 */
export function evaluateTrap(ctx: BrainContext, block: BlockShape): number | null {
  if (!ctx.tactics.offsideTrap) return null;
  if (ctx.attacking || ctx.loose) return null;
  if (ctx.snapshot.phase !== 'open-play') return null;

  const ballDepth = ctx.ballTeamSpace.x;
  // Only worth it when the ball is a good way in front of our back line.
  if (ballDepth < block.lines.def + 0.14) return null;
  if (block.lines.def < -0.72) return null;

  let deepest = Infinity;
  for (const foe of ctx.foes) {
    const depth = toTeamSpace(foe.pos, ctx.team).x;
    if (depth < deepest) deepest = depth;
  }
  if (!Number.isFinite(deepest)) return null;

  const line = clamp(deepest + 0.05, block.lines.def, ballDepth - 0.04);
  if (line <= block.lines.def + 0.01) return null;
  return clamp(line, -0.8, 0.22);
}

/** How many outfielders leave the shape to hunt the ball. */
function pressCount(ctx: BrainContext): number {
  const base = ctx.tactics.pressing * ctx.profile.aggression;
  const inOurHalf = ctx.ballTeamSpace.x < 0;
  if (base > 0.62) return inOurHalf ? 3 : 2;
  if (base > 0.34) return 2;
  return 1;
}

function goalSideOf(ctx: BrainContext, p: Vec2, metres: number): Vec2 {
  const goal = defendingGoal(ctx.team);
  const away = normalize({ x: goal.x - p.x, z: goal.z - p.z });
  return { x: p.x + away.x * metres, z: p.z + away.z * metres };
}

export function planDefence(
  ctx: BrainContext,
  block: BlockShape,
  trapLine: number | null,
): Map<PlayerId, DefenceDecision> {
  const out = new Map<PlayerId, DefenceDecision>();
  const outfield = ctx.mates.filter((p) => ctx.slotOf.get(p.id)?.line !== 0);

  const chase: Vec2 = ctx.holder
    ? { x: ctx.holder.pos.x + ctx.holder.vel.x * 0.35, z: ctx.holder.pos.z + ctx.holder.vel.z * 0.35 }
    : ctx.ballLead;

  const ranked = [...outfield].sort((a, b) => dist(a.pos, chase) - dist(b.pos, chase));
  const pressers = new Set(ranked.slice(0, pressCount(ctx)).map((p) => p.id));
  const firstPresser = ranked[0]?.id ?? null;

  const marked = new Set<PlayerId>();

  for (const player of outfield) {
    const slot = ctx.slotOf.get(player.id);
    if (!slot) continue;
    const home = block.base.get(slot.index) ?? player.pos;

    // 1. Back line springing the trap: everyone steps to the same depth.
    if (trapLine !== null && slot.line === 1) {
      const nz = block.normalized.get(slot.index)?.z ?? slot.nz;
      out.set(player.id, {
        intent: 'offside-trap',
        target: slotToWorld(trapLine, nz, ctx.team),
        sprint: true,
        action: null,
        markId: null,
      });
      continue;
    }

    // 2. Ball hunters.
    if (pressers.has(player.id)) {
      const isFirst = player.id === firstPresser;
      const gap = dist(player.pos, ctx.ball);
      const target = isFirst ? chase : goalSideOf(ctx, chase, 4.5);
      out.set(player.id, {
        intent: 'press',
        target,
        sprint: gap > 2.2,
        action: isFirst ? tackleAction(ctx, player, gap) : null,
        markId: ctx.holder?.id ?? null,
      });
      continue;
    }

    // 3. Defenders and holding midfielders pick up runners near their zone.
    if (slot.line <= 2 && ctx.ballTeamSpace.x < 0.25) {
      const opponent = pickMark(ctx, home, marked);
      if (opponent) {
        marked.add(opponent.id);
        const tight = lerp(0.35, 0.8, ctx.tactics.pressing * ctx.profile.aggression);
        const spot = goalSideOf(
          ctx,
          { x: opponent.pos.x + opponent.vel.x * 0.3, z: opponent.pos.z + opponent.vel.z * 0.3 },
          1.6,
        );
        out.set(player.id, {
          intent: 'mark',
          target: {
            x: lerp(home.x, spot.x, tight),
            z: lerp(home.z, spot.z, tight),
          },
          sprint: dist(player.pos, spot) > 9,
          action: null,
          markId: opponent.id,
        });
        continue;
      }
    }

    // 4. Everyone else holds the shape, sprinting back if caught upfield.
    const depth = toTeamSpace(player.pos, ctx.team).x;
    const behindBall = depth > ctx.ballTeamSpace.x + 0.2;
    out.set(player.id, {
      intent: behindBall ? 'recover' : 'hold-line',
      target: home,
      sprint: behindBall || dist(player.pos, home) > 11,
      action: null,
      markId: null,
    });
  }

  return out;
}

function tackleAction(
  ctx: BrainContext,
  player: PlayerState,
  gap: number,
): PlayerPlan['action'] {
  if (!ctx.holder || ctx.holder.team === ctx.team) return null;
  const defending = (ctx.ratings.get(player.id)?.defending ?? 60) / 100;
  const willingness = ctx.profile.aggression * (0.6 + defending * 0.6);
  if (gap < 1.7) {
    return { kind: 'tackle', power: clamp(0.5 + willingness * 0.5, 0, 1) };
  }
  // A slide is a last resort: only from behind the play, and never in our box.
  if (gap < 3.2 && willingness > 0.62 && !inOwnBox(player.pos, ctx.team)) {
    if (ctx.rng() < 0.05 * willingness) {
      return { kind: 'slide', power: clamp(0.55 + willingness * 0.45, 0, 1) };
    }
  }
  return null;
}

function pickMark(
  ctx: BrainContext,
  home: Vec2,
  marked: Set<PlayerId>,
): PlayerState | null {
  let best: PlayerState | null = null;
  let bestScore = Infinity;
  for (const foe of ctx.foes) {
    if (marked.has(foe.id)) continue;
    if (foe.id === ctx.holder?.id) continue;
    const d = dist(foe.pos, home);
    if (d > 16) continue;
    // Prefer opponents closer to our goal, they are the dangerous ones.
    const depth = toTeamSpace(foe.pos, ctx.team).x;
    const score = d + (depth + 1) * 4;
    if (score < bestScore) {
      bestScore = score;
      best = foe;
    }
  }
  return best;
}

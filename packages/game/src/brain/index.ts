import {
  NO_COMMAND,
  type Brain,
  type CommandMap,
  type MatchSnapshot,
  type PlayerCommand,
  type PlayerId,
  type PlayerState,
  type TeamId,
  type Vec2,
} from '@futbol/core';
import {
  DEFAULT_TACTICS,
  makeTactics,
  type Difficulty,
  type TeamTactics,
} from '../tactics.js';
import { clamp, createRng, dist, finite, hashString, normalize, sub } from '../util/math.js';
import { containPitch, slotToWorld } from '../util/pitch.js';
import { decideOnBall, planAttack, type OnBallDecision } from './attack.js';
import { computeBlock } from './block.js';
import { buildContext } from './context.js';
import { evaluateTrap, planDefence } from './defense.js';
import { profileFor } from './difficulty.js';
import { planKeeper } from './keeper.js';
import type { BrainContext, BrainOptions, PlayerDecision, PlayerPlan, TeamPlan } from './types.js';

export * from './types.js';
export * from './formation.js';
export { DIFFICULTY_PROFILES, profileFor } from './difficulty.js';
export type { BlockShape } from './block.js';

/** Phases where nobody is playing football and everyone just walks into shape. */
const IDLE_PHASES = new Set(['pre-kickoff', 'half-time', 'full-time', 'goal-celebration']);

/** How long the back line stays stepped up once the trap is sprung. */
const TRAP_HOLD_MS = 700;
const TRAP_COOLDOWN_MS = 2600;

/** Distance over which a player eases off rather than sprinting into a spot. */
const ARRIVE_RADIUS = 2.5;

export interface TeamBrain extends Brain {
  readonly team: TeamId;
  /** The full plan behind the last commands; used by tests and debug overlays. */
  plan(s: MatchSnapshot, team?: TeamId, controlledId?: PlayerId | null): TeamPlan;
  getTactics(): TeamTactics;
  setTactics(t: Partial<TeamTactics>): void;
  getDifficulty(): Difficulty;
  setDifficulty(d: Difficulty): void;
}

interface HistoryEntry {
  clockMs: number;
  snapshot: MatchSnapshot;
}

export function createBrain(opts: BrainOptions): TeamBrain {
  let tactics = makeTactics({
    ...DEFAULT_TACTICS,
    formation: opts.setup.formation ?? DEFAULT_TACTICS.formation,
    ...opts.tactics,
  });
  let difficulty: Difficulty = opts.difficulty ?? 'normal';
  const seed = opts.seed ?? hashString(opts.setup.shortName + opts.team);
  const rng = createRng(seed);

  let history: HistoryEntry[] = [];
  let lastPossession: TeamId | null = null;
  let turnoverAtMs = -Infinity;
  let trapUntilMs = -Infinity;
  let trapReadyMs = -Infinity;
  let lastClockMs = -Infinity;

  /** Picks the snapshot the brain is allowed to have seen, given its lag. */
  function delayedView(now: MatchSnapshot): MatchSnapshot {
    const profile = profileFor(difficulty);
    const clockMs = now.clockMs;
    if (clockMs < lastClockMs) history = [];
    lastClockMs = clockMs;

    if (now.possession !== lastPossession) {
      lastPossession = now.possession;
      turnoverAtMs = clockMs;
    }

    history.push({ clockMs, snapshot: now });
    while (history.length > 0 && clockMs - (history[0]?.clockMs ?? clockMs) > 1500) {
      history.shift();
    }

    let lag = profile.reactionMs;
    if (clockMs - turnoverAtMs < profile.turnoverLagMs) lag += profile.turnoverLagMs;

    let view = now;
    for (let i = history.length - 1; i >= 0; i--) {
      const entry = history[i];
      if (!entry) continue;
      view = entry.snapshot;
      if (clockMs - entry.clockMs >= lag) break;
    }
    return view;
  }

  function buildPlan(now: MatchSnapshot, team: TeamId): TeamPlan {
    const view = delayedView(now);
    const ctx = buildContext({
      snapshot: view,
      team,
      setup: opts.setup,
      tactics,
      profile: profileFor(difficulty),
      rng,
    });

    const provisional = computeBlock(ctx, null);
    let trapLine: number | null = null;
    const clockMs = now.clockMs;
    if (clockMs < trapUntilMs) {
      trapLine = evaluateTrap(ctx, provisional) ?? provisional.lines.def + 0.06;
    } else if (clockMs > trapReadyMs) {
      const proposed = evaluateTrap(ctx, provisional);
      if (proposed !== null) {
        trapLine = proposed;
        trapUntilMs = clockMs + TRAP_HOLD_MS;
        trapReadyMs = clockMs + TRAP_HOLD_MS + TRAP_COOLDOWN_MS;
      }
    }

    const block = trapLine === null ? provisional : computeBlock(ctx, trapLine);

    const idle = IDLE_PHASES.has(view.phase);
    const decisions = idle
      ? idleDecisions(ctx, block)
      : ctx.attacking
        ? attackingDecisions(ctx, block)
        : planDefence(ctx, block, trapLine);

    if (ctx.keeper) {
      decisions.set(
        ctx.keeper.id,
        idle ? homeDecision(ctx, ctx.keeper) : planKeeper(ctx, ctx.keeper),
      );
    }

    applyRestartRules(ctx, decisions);

    const players: PlayerPlan[] = [];
    for (const mate of ctx.mates) {
      const slot = ctx.slotOf.get(mate.id);
      if (!slot) continue;
      const decision = decisions.get(mate.id) ?? homeDecision(ctx, mate);
      players.push({
        id: mate.id,
        slot,
        intent: decision.intent,
        target: containPitch(
          decision.intent === 'offside-trap' ? decision.target : jitter(ctx, mate, decision.target),
          0.4,
        ),
        sprint: decision.sprint,
        action: decision.action,
        markId: decision.markId,
      });
    }

    return {
      team,
      attacking: ctx.attacking,
      lines: block.lines,
      defensiveLineX: slotToWorld(block.lines.def, 0, team).x,
      trapActive: trapLine !== null,
      blockCenter: block.blockCenter,
      players,
    };
  }

  function attackingDecisions(
    ctx: BrainContext,
    block: ReturnType<typeof computeBlock>,
  ): Map<PlayerId, PlayerDecision> {
    const holder =
      ctx.holder && ctx.holder.team === ctx.team ? ctx.holder : null;
    let onBall: OnBallDecision | null = null;
    if (holder && ctx.slotOf.get(holder.id)?.line !== 0) {
      onBall = decideOnBall(ctx, holder);
    }
    return planAttack(ctx, block, onBall, holder);
  }

  function idleDecisions(
    ctx: BrainContext,
    block: ReturnType<typeof computeBlock>,
  ): Map<PlayerId, PlayerDecision> {
    const out = new Map<PlayerId, PlayerDecision>();
    for (const mate of ctx.mates) {
      const slot = ctx.slotOf.get(mate.id);
      if (!slot) continue;
      out.set(mate.id, {
        intent: 'hold-line',
        target: block.base.get(slot.index) ?? mate.pos,
        sprint: false,
        action: null,
        markId: null,
      });
    }
    return out;
  }

  function homeDecision(ctx: BrainContext, player: PlayerState): PlayerDecision {
    const slot = ctx.slotOf.get(player.id);
    return {
      intent: 'hold-line',
      target: slot ? slotToWorld(slot.nx, slot.nz, ctx.team) : player.pos,
      sprint: false,
      action: null,
      markId: null,
    };
  }

  /** Restart etiquette: take our own, and keep our distance from theirs. */
  function applyRestartRules(
    ctx: BrainContext,
    decisions: Map<PlayerId, PlayerDecision>,
  ): void {
    const restart = ctx.snapshot.restart;
    if (!restart) return;

    if (restart.team === ctx.team) {
      const takerId =
        restart.takerId ??
        [...ctx.mates]
          .filter((p) => p.id !== ctx.keeper?.id || restart.phase === 'goal-kick')
          .sort((a, b) => dist(a.pos, restart.spot) - dist(b.pos, restart.spot))[0]?.id ??
        null;
      if (takerId) {
        const taker = ctx.mates.find((p) => p.id === takerId);
        if (taker) {
          const atSpot = dist(taker.pos, restart.spot) < 1.2;
          decisions.set(takerId, {
            intent: 'carry',
            target: restart.spot,
            sprint: false,
            action:
              atSpot && restart.readyInMs <= 0 ? decideOnBall(ctx, taker).action : null,
            markId: null,
          });
        }
      }
      return;
    }

    // Their restart: stand off the ball by the required distance.
    for (const [id, decision] of decisions) {
      const gap = dist(decision.target, restart.spot);
      if (gap >= 9.15) continue;
      const away = normalize(sub(decision.target, restart.spot));
      const dirOut = away.x === 0 && away.z === 0 ? { x: 0, z: 1 } : away;
      decisions.set(id, {
        ...decision,
        target: {
          x: restart.spot.x + dirOut.x * 9.4,
          z: restart.spot.z + dirOut.z * 9.4,
        },
        action: null,
      });
    }
  }

  /** Low frequency wobble so the shape never looks like a spreadsheet. */
  function jitter(ctx: BrainContext, player: PlayerState, target: Vec2): Vec2 {
    const amount = ctx.profile.positionNoise;
    if (amount <= 0) return target;
    const bucket = Math.floor(ctx.clockMs / 900);
    const r = createRng(hashString(player.id) ^ (bucket * 2654435761));
    return { x: target.x + (r() - 0.5) * 2 * amount, z: target.z + (r() - 0.5) * 2 * amount };
  }

  function toCommand(player: PlayerState, plan: PlayerPlan): PlayerCommand {
    const delta = sub(plan.target, player.pos);
    const d = finite(Math.hypot(delta.x, delta.z));
    const heading = normalize(delta);
    const intensity = clamp(d / ARRIVE_RADIUS, 0, 1);
    const move: Vec2 = { x: heading.x * intensity, z: heading.z * intensity };

    const action = plan.action
      ? {
          kind: plan.action.kind,
          power: clamp(finite(plan.action.power, 0.5), 0, 1),
          ...(plan.action.aim
            ? {
                aim: {
                  x: finite(plan.action.aim.x),
                  z: finite(plan.action.aim.z),
                },
              }
            : {}),
        }
      : null;

    return {
      move: { x: finite(move.x), z: finite(move.z) },
      sprint: plan.sprint && d > 3 && player.stamina > 0.15,
      action,
    };
  }

  return {
    team: opts.team,
    plan(s, team = opts.team) {
      return buildPlan(s, team);
    },
    decide(s: MatchSnapshot, team: TeamId): CommandMap {
      const teamPlan = buildPlan(s, team);
      const commands = new Map<PlayerId, PlayerCommand>();
      const byId = new Map(s.players.map((p) => [p.id, p]));
      for (const plan of teamPlan.players) {
        const player = byId.get(plan.id);
        if (!player) continue;
        commands.set(plan.id, toCommand(player, plan));
      }
      // Every squad member gets an entry, even the ones off the pitch.
      for (const player of s.players) {
        if (player.team === team && !commands.has(player.id)) {
          commands.set(player.id, NO_COMMAND);
        }
      }
      return commands;
    },
    getTactics: () => tactics,
    setTactics(next) {
      tactics = makeTactics({ ...tactics, ...next });
    },
    getDifficulty: () => difficulty,
    setDifficulty(d) {
      difficulty = d;
    },
  };
}

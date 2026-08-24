import type {
  MatchSnapshot,
  PlayerId,
  PlayerState,
  Ratings,
  TeamId,
  TeamSetup,
} from '@futbol/core';
import type { TeamTactics } from '../tactics.js';
import { attackDir, opponentOf, toTeamSpace } from '../util/pitch.js';
import type { DifficultyProfile } from './difficulty.js';
import { getFormation, type Formation, type FormationSlot } from './formation.js';
import type { BrainContext } from './types.js';

/** How far ahead the ball is extrapolated when players run onto it. */
const BALL_LEAD_SECONDS = 0.45;

/**
 * Ties squad data to the formation. Starters keep the slot they were listed in;
 * if a starter is off the pitch, the nearest spare on-pitch player inherits the
 * slot so the shape never collapses.
 */
function assignSlots(
  setup: TeamSetup,
  formation: Formation,
  mates: readonly PlayerState[],
): { slotOf: Map<PlayerId, FormationSlot>; playerOfSlot: Map<number, PlayerState> } {
  const slotOf = new Map<PlayerId, FormationSlot>();
  const playerOfSlot = new Map<number, PlayerState>();
  const onPitch = new Map(mates.map((p) => [p.id, p]));

  const vacant: FormationSlot[] = [];
  for (const slot of formation.slots) {
    const starter = setup.players[slot.index];
    const player = starter ? onPitch.get(starter.id) : undefined;
    if (player) {
      slotOf.set(player.id, slot);
      playerOfSlot.set(slot.index, player);
    } else {
      vacant.push(slot);
    }
  }

  if (vacant.length > 0) {
    const spare = mates.filter((p) => !slotOf.has(p.id));
    for (const slot of vacant) {
      // Prefer whoever is already closest to the empty slot's own line.
      let best: PlayerState | undefined;
      let bestScore = Infinity;
      for (const p of spare) {
        if (slotOf.has(p.id)) continue;
        const n = toTeamSpace(p.pos, p.team);
        const score = Math.abs(n.x - slot.nx) + Math.abs(n.z - slot.nz) * 0.5;
        if (score < bestScore) {
          bestScore = score;
          best = p;
        }
      }
      if (!best) break;
      slotOf.set(best.id, slot);
      playerOfSlot.set(slot.index, best);
    }
  }

  return { slotOf, playerOfSlot };
}

export function buildContext(args: {
  snapshot: MatchSnapshot;
  team: TeamId;
  setup: TeamSetup;
  tactics: TeamTactics;
  profile: DifficultyProfile;
  rng: () => number;
}): BrainContext {
  const { snapshot, team, setup, tactics, profile, rng } = args;
  const opponent = opponentOf(team);
  const dir = attackDir(team);
  const formation = getFormation(tactics.formation);

  const mates = snapshot.players.filter((p) => p.team === team && p.onPitch);
  const foes = snapshot.players.filter((p) => p.team === opponent && p.onPitch);

  const ratings = new Map<PlayerId, Ratings>();
  for (const def of setup.players) ratings.set(def.id, def.ratings);

  const { slotOf, playerOfSlot } = assignSlots(setup, formation, mates);
  const keeper = playerOfSlot.get(0) ?? null;

  const ball = { x: snapshot.ball.pos.x, z: snapshot.ball.pos.z };
  const ballVel = { x: snapshot.ball.vel.x, z: snapshot.ball.vel.z };
  const ballLead = {
    x: ball.x + ballVel.x * BALL_LEAD_SECONDS,
    z: ball.z + ballVel.z * BALL_LEAD_SECONDS,
  };

  const ownerId = snapshot.ball.ownerId;
  const holder =
    (ownerId ? (snapshot.players.find((p) => p.id === ownerId) ?? null) : null) ??
    snapshot.players.find((p) => p.hasBall) ??
    null;

  const attacking = holder ? holder.team === team : snapshot.possession === team;
  const loose = holder === null;

  // Offside line we attack against: depth of the opponents' second last man.
  const foeDepths = foes.map((p) => toTeamSpace(p.pos, team).x).sort((a, b) => b - a);
  const offsideLine = foeDepths[1] ?? foeDepths[0] ?? 1;

  // Our own last line, used to judge whether a trap is even possible.
  const mateDepths = mates.map((p) => toTeamSpace(p.pos, team).x).sort((a, b) => a - b);
  const ownLastLine = mateDepths[1] ?? mateDepths[0] ?? -1;

  return {
    snapshot,
    team,
    opponent,
    dir,
    tactics,
    profile,
    formation,
    mates,
    foes,
    ratings,
    slotOf,
    playerOfSlot,
    keeper,
    ball,
    ballHeight: snapshot.ball.pos.y,
    ballVel,
    ballLead,
    holder,
    attacking,
    loose,
    ballTeamSpace: toTeamSpace(ball, team),
    offsideLine,
    ownLastLine,
    clockMs: snapshot.clockMs,
    rng,
  };
}

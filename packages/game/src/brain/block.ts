import type { Vec2 } from '@futbol/core';
import { clamp, lerp } from '../util/math.js';
import { slotToWorld } from '../util/pitch.js';
import type { BrainContext } from './types.js';

export interface BlockShape {
  /** Depth of each line in the attacking frame. */
  lines: { def: number; mid: number; att: number };
  /** Slot index -> the position the shape alone asks for, in world space. */
  base: Map<number, Vec2>;
  /** Same targets before the world transform, handy for role tweaks. */
  normalized: Map<number, Vec2>;
  blockCenter: Vec2;
  /** How stretched the lines are compared to the resting formation. */
  stretch: number;
}

const MIN_LINE_GAP = 0.16;
const MAX_LINE_GAP = 0.55;

/**
 * Slides, compresses and stretches the whole formation according to where the
 * ball is. This is what turns eleven slots into a block that behaves like a
 * team: the shape travels with the ball instead of every player chasing it.
 *
 * `trapLine`, when given, overrides the back line depth so the defence can step
 * up together.
 */
export function computeBlock(ctx: BrainContext, trapLine: number | null): BlockShape {
  const { tactics, formation, attacking } = ctx;
  const bx = clamp(ctx.ballTeamSpace.x, -1, 1);
  const bz = clamp(ctx.ballTeamSpace.z, -1, 1);

  // --- depth of the back line -------------------------------------------
  const restLine = lerp(-0.82, -0.06, tactics.lineHeight);
  const follow = attacking ? 0.4 : 0.5;
  let def = restLine + bx * follow;
  if (attacking) def += 0.06 * tactics.tempo;
  if (trapLine !== null) def = Math.max(def, trapLine);
  def = clamp(def, -0.9, 0.34);

  // --- how far apart the lines sit ---------------------------------------
  const advance = clamp((bx + 1) / 2, 0, 1);
  const stretch = attacking
    ? lerp(1.0, 1.24, 0.45 * tactics.tempo + 0.55 * advance)
    : lerp(0.96, 0.66, tactics.pressing * 0.6 + (1 - advance) * 0.4);

  const rawDefMid = (formation.lineBase[2] ?? 0) - (formation.lineBase[1] ?? 0);
  const rawMidAtt = (formation.lineBase[3] ?? 0) - (formation.lineBase[2] ?? 0);
  const gapDefMid = clamp(rawDefMid * stretch, MIN_LINE_GAP, MAX_LINE_GAP);
  const gapMidAtt = clamp(rawMidAtt * stretch, MIN_LINE_GAP, MAX_LINE_GAP);

  const mid = def + gapDefMid;
  const att = mid + gapMidAtt;

  // --- lateral slide and width -------------------------------------------
  const lateral = attacking ? 0.16 + 0.06 * tactics.width : 0.32 + 0.12 * tactics.pressing;
  const zShift = bz * lateral;
  const widthScale = attacking
    ? lerp(0.92, 1.22, tactics.width)
    : lerp(0.6, 0.9, tactics.width);

  const normalized = new Map<number, Vec2>();
  const base = new Map<number, Vec2>();
  let sumX = 0;
  let sumZ = 0;
  let count = 0;

  for (const slot of formation.slots) {
    let nx: number;
    let nz: number;
    if (slot.line === 0) {
      nx = slot.nx;
      nz = slot.nz;
    } else {
      const anchor = slot.line === 1 ? def : slot.line === 2 ? mid : att;
      const own = slot.nx - (formation.lineBase[slot.line] ?? 0);
      nx = anchor + own * stretch;
      nz = slot.nz * widthScale + zShift;
      const offset = tactics.slotOffsets[slot.index];
      if (offset) {
        nx += offset.nx;
        nz += offset.nz;
      }
    }
    nx = clamp(nx, -0.96, 0.96);
    nz = clamp(nz, -0.98, 0.98);
    normalized.set(slot.index, { x: nx, z: nz });
    const world = slotToWorld(nx, nz, ctx.team);
    base.set(slot.index, world);
    if (slot.line !== 0) {
      sumX += world.x;
      sumZ += world.z;
      count++;
    }
  }

  return {
    lines: { def, mid, att },
    base,
    normalized,
    blockCenter: count > 0 ? { x: sumX / count, z: sumZ / count } : { x: 0, z: 0 },
    stretch,
  };
}

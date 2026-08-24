import type { FormationName } from '@futbol/core';
import { clamp } from './util/math.js';

export type Difficulty = 'easy' | 'normal' | 'hard';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

/** A manual tweak applied on top of a formation slot, in normalised space. */
export interface SlotOffset {
  nx: number;
  nz: number;
}

/**
 * Everything the tactics editor can change. All sliders are 0..1 so the UI can
 * bind straight to them.
 */
export interface TeamTactics {
  formation: FormationName;
  /** How high the defensive line sits. 0 = deep block, 1 = halfway line. */
  lineHeight: number;
  /** How eagerly the team hunts the ball. 0 = contain, 1 = swarm. */
  pressing: number;
  /** How far apart the team plays. 0 = narrow, 1 = touchline to touchline. */
  width: number;
  /** How quickly the ball is moved forward. 0 = patient, 1 = direct. */
  tempo: number;
  /** Whether the back line steps up together to catch runners offside. */
  offsideTrap: boolean;
  /** Per-slot manual nudges keyed by slot index, from the formation editor. */
  slotOffsets: Record<number, SlotOffset>;
}

export const DEFAULT_TACTICS: TeamTactics = {
  formation: '4-4-2',
  lineHeight: 0.5,
  pressing: 0.5,
  width: 0.5,
  tempo: 0.5,
  offsideTrap: false,
  slotOffsets: {},
};

export function makeTactics(partial: Partial<TeamTactics> = {}): TeamTactics {
  const t: TeamTactics = {
    ...DEFAULT_TACTICS,
    ...partial,
    slotOffsets: { ...(partial.slotOffsets ?? {}) },
  };
  t.lineHeight = clamp(numberOr(t.lineHeight, 0.5), 0, 1);
  t.pressing = clamp(numberOr(t.pressing, 0.5), 0, 1);
  t.width = clamp(numberOr(t.width, 0.5), 0, 1);
  t.tempo = clamp(numberOr(t.tempo, 0.5), 0, 1);
  for (const key of Object.keys(t.slotOffsets)) {
    const raw = t.slotOffsets[Number(key)];
    if (!raw) continue;
    t.slotOffsets[Number(key)] = {
      nx: clamp(numberOr(raw.nx, 0), -0.35, 0.35),
      nz: clamp(numberOr(raw.nz, 0), -0.4, 0.4),
    };
  }
  return t;
}

function numberOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

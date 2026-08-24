import type { FormationName, Position, TeamId, Vec2 } from '@futbol/core';
import { slotToWorld } from '../util/pitch.js';

/** 0 keeper, 1 back line, 2 midfield line, 3 attacking band. */
export type LineIndex = 0 | 1 | 2 | 3;

export interface FormationSlot {
  /** Position within the starting eleven; 0 is always the keeper. */
  index: number;
  role: Position;
  line: LineIndex;
  /** Depth in the attacking frame: -1 own goal line, +1 opponent goal line. */
  nx: number;
  /** Lateral placement: -1 own left touchline, +1 own right touchline. */
  nz: number;
  /** Wide players stretch the pitch when the team has the ball. */
  wide: boolean;
}

export interface Formation {
  name: FormationName;
  slots: readonly FormationSlot[];
  /** Mean depth of every line, used as the anchor the block slides around. */
  lineBase: readonly [number, number, number, number];
}

type SlotSeed = [role: Position, line: LineIndex, nx: number, nz: number, wide?: boolean];

const SEEDS: Record<FormationName, readonly SlotSeed[]> = {
  '4-4-2': [
    ['GK', 0, -0.94, 0.0],
    ['LB', 1, -0.62, -0.72, true],
    ['CB', 1, -0.7, -0.26],
    ['CB', 1, -0.7, 0.26],
    ['RB', 1, -0.62, 0.72, true],
    ['LM', 2, -0.18, -0.75, true],
    ['CM', 2, -0.26, -0.24],
    ['CM', 2, -0.22, 0.24],
    ['RM', 2, -0.18, 0.75, true],
    ['ST', 3, 0.38, -0.17],
    ['ST', 3, 0.38, 0.17],
  ],
  '4-3-3': [
    ['GK', 0, -0.94, 0.0],
    ['LB', 1, -0.6, -0.74, true],
    ['CB', 1, -0.7, -0.24],
    ['CB', 1, -0.7, 0.24],
    ['RB', 1, -0.6, 0.74, true],
    ['DM', 2, -0.36, 0.0],
    ['CM', 2, -0.14, -0.3],
    ['CM', 2, -0.14, 0.3],
    ['LW', 3, 0.34, -0.66, true],
    ['ST', 3, 0.44, 0.0],
    ['RW', 3, 0.34, 0.66, true],
  ],
  '4-2-3-1': [
    ['GK', 0, -0.94, 0.0],
    ['LB', 1, -0.6, -0.74, true],
    ['CB', 1, -0.7, -0.24],
    ['CB', 1, -0.7, 0.24],
    ['RB', 1, -0.6, 0.74, true],
    ['DM', 2, -0.36, -0.2],
    ['DM', 2, -0.36, 0.2],
    ['LM', 3, 0.1, -0.66, true],
    ['AM', 3, 0.12, 0.0],
    ['RM', 3, 0.1, 0.66, true],
    ['ST', 3, 0.46, 0.0],
  ],
  '3-5-2': [
    ['GK', 0, -0.94, 0.0],
    ['CB', 1, -0.7, -0.34],
    ['CB', 1, -0.74, 0.0],
    ['CB', 1, -0.7, 0.34],
    ['LM', 2, -0.14, -0.82, true],
    ['CM', 2, -0.32, -0.24],
    ['CM', 2, -0.22, 0.0],
    ['AM', 2, -0.08, 0.24],
    ['RM', 2, -0.14, 0.82, true],
    ['ST', 3, 0.4, -0.16],
    ['ST', 3, 0.4, 0.16],
  ],
  '5-3-2': [
    ['GK', 0, -0.94, 0.0],
    ['LB', 1, -0.54, -0.78, true],
    ['CB', 1, -0.72, -0.36],
    ['CB', 1, -0.76, 0.0],
    ['CB', 1, -0.72, 0.36],
    ['RB', 1, -0.54, 0.78, true],
    ['CM', 2, -0.26, -0.28],
    ['CM', 2, -0.34, 0.0],
    ['AM', 2, -0.16, 0.28],
    ['ST', 3, 0.36, -0.16],
    ['ST', 3, 0.36, 0.16],
  ],
};

function build(name: FormationName): Formation {
  const slots = SEEDS[name].map<FormationSlot>(([role, line, nx, nz, wide], index) => ({
    index,
    role,
    line,
    nx,
    nz,
    wide: wide ?? false,
  }));
  const lineBase = ([0, 1, 2, 3] as const).map((line) => {
    const members = slots.filter((s) => s.line === line);
    if (members.length === 0) return 0;
    return members.reduce((acc, s) => acc + s.nx, 0) / members.length;
  }) as unknown as [number, number, number, number];
  return { name, slots, lineBase };
}

export const FORMATIONS: Record<FormationName, Formation> = {
  '4-4-2': build('4-4-2'),
  '4-3-3': build('4-3-3'),
  '4-2-3-1': build('4-2-3-1'),
  '3-5-2': build('3-5-2'),
  '5-3-2': build('5-3-2'),
};

export const FORMATION_NAMES = Object.keys(FORMATIONS) as FormationName[];

export function getFormation(name: FormationName): Formation {
  return FORMATIONS[name] ?? FORMATIONS['4-4-2'];
}

/** Depth of a slot relative to the anchor of its own line. */
export function slotLineOffset(formation: Formation, slot: FormationSlot): number {
  return slot.nx - (formation.lineBase[slot.line] ?? 0);
}

/** Resting world position of a slot, with no ball on the pitch to react to. */
export function slotHome(
  formation: Formation,
  slot: FormationSlot,
  team: TeamId,
): Vec2 {
  void formation;
  return slotToWorld(slot.nx, slot.nz, team);
}

/** The shirt numbers a formation hands out, keeper first. */
export function defaultShirtForSlot(index: number): number {
  return index + 1;
}

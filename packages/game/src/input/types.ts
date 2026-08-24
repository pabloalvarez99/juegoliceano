import type { ActionKind, PlayerCommand, PlayerId, TeamId, Vec2 } from '@futbol/core';

export type ControlAction =
  | 'moveUp' | 'moveDown' | 'moveLeft' | 'moveRight'
  | 'pass' | 'lob' | 'shoot' | 'through' | 'sprint'
  | 'press' | 'tackle' | 'slide' | 'switchPlayer';

export type KeyMap = Record<ControlAction, string[]>;

export interface InputSample {
  move: Vec2;
  sprint: boolean;
  action: PlayerCommand['action'];
  switchPlayer: boolean;
  power: number;
}

export interface InputContext {
  attacking: boolean;
  dtMs: number;
}

export interface InputBrainOptions {
  team: TeamId;
  getControlledId: () => PlayerId | null;
  isAttacking: () => boolean;
}

export interface ChargedAction {
  kind: Extract<ActionKind, 'pass' | 'through' | 'lob' | 'cross' | 'shoot'>;
  power: number;
}

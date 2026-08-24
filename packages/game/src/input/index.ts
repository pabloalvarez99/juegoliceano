import type { MatchSnapshot, PlayerCommand, PlayerId, PlayerState, TeamId } from '@futbol/core';
import { dist } from '../util/math.js';
import { GamepadController } from './gamepad.js';
import { KeyboardController } from './keyboard.js';
import { KeyMapStore } from './keymap.js';
import type { InputSample, KeyMap } from './types.js';

export * from './types.js';
export * from './keymap.js';
export * from './power.js';
export * from './keyboard.js';
export * from './gamepad.js';

export function closestPlayerToBall(snapshot: MatchSnapshot, team: TeamId): PlayerId | null {
  return snapshot.players
    .filter((player) => player.team === team && player.onPitch && player.pos.x === player.pos.x)
    .sort((a, b) => dist(a.pos, snapshot.ball.pos) - dist(b.pos, snapshot.ball.pos))[0]?.id ?? null;
}

export function cycleControlledPlayer(snapshot: MatchSnapshot, team: TeamId, current: PlayerId | null): PlayerId | null {
  const players = snapshot.players
    .filter((player) => player.team === team && player.onPitch)
    .sort((a, b) => dist(a.pos, snapshot.ball.pos) - dist(b.pos, snapshot.ball.pos));
  if (!players.length) return null;
  const currentIndex = players.findIndex((player) => player.id === current);
  return players[(currentIndex + 1) % players.length]?.id ?? players[0]?.id ?? null;
}

export class InputManager {
  readonly keyboard: KeyboardController;
  readonly gamepad = new GamepadController();
  private readonly onDown = (event: KeyboardEvent): void => {
    this.keyboard.keyDown(event.code, this.attacking);
    if (event.code.startsWith('Arrow')) event.preventDefault();
  };
  private readonly onUp = (event: KeyboardEvent): void => this.keyboard.keyUp(event.code, this.attacking);
  private attacking = true;

  constructor(
    private readonly target: Pick<Window, 'addEventListener' | 'removeEventListener'> | null = typeof window === 'undefined' ? null : window,
    storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage,
  ) {
    this.keyboard = new KeyboardController(new KeyMapStore(storage).load());
    this.target?.addEventListener('keydown', this.onDown as EventListener);
    this.target?.addEventListener('keyup', this.onUp as EventListener);
  }

  get power(): number { return Math.max(this.keyboard.power, this.gamepad.power); }

  setKeyMap(map: KeyMap, storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): void {
    this.keyboard.setKeyMap(new KeyMapStore(storage).save(map));
  }

  sample(attacking: boolean, dtMs: number): InputSample {
    this.attacking = attacking;
    const keyboard = this.keyboard.sample({ attacking, dtMs });
    const pad = typeof navigator === 'undefined' ? null : navigator.getGamepads?.()[0] ?? null;
    const gamepad = this.gamepad.sample(pad, { attacking, dtMs });
    return {
      move: Math.hypot(gamepad.move.x, gamepad.move.z) > 0 ? gamepad.move : keyboard.move,
      sprint: keyboard.sprint || gamepad.sprint,
      action: gamepad.action ?? keyboard.action,
      switchPlayer: keyboard.switchPlayer || gamepad.switchPlayer,
      power: Math.max(keyboard.power, gamepad.power),
    };
  }

  dispose(): void {
    this.target?.removeEventListener('keydown', this.onDown as EventListener);
    this.target?.removeEventListener('keyup', this.onUp as EventListener);
    this.keyboard.reset();
  }
}

export function sampleToCommand(sample: InputSample): PlayerCommand {
  return { move: sample.move, sprint: sample.sprint, action: sample.action };
}

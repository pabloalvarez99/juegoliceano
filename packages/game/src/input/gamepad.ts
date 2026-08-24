import type { InputContext, InputSample } from './types.js';
import { PowerMeter } from './power.js';
import { clamp, normalize } from '../util/math.js';

const DEADZONE = 0.18;

export class GamepadController {
  private readonly meter = new PowerMeter();
  private previous: boolean[] = [];

  get power(): number { return this.meter.charge; }

  sample(gamepad: Gamepad | null, context: InputContext): InputSample {
    if (!gamepad) return { move: { x: 0, z: 0 }, sprint: false, action: null, switchPlayer: false, power: 0 };
    const rawX = gamepad.axes[0] ?? 0;
    const rawZ = gamepad.axes[1] ?? 0;
    const move = Math.hypot(rawX, rawZ) < DEADZONE ? { x: 0, z: 0 } : normalize({ x: rawX, z: rawZ });
    const button = (index: number): boolean => gamepad.buttons[index]?.pressed ?? false;
    const released = (index: number): boolean => Boolean(this.previous[index]) && !button(index);

    const chargeButton = context.attacking
      ? button(0) ? ['pass', 0] as const
        : button(1) ? ['through', 1] as const
          : button(2) ? ['lob', 2] as const
            : button(3) ? ['shoot', 3] as const
              : null
      : null;
    if (chargeButton) this.meter.begin(chargeButton[0]);
    this.meter.update(context.dtMs);

    let action: InputSample['action'] = null;
    if (context.attacking && [0, 1, 2, 3].some(released)) action = this.meter.release();
    if (!context.attacking) {
      if (button(0) && !this.previous[0]) action = { kind: 'tackle', power: 0.55 };
      if (button(2) && !this.previous[2]) action = { kind: 'slide', power: 0.9 };
    }
    const switchPlayer = button(4) && !this.previous[4];
    this.previous = gamepad.buttons.map((entry) => entry.pressed);
    return {
      move: { x: clamp(move.x, -1, 1), z: clamp(move.z, -1, 1) },
      sprint: button(5), action, switchPlayer, power: this.meter.charge,
    };
  }
}

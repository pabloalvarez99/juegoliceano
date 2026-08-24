import type { PlayerCommand } from '@futbol/core';
import { clamp, normalize } from '../util/math.js';
import { DEFAULT_KEY_MAP, sanitizeKeyMap } from './keymap.js';
import { PowerMeter } from './power.js';
import type { ControlAction, InputContext, InputSample, KeyMap } from './types.js';

const ATTACK_ACTIONS: Partial<Record<ControlAction, 'pass' | 'through' | 'lob' | 'shoot'>> = {
  pass: 'pass', through: 'through', lob: 'lob', shoot: 'shoot',
};

export class KeyboardController {
  private readonly down = new Set<string>();
  private readonly meter = new PowerMeter();
  private queued: PlayerCommand['action'] = null;
  private switchQueued = false;
  private map: KeyMap;

  constructor(map: KeyMap = DEFAULT_KEY_MAP) {
    this.map = sanitizeKeyMap(map);
  }

  get power(): number { return this.meter.charge; }
  get keyMap(): KeyMap { return sanitizeKeyMap(this.map); }

  setKeyMap(map: KeyMap): void { this.map = sanitizeKeyMap(map); }

  keyDown(code: string, attacking = true): void {
    if (this.down.has(code)) return;
    this.down.add(code);
    const action = this.actionForCode(code, attacking);
    if (!action) return;
    if (action === 'switchPlayer') this.switchQueued = true;
    if (attacking) {
      const kind = ATTACK_ACTIONS[action];
      if (kind) this.meter.begin(kind);
    } else if (action === 'press' || action === 'tackle' || action === 'slide') {
      const kind = action === 'press' ? 'tackle' : action;
      this.queued = { kind, power: action === 'slide' ? 0.9 : 0.6 };
    }
  }

  keyUp(code: string, attacking = true): void {
    this.down.delete(code);
    const action = this.actionForCode(code, attacking);
    if (attacking && action && ATTACK_ACTIONS[action]) {
      const charged = this.meter.release();
      if (charged) this.queued = charged;
    }
  }

  sample(context: InputContext): InputSample {
    this.meter.update(context.dtMs);
    const x = Number(this.active('moveRight')) - Number(this.active('moveLeft'));
    // The broadcast camera sits on the negative-z touchline, so +z is the
    // direction that appears up on screen. Keep keyboard movement in that
    // camera-facing convention before handing it to PlayerCommand.move.
    const z = Number(this.active('moveUp')) - Number(this.active('moveDown'));
    const direction = normalize({ x, z });
    const sample: InputSample = {
      move: { x: clamp(direction.x, -1, 1), z: clamp(direction.z, -1, 1) },
      sprint: this.active('sprint'),
      action: this.queued,
      switchPlayer: this.switchQueued,
      power: this.meter.charge,
    };
    this.queued = null;
    this.switchQueued = false;
    return sample;
  }

  reset(): void {
    this.down.clear();
    this.meter.cancel();
    this.queued = null;
    this.switchQueued = false;
  }

  private active(action: ControlAction): boolean {
    return this.map[action].some((key) => this.down.has(key));
  }

  private actionForCode(code: string, attacking: boolean): ControlAction | null {
    const candidates: ControlAction[] = attacking
      ? ['pass', 'lob', 'shoot', 'through', 'sprint', 'switchPlayer']
      : ['press', 'tackle', 'slide', 'sprint', 'switchPlayer'];
    return candidates.find((action) => this.map[action].includes(code)) ?? null;
  }
}

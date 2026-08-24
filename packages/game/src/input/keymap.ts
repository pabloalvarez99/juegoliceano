import type { ControlAction, KeyMap } from './types.js';

export const DEFAULT_KEY_MAP: KeyMap = {
  moveUp: ['KeyW', 'ArrowUp'],
  moveDown: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  pass: ['KeyJ'],
  lob: ['KeyI'],
  shoot: ['KeyL'],
  through: ['KeyK'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  press: ['KeyJ'],
  tackle: ['KeyL'],
  slide: ['KeyI'],
  switchPlayer: ['KeyQ'],
};

export const CONTROL_ACTIONS = Object.keys(DEFAULT_KEY_MAP) as ControlAction[];

export function sanitizeKeyMap(value: unknown): KeyMap {
  const input = value && typeof value === 'object' ? value as Partial<KeyMap> : {};
  const result = {} as KeyMap;
  for (const action of CONTROL_ACTIONS) {
    const keys = input[action];
    result[action] = Array.isArray(keys) && keys.every((key) => typeof key === 'string')
      ? [...new Set(keys)]
      : [...DEFAULT_KEY_MAP[action]];
  }
  return result;
}

export class KeyMapStore {
  static readonly key = 'futbol-libre.controls.v1';

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null = null) {}

  load(): KeyMap {
    if (!this.storage) return sanitizeKeyMap(DEFAULT_KEY_MAP);
    try {
      return sanitizeKeyMap(JSON.parse(this.storage.getItem(KeyMapStore.key) ?? 'null'));
    } catch {
      return sanitizeKeyMap(DEFAULT_KEY_MAP);
    }
  }

  save(map: KeyMap): KeyMap {
    const safe = sanitizeKeyMap(map);
    this.storage?.setItem(KeyMapStore.key, JSON.stringify(safe));
    return safe;
  }
}

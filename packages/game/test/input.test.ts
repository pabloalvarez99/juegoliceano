import { describe, expect, it } from 'vitest';
import { KeyboardController } from '../src/input/keyboard.js';
import { sampleToCommand } from '../src/input/index.js';
import { PowerMeter } from '../src/input/power.js';

describe('keyboard mapping', () => {
  it('maps movement, sprint and a defensive action', () => {
    const keyboard = new KeyboardController();
    keyboard.keyDown('KeyW', false);
    keyboard.keyDown('ArrowRight', false);
    keyboard.keyDown('ShiftLeft', false);
    keyboard.keyDown('KeyL', false);
    const sample = keyboard.sample({ attacking: false, dtMs: 16 });
    expect(sample.move.x).toBeCloseTo(Math.SQRT1_2);
    expect(sample.move.z).toBeCloseTo(Math.SQRT1_2);
    expect(sample.sprint).toBe(true);
    expect(sample.action?.kind).toBe('tackle');
  });

  it('maps screen-up to the broadcast camera direction in PlayerCommand.move', () => {
    const keyboard = new KeyboardController();
    keyboard.keyDown('KeyW', false);

    const command = sampleToCommand(keyboard.sample({ attacking: false, dtMs: 16 }));

    expect(command.move).toEqual({ x: 0, z: 1 });
  });

  it('charges while held and executes when released', () => {
    const keyboard = new KeyboardController();
    keyboard.keyDown('KeyL', true);
    expect(keyboard.sample({ attacking: true, dtMs: 450 }).action).toBeNull();
    expect(keyboard.power).toBeGreaterThan(0.5);
    keyboard.keyUp('KeyL', true);
    const released = keyboard.sample({ attacking: true, dtMs: 0 });
    expect(released.action?.kind).toBe('shoot');
    expect(released.action?.power).toBeGreaterThan(0.5);
    expect(keyboard.power).toBe(0);
  });
});

describe('power meter', () => {
  it('clamps the charge and resets after execution', () => {
    const meter = new PowerMeter(1000);
    meter.begin('pass');
    meter.update(4000);
    expect(meter.charge).toBe(1);
    expect(meter.release()).toEqual({ kind: 'pass', power: 1 });
    expect(meter.charge).toBe(0);
  });
});

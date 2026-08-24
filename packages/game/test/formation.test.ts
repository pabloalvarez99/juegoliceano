import { describe, expect, it } from 'vitest';
import { FORMATIONS, FORMATION_NAMES, slotHome } from '../src/brain/formation.js';
import { HALF_LENGTH, HALF_WIDTH } from '@futbol/core';

describe('formation slots', () => {
  it.each(FORMATION_NAMES)('%s has eleven valid, ordered slots', (name) => {
    const formation = FORMATIONS[name];
    expect(formation.slots).toHaveLength(11);
    expect(formation.slots[0]?.role).toBe('GK');
    expect(new Set(formation.slots.map((slot) => slot.index)).size).toBe(11);
    for (const slot of formation.slots) {
      expect(slot.nx).toBeGreaterThanOrEqual(-1);
      expect(slot.nx).toBeLessThanOrEqual(1);
      expect(slot.nz).toBeGreaterThanOrEqual(-1);
      expect(slot.nz).toBeLessThanOrEqual(1);
      const point = slotHome(formation, slot, 'home');
      expect(Math.abs(point.x)).toBeLessThan(HALF_LENGTH);
      expect(Math.abs(point.z)).toBeLessThan(HALF_WIDTH);
    }
  });
});

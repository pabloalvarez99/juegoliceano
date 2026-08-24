import { describe, expect, it } from 'vitest';
import { CLUBS } from '../src/data/teams.js';

describe('fictional club data', () => {
  it('contains sixteen distinct eighteen-player squads', () => {
    expect(CLUBS).toHaveLength(16);
    expect(new Set(CLUBS.map((club) => club.name)).size).toBe(16);
    for (const club of CLUBS) {
      expect(club.players).toHaveLength(18);
      expect(new Set(club.players.map((player) => player.id)).size).toBe(18);
      expect(club.players[0]?.position).toBe('GK');
      for (const player of club.players) {
        for (const rating of Object.values(player.ratings)) {
          expect(rating).toBeGreaterThanOrEqual(18);
          expect(rating).toBeLessThanOrEqual(95);
        }
      }
    }
  });
});

import { describe, expect, it } from 'vitest';
import { createBrain } from '../src/brain/index.js';
import { CLUBS, createTeamSetup } from '../src/data/teams.js';
import { moveBall, testConfig, testSnapshot } from './helpers.js';

describe('team brain', () => {
  it('slides the whole block toward the ball', () => {
    const setup = createTeamSetup(CLUBS[0]!, 'home');
    const leftBrain = createBrain({ team: 'home', setup, difficulty: 'hard', seed: 1 });
    const rightBrain = createBrain({ team: 'home', setup, difficulty: 'hard', seed: 1 });
    const base = testSnapshot(setup.formation);
    const left = leftBrain.plan(moveBall(base, -18, -25, null));
    const right = rightBrain.plan(moveBall(base, 20, 25, null));
    expect(right.blockCenter.x).toBeGreaterThan(left.blockCenter.x + 5);
    expect(right.blockCenter.z).toBeGreaterThan(left.blockCenter.z + 5);
  });

  it('returns finite commands inside the command contract', () => {
    const config = testConfig();
    const brain = createBrain({ team: 'home', setup: config.home, difficulty: 'hard', seed: 2 });
    const snapshot = moveBall(testSnapshot(), 41, 13, 'home');
    const commands = brain.decide(snapshot, 'home', null);
    expect(commands.size).toBe(11);
    for (const command of commands.values()) {
      expect(Number.isFinite(command.move.x)).toBe(true);
      expect(Number.isFinite(command.move.z)).toBe(true);
      expect(Math.hypot(command.move.x, command.move.z)).toBeLessThanOrEqual(1.000001);
      if (command.action) {
        expect(command.action.power).toBeGreaterThanOrEqual(0);
        expect(command.action.power).toBeLessThanOrEqual(1);
        expect(Number.isFinite(command.action.aim?.x ?? 0)).toBe(true);
        expect(Number.isFinite(command.action.aim?.z ?? 0)).toBe(true);
      }
    }
  });

  it('steps the back line together for the offside trap', () => {
    const setup = createTeamSetup(CLUBS[0]!, 'home', '4-4-2');
    const brain = createBrain({ team: 'home', setup, difficulty: 'hard', tactics: { lineHeight: 0.9, offsideTrap: true }, seed: 3 });
    let snapshot = moveBall(testSnapshot('4-4-2'), 8, 0, 'away');
    snapshot = {
      ...snapshot,
      players: snapshot.players.map((player) => player.team === 'away'
        ? { ...player, pos: { ...player.pos, x: Math.max(player.pos.x, 2) } }
        : player),
    };
    const plan = brain.plan(snapshot);
    expect(plan.trapActive).toBe(true);
    const defenders = plan.players.filter((player) => player.slot.line === 1);
    expect(defenders).toHaveLength(4);
    const line = defenders[0]?.target.x ?? 0;
    for (const defender of defenders) expect(defender.target.x).toBeCloseTo(line, 5);
  });
});

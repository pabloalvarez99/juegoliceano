import { BALL_RADIUS, HALF_LENGTH, HALF_WIDTH } from '@futbol/core';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ChallengeResult } from '../src/actions';
import { MatchEngineImpl } from '../src/engine';
import { internals, makeConfig, reachOpenPlay, type EngineInternals } from './support';

const foul: ChallengeResult = {
  targetId: '',
  won: false,
  foul: true,
  fromBehind: true,
  late: true,
  reckless: false,
};

describe('referee', () => {
  let engine: MatchEngineImpl;
  let sim: EngineInternals;

  beforeEach(() => {
    engine = new MatchEngineImpl(makeConfig(60_000, 9));
    reachOpenPlay(engine);
    sim = internals(engine);
    sim.events = [];
  });

  it('awards a goal only after the whole ball crosses the line', () => {
    sim.ball.lastTouchId = 'home-9';
    sim.ball.lastTouchTeam = 'home';
    sim.ball.pos = { x: HALF_LENGTH + BALL_RADIUS + 0.01, y: BALL_RADIUS, z: 0 };
    engine.step(new Map());
    expect(engine.snapshot().score).toEqual({ home: 1, away: 0 });
    expect(engine.snapshot().events.some((event) => event.t === 'goal')).toBe(true);
    expect(engine.snapshot().phase).toBe('goal-celebration');
  });

  it('rejects a ghost goal while any part of the ball overlaps the line', () => {
    sim.ball.lastTouchId = 'home-9';
    sim.ball.lastTouchTeam = 'home';
    sim.ball.pos = { x: HALF_LENGTH + BALL_RADIUS - 0.001, y: BALL_RADIUS, z: 0 };
    sim.ball.vel = { x: 0, y: 0, z: 0 };
    engine.step(new Map());
    expect(engine.snapshot().score).toEqual({ home: 0, away: 0 });
    expect(engine.snapshot().phase).toBe('open-play');
  });

  it('rejects a ball that crossed the line outside the inner goal frame', () => {
    sim.ball.lastTouchTeam = 'home';
    sim.ball.pos = { x: HALF_LENGTH + BALL_RADIUS + 0.01, y: BALL_RADIUS, z: 3.6 };
    sim.ball.vel = { x: 0, y: 0, z: 0 };
    engine.step(new Map());
    expect(engine.snapshot().score).toEqual({ home: 0, away: 0 });
    expect(engine.snapshot().phase).toBe('goal-kick');
  });

  it('calls offside only when the flagged receiver participates', () => {
    const passer = sim.players.find((p) => p.id === 'home-10');
    const receiver = sim.players.find((p) => p.id === 'home-9');
    if (!passer || !receiver) throw new Error('Missing test players');
    for (const p of sim.players) {
      p.pos = p.team === 'away' ? { x: 0, z: p.slot * 2 - 10 } : { x: -20, z: p.slot * 2 - 10 };
    }
    sim.players.find((p) => p.id === 'away-0')!.pos.x = 50;
    sim.players.find((p) => p.id === 'away-1')!.pos.x = 30;
    passer.pos = { x: 10, z: 0 };
    receiver.pos = { x: 40, z: 0 };
    sim.ball.pos = { x: 10, y: BALL_RADIUS, z: 0 };
    sim.ball.restartImmunity = false;
    engine.onDeliberateKick(passer);
    sim.ball.pos = { x: 40, y: BALL_RADIUS, z: 0 };
    sim.ball.vel = { x: 0, y: 0, z: 0 };
    sim.ball.ownerId = null;
    sim.ball.controlLock = 0;
    engine.step(new Map());
    expect(engine.snapshot().events).toContainEqual({ t: 'offside', playerId: receiver.id });
    expect(engine.snapshot().phase).toBe('free-kick');
  });

  it('never calls offside directly from a throw-in', () => {
    const passer = sim.players.find((p) => p.id === 'home-10');
    const receiver = sim.players.find((p) => p.id === 'home-9');
    if (!passer || !receiver) throw new Error('Missing test players');
    for (const p of sim.players) p.pos = { x: p.team === 'home' ? -20 : 0, z: p.slot * 2 - 10 };
    passer.pos = { x: 10, z: 0 };
    receiver.pos = { x: 40, z: 0 };
    sim.ball.pos = { x: 10, y: BALL_RADIUS, z: 0 };
    sim.ball.restartImmunity = true;
    engine.onDeliberateKick(passer);
    sim.ball.pos = { x: 40, y: BALL_RADIUS, z: 0 };
    sim.ball.vel = { x: 0, y: 0, z: 0 };
    sim.ball.ownerId = null;
    sim.ball.controlLock = 0;
    engine.step(new Map());
    expect(engine.snapshot().events.some((event) => event.t === 'offside')).toBe(false);
    expect(engine.snapshot().phase).toBe('open-play');
  });

  it('chooses corner or goal kick from the last touch', () => {
    sim.ball.lastTouchTeam = 'away';
    sim.ball.pos = { x: HALF_LENGTH + BALL_RADIUS + 0.01, y: 3, z: 12 };
    engine.step(new Map());
    expect(engine.snapshot().phase).toBe('corner');
    expect(engine.snapshot().restart?.team).toBe('home');

    const second = new MatchEngineImpl(makeConfig(60_000, 10));
    reachOpenPlay(second);
    const secondSim = internals(second);
    secondSim.ball.lastTouchTeam = 'home';
    secondSim.ball.pos = { x: HALF_LENGTH + BALL_RADIUS + 0.01, y: 3, z: 12 };
    second.step(new Map());
    expect(second.snapshot().phase).toBe('goal-kick');
    expect(second.snapshot().restart?.team).toBe('away');
  });

  it('awards a penalty for a defending foul inside the area', () => {
    const offender = sim.players.find((p) => p.id === 'away-2');
    const victim = sim.players.find((p) => p.id === 'home-9');
    if (!offender || !victim) throw new Error('Missing test players');
    offender.pos = { x: 44, z: 2 };
    victim.pos = { x: 44, z: 2 };
    sim.ball.ownerId = null;
    sim.handleFoul(offender, { ...foul, targetId: victim.id });
    expect(engine.snapshot().phase).toBe('penalty');
    expect(engine.snapshot().restart?.team).toBe('home');
    expect(engine.snapshot().restart?.spot.x).toBeGreaterThan(0);
  });

  it('turns a second yellow into a red and removes the player', () => {
    const player = sim.players.find((p) => p.id === 'away-4');
    if (!player) throw new Error('Missing test player');
    sim.applyCard(player, 'yellow');
    sim.applyCard(player, 'yellow');
    expect(player.cards).toBe(2);
    expect(player.onPitch).toBe(false);
    expect(engine.snapshot().events).toContainEqual({ t: 'card', playerId: player.id, color: 'red' });
  });

  it('plays advantage while the fouled team keeps a favourable attack', () => {
    const offender = sim.players.find((p) => p.id === 'away-5');
    const victim = sim.players.find((p) => p.id === 'home-8');
    if (!offender || !victim) throw new Error('Missing test players');
    victim.pos = { x: 20, z: 0 };
    offender.pos = { x: 20, z: 0 };
    sim.ball.ownerId = victim.id;
    sim.ball.pos = { x: 20, y: BALL_RADIUS, z: 0 };
    sim.handleFoul(offender, { ...foul, targetId: victim.id });
    expect(engine.snapshot().phase).toBe('open-play');
    expect(sim.pendingFoul?.advantage).toBeGreaterThan(0);
  });

  it('keeps restart participants within the playable world', () => {
    sim.startRestart('corner', 'home', { x: HALF_LENGTH, z: HALF_WIDTH });
    engine.step(new Map());
    for (const p of engine.snapshot().players.filter((player) => player.onPitch)) {
      expect(Math.abs(p.pos.x)).toBeLessThanOrEqual(HALF_LENGTH + 3);
      expect(Math.abs(p.pos.z)).toBeLessThanOrEqual(HALF_WIDTH + 3);
    }
  });
});

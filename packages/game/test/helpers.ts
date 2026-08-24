import type { MatchConfig, MatchSnapshot, PlayerState, TeamId } from '@futbol/core';
import { CLUBS, createTeamSetup } from '../src/data/teams.js';
import { createStubEngine } from '../src/dev/stubEngine.js';

export function testConfig(formation = CLUBS[0]!.formation): MatchConfig {
  const home = createTeamSetup(CLUBS[0]!, 'home', formation);
  const away = createTeamSetup(CLUBS[1]!, 'away');
  return { home, away, halfLengthMs: 300_000, seed: 23 };
}

export function testSnapshot(formation = CLUBS[0]!.formation): MatchSnapshot {
  return createStubEngine(testConfig(formation)).snapshot();
}

export function moveBall(snapshot: MatchSnapshot, x: number, z = 0, possession: TeamId | null = 'away'): MatchSnapshot {
  const owner = snapshot.players.find((player) => player.team === possession && player.shirt !== 1) ?? null;
  const players: PlayerState[] = snapshot.players.map((player) => ({
    ...player,
    hasBall: player.id === owner?.id,
  }));
  return {
    ...snapshot,
    clockMs: snapshot.clockMs + 1000,
    phase: 'open-play',
    players,
    possession,
    ball: { ...snapshot.ball, pos: { x, y: 0.11, z }, ownerId: owner?.id ?? null },
  };
}

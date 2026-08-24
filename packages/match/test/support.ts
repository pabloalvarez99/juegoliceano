import type { MatchConfig, PlayerDef, Position, TeamId, TeamSetup } from '@futbol/core';
import type { MatchEngineImpl } from '../src/engine';
import type { BallSim, PendingFoul, PlayerSim, RestartSim } from '../src/types';
import type { ChallengeResult } from '../src/actions';
import type { MatchEvent, MatchPhase, Vec2 } from '@futbol/core';

const positions: Position[] = ['GK', 'RB', 'CB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'ST', 'LW'];

function team(id: TeamId, prefix: string): TeamSetup {
  const players: PlayerDef[] = positions.map((position, index) => ({
    id: `${prefix}-${index}`,
    shirt: index + 1,
    name: `${prefix.toUpperCase()} ${index + 1}`,
    position,
    ratings: {
      pace: 70 + index % 8,
      accel: 68 + index % 9,
      stamina: 72,
      strength: 65 + index % 12,
      passing: 70 + index % 10,
      shooting: 66 + index % 14,
      dribbling: 69 + index % 11,
      defending: 64 + index % 15,
      heading: 67 + index % 12,
      keeping: position === 'GK' ? 82 : 10,
    },
  }));
  return {
    id,
    name: `${prefix} Athletic`,
    shortName: prefix.toUpperCase(),
    colors: { primary: '#2040a0', secondary: '#ffffff', keeper: '#20a050' },
    formation: '4-3-3',
    players,
  };
}

export function makeConfig(halfLengthMs = 5 * 60 * 1000, seed = 0x12345678): MatchConfig {
  return { home: team('home', 'home'), away: team('away', 'away'), halfLengthMs, seed };
}

export interface EngineInternals {
  ball: BallSim;
  players: PlayerSim[];
  events: MatchEvent[];
  phase: MatchPhase;
  restartState: RestartSim | null;
  pendingFoul: PendingFoul | null;
  handleFoul(offender: PlayerSim, result: ChallengeResult): void;
  applyCard(player: PlayerSim, color: PendingFoul['card']): void;
  startRestart(phase: MatchPhase, team: TeamId, spot: Vec2): void;
}

export const internals = (engine: MatchEngineImpl): EngineInternals =>
  engine as unknown as EngineInternals;

export function reachOpenPlay(engine: MatchEngineImpl): void {
  for (let i = 0; i < 600 && engine.snapshot().phase !== 'open-play'; i++) engine.step(new Map());
  if (engine.snapshot().phase !== 'open-play') throw new Error('Match failed to reach open play');
}

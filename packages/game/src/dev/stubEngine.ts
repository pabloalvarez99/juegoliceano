import {
  DT,
  DEFAULT_HALF_MS,
  HALF_LENGTH,
  HALF_WIDTH,
  type CommandMap,
  type MatchConfig,
  type MatchEngine,
  type MatchEvent,
  type MatchSnapshot,
  type PlayerState,
  type Renderer,
  type TeamId,
} from '@futbol/core';
import { getFormation } from '../brain/formation.js';
import { clamp, createRng } from '../util/math.js';
import { slotToWorld } from '../util/pitch.js';

function playersFor(config: MatchConfig): PlayerState[] {
  const output: PlayerState[] = [];
  for (const setup of [config.home, config.away]) {
    const formation = getFormation(setup.formation);
    for (let index = 0; index < 11; index++) {
      const def = setup.players[index];
      const slot = formation.slots[index];
      if (!def || !slot) continue;
      output.push({
        id: def.id, team: setup.id, shirt: def.shirt,
        pos: slotToWorld(slot.nx, slot.nz, setup.id), vel: { x: 0, z: 0 },
        facing: setup.id === 'home' ? 0 : Math.PI, stamina: 1,
        anim: 'idle', animPhase: 0, hasBall: false, onPitch: true, cards: 0,
      });
    }
  }
  return output;
}

function initialSnapshot(config: MatchConfig): MatchSnapshot {
  const players = playersFor(config);
  const owner = players.find((player) => player.team === 'home' && player.shirt === 9) ?? players[9] ?? null;
  if (owner) owner.hasBall = true;
  return {
    tick: 0, clockMs: 0, period: 1, phase: 'open-play', score: { home: 0, away: 0 },
    players,
    ball: {
      pos: { x: owner?.pos.x ?? 0, y: 0.11, z: owner?.pos.z ?? 0 },
      vel: { x: 0, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 },
      ownerId: owner?.id ?? null, lastTouchId: owner?.id ?? null,
    },
    restart: null, possession: owner?.team ?? null, events: [],
  };
}

class StubEngine implements MatchEngine {
  config: MatchConfig;
  private state: MatchSnapshot;
  private rng: () => number;

  constructor(config: MatchConfig) {
    this.config = config;
    this.state = initialSnapshot(config);
    this.rng = createRng(config.seed);
  }

  reset(config: MatchConfig): void {
    this.config = config;
    this.state = initialSnapshot(config);
    this.rng = createRng(config.seed);
  }

  snapshot(): MatchSnapshot { return this.state; }

  step(commands: CommandMap): MatchSnapshot {
    if (this.state.phase === 'full-time') return this.state;
    const tick = this.state.tick + 1;
    const clockMs = this.state.clockMs + DT * 1000;
    const halfMs = Math.max(1000, this.config.halfLengthMs || DEFAULT_HALF_MS);
    const period: 1 | 2 = clockMs < halfMs ? 1 : 2;
    const phase: MatchSnapshot['phase'] = clockMs >= halfMs * 2 ? 'full-time' : 'open-play';
    const players: PlayerState[] = this.state.players.map((player, index): PlayerState => {
      const command = commands.get(player.id);
      const formation = getFormation(player.team === 'home' ? this.config.home.formation : this.config.away.formation);
      const slot = formation.slots[index % 11];
      const home = slot ? slotToWorld(slot.nx, slot.nz, player.team) : player.pos;
      const orbit = {
        x: Math.cos(tick * 0.006 + index) * 0.7,
        z: Math.sin(tick * 0.005 + index * 1.3) * 0.7,
      };
      const desired = command?.move ?? { x: (home.x + orbit.x - player.pos.x) * 0.08, z: (home.z + orbit.z - player.pos.z) * 0.08 };
      const speed = command?.sprint ? 7.4 : 5.1;
      const vel = { x: clamp(desired.x, -1, 1) * speed, z: clamp(desired.z, -1, 1) * speed };
      return {
        ...player,
        pos: {
          x: clamp(player.pos.x + vel.x * DT, -HALF_LENGTH + 0.5, HALF_LENGTH - 0.5),
          z: clamp(player.pos.z + vel.z * DT, -HALF_WIDTH + 0.5, HALF_WIDTH - 0.5),
        },
        vel,
        facing: Math.atan2(vel.z, vel.x),
        stamina: clamp(player.stamina - (command?.sprint ? 0.00008 : -0.00002), 0.2, 1),
        anim: Math.hypot(vel.x, vel.z) > 6 ? 'sprint' : 'run',
        animPhase: (player.animPhase + DT * 2) % 1,
        hasBall: false,
      };
    });

    const ownerIndex = Math.floor(tick / 240) % Math.max(1, players.length);
    const owner = players[ownerIndex] ?? null;
    if (owner) owner.hasBall = true;
    const previousBall = this.state.ball;
    const ballPos = owner
      ? { x: owner.pos.x + (owner.team === 'home' ? 0.55 : -0.55), y: 0.11, z: owner.pos.z }
      : {
          x: Math.sin(tick * 0.009) * (HALF_LENGTH - 8),
          y: 0.11 + Math.abs(Math.sin(tick * 0.025)) * 0.4,
          z: Math.cos(tick * 0.007) * (HALF_WIDTH - 5),
        };
    const events: MatchEvent[] = [];
    const score = { ...this.state.score };
    if (tick > 0 && tick % 3600 === 0 && owner) {
      score[owner.team]++;
      events.push({ t: 'goal', team: owner.team, scorerId: owner.id, assistId: null });
      void this.rng();
    }
    if (phase === 'full-time') events.push({ t: 'full-time' });

    this.state = {
      tick, clockMs, period, phase, score, players,
      ball: {
        pos: ballPos,
        vel: {
          x: (ballPos.x - previousBall.pos.x) / DT,
          y: (ballPos.y - previousBall.pos.y) / DT,
          z: (ballPos.z - previousBall.pos.z) / DT,
        },
        spin: { x: 0, y: tick * 0.01, z: 0 },
        ownerId: owner?.id ?? null,
        lastTouchId: owner?.id ?? previousBall.lastTouchId,
      },
      restart: null, possession: owner?.team ?? null, events,
    };
    return this.state;
  }
}

export function createStubEngine(config: MatchConfig): MatchEngine {
  return new StubEngine(config);
}

export function createStubRenderer(): Renderer {
  return {
    async mount(): Promise<void> {},
    render(): void {},
    setCamera(): void {},
    setControlledPlayer(): void {},
    resize(): void {},
    dispose(): void {},
  };
}

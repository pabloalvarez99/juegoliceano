// Stand-in engine and renderer so crews B and C can work before the real
// match engine exists. Owned by crew B (see contract section 4).
//
// createStubEngine does NOT simulate football. It parks the 22 players in
// their formation slots, drifts them around those slots, walks the ball along
// a continuous path over the pitch, hands possession around every few seconds,
// runs the clock and scores now and then. Everything is a pure function of
// config.seed plus the tick counter, so two runs fed the same commands produce
// byte-identical snapshots.

import {
  DT,
  HALF_LENGTH,
  HALF_WIDTH,
  BALL_RADIUS,
} from './index.js';
import type {
  BallState,
  CameraMode,
  CommandMap,
  FormationName,
  MatchConfig,
  MatchEngine,
  MatchEvent,
  MatchPhase,
  MatchSnapshot,
  PlayerAnim,
  PlayerDef,
  PlayerId,
  PlayerState,
  Renderer,
  TeamId,
  TeamSetup,
  Vec2,
} from './index.js';

/** Formation slots for a team attacking +x: [fraction of half length, z metres]. */
const FORMATIONS: Record<FormationName, readonly (readonly [number, number])[]> = {
  '4-4-2': [
    [-0.94, 0],
    [-0.60, -20], [-0.68, -7], [-0.68, 7], [-0.60, 20],
    [-0.22, -24], [-0.28, -8], [-0.28, 8], [-0.22, 24],
    [0.06, -7], [0.06, 7],
  ],
  '4-3-3': [
    [-0.94, 0],
    [-0.60, -20], [-0.68, -7], [-0.68, 7], [-0.60, 20],
    [-0.30, -12], [-0.36, 0], [-0.30, 12],
    [0.05, -22], [0.12, 0], [0.05, 22],
  ],
  '4-2-3-1': [
    [-0.94, 0],
    [-0.60, -20], [-0.68, -7], [-0.68, 7], [-0.60, 20],
    [-0.40, -8], [-0.40, 8],
    [-0.10, -20], [-0.12, 0], [-0.10, 20],
    [0.12, 0],
  ],
  '3-5-2': [
    [-0.94, 0],
    [-0.66, -12], [-0.70, 0], [-0.66, 12],
    [-0.18, -26], [-0.34, -9], [-0.38, 0], [-0.34, 9], [-0.18, 26],
    [0.06, -7], [0.06, 7],
  ],
  '5-3-2': [
    [-0.94, 0],
    [-0.52, -24], [-0.70, -11], [-0.74, 0], [-0.70, 11], [-0.52, 24],
    [-0.30, -10], [-0.34, 0], [-0.30, 10],
    [0.06, -7], [0.06, 7],
  ],
};

const GOAL_EVERY_MS = 35_000;
const POSSESSION_EVERY_MS = 2_600;
const CELEBRATION_MS = 4_000;
const ACTION_ANIM_MS = 420;
const NUDGE_LIMIT = 6;

/** Deterministic 32 bit PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

interface StubPlayer {
  def: PlayerDef;
  team: TeamId;
  index: number;
  slot: Vec2;
  /** Per player drift parameters, fixed at reset from the seed. */
  orbitRadius: number;
  orbitSpeed: number;
  orbitPhase: number;
  /** Accumulated response to move commands, decays back to zero. */
  nudge: Vec2;
  actionAnim: PlayerAnim | null;
  actionMsLeft: number;
  animPhase: number;
  prev: Vec2;
  state: PlayerState;
}

function slotFor(team: TeamId, formation: FormationName, index: number): Vec2 {
  const slots = FORMATIONS[formation];
  const raw = slots[Math.min(index, slots.length - 1)] ?? ([-0.5, 0] as const);
  const x = raw[0] * HALF_LENGTH;
  const z = raw[1];
  // Away attacks -x, so its formation is the mirror image of the home one.
  return team === 'home' ? { x, z } : { x: -x, z: -z };
}

function animFor(speed: number): PlayerAnim {
  if (speed < 0.25) return 'idle';
  if (speed < 2.2) return 'walk';
  if (speed < 5.2) return 'run';
  return 'sprint';
}

class StubEngine implements MatchEngine {
  private cfg!: MatchConfig;
  private players: StubPlayer[] = [];
  private tick = 0;
  private clockMs = 0;
  private period: 1 | 2 = 1;
  private phase: MatchPhase = 'kickoff';
  private score = { home: 0, away: 0 };
  private ball!: BallState;
  private possession: TeamId | null = 'home';
  private ownerIndex = 0;
  private lastPossessionMs = 0;
  private lastGoalMs = 0;
  private celebrationMsLeft = 0;
  private finished = false;
  private snap!: MatchSnapshot;

  constructor(config: MatchConfig) {
    this.reset(config);
  }

  get config(): MatchConfig {
    return this.cfg;
  }

  reset(config: MatchConfig): void {
    this.cfg = config;
    const rnd = mulberry32(config.seed);
    this.players = [];
    for (const setup of [config.home, config.away] as const) {
      const starters = setup.players.slice(0, 11);
      starters.forEach((def, index) => {
        const slot = slotFor(setup.id, setup.formation, index);
        const player: StubPlayer = {
          def,
          team: setup.id,
          index,
          slot,
          orbitRadius: 0.8 + rnd() * 2.4,
          orbitSpeed: 0.25 + rnd() * 0.5,
          orbitPhase: rnd() * Math.PI * 2,
          nudge: { x: 0, z: 0 },
          actionAnim: null,
          actionMsLeft: 0,
          animPhase: rnd(),
          prev: { x: slot.x, z: slot.z },
          state: {
            id: def.id,
            team: setup.id,
            shirt: def.shirt,
            pos: { x: slot.x, z: slot.z },
            vel: { x: 0, z: 0 },
            facing: setup.id === 'home' ? 0 : Math.PI,
            stamina: 1,
            anim: 'idle',
            animPhase: 0,
            hasBall: false,
            onPitch: true,
            cards: 0,
          },
        };
        this.players.push(player);
      });
    }
    this.tick = 0;
    this.clockMs = 0;
    this.period = 1;
    this.phase = 'kickoff';
    this.score = { home: 0, away: 0 };
    this.possession = 'home';
    this.ownerIndex = Math.min(9, this.players.length - 1);
    this.lastPossessionMs = 0;
    this.lastGoalMs = 0;
    this.celebrationMsLeft = 0;
    this.finished = false;
    this.ball = {
      pos: { x: 0, y: BALL_RADIUS, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      spin: { x: 0, y: 0, z: 0 },
      ownerId: null,
      lastTouchId: null,
    };
    this.snap = this.buildSnapshot([{ t: 'kickoff', team: 'home' }]);
  }

  snapshot(): MatchSnapshot {
    return this.snap;
  }

  step(commands: CommandMap): MatchSnapshot {
    const events: MatchEvent[] = [];
    this.tick += 1;
    const running = this.phase !== 'goal-celebration' && !this.finished;
    if (running) this.clockMs += DT * 1000;

    this.advanceClockPhases(events);
    this.applyCommands(commands);
    this.moveBall();
    this.movePlayers();
    this.handlePossession(events);
    if (running) this.handleGoal(events);

    if (this.celebrationMsLeft > 0) {
      this.celebrationMsLeft -= DT * 1000;
      if (this.celebrationMsLeft <= 0) {
        this.celebrationMsLeft = 0;
        this.phase = 'kickoff';
        const team: TeamId = this.possession === 'home' ? 'away' : 'home';
        this.possession = team;
        events.push({ t: 'kickoff', team });
      }
    } else if (this.phase === 'kickoff' && !this.finished) {
      this.phase = 'open-play';
    }

    this.snap = this.buildSnapshot(events);
    return this.snap;
  }

  private advanceClockPhases(events: MatchEvent[]): void {
    if (this.finished) return;
    if (this.clockMs < this.cfg.halfLengthMs) return;
    if (this.period === 1) {
      this.period = 2;
      this.clockMs = 0;
      this.lastGoalMs = 0;
      this.phase = 'kickoff';
      this.possession = 'away';
      events.push({ t: 'half-time' });
    } else {
      this.finished = true;
      this.phase = 'full-time';
      events.push({ t: 'full-time' });
    }
  }

  /** Commands never drive real football here; they only give crew C feedback. */
  private applyCommands(commands: CommandMap): void {
    for (const player of this.players) {
      const cmd = commands.get(player.def.id);
      const decay = Math.pow(0.6, DT);
      player.nudge.x *= decay;
      player.nudge.z *= decay;
      if (player.actionMsLeft > 0) {
        player.actionMsLeft -= DT * 1000;
        if (player.actionMsLeft <= 0) {
          player.actionMsLeft = 0;
          player.actionAnim = null;
        }
      }
      if (!cmd) continue;
      const speed = cmd.sprint ? 9 : 5;
      player.nudge.x = clamp(player.nudge.x + cmd.move.x * speed * DT, -NUDGE_LIMIT, NUDGE_LIMIT);
      player.nudge.z = clamp(player.nudge.z + cmd.move.z * speed * DT, -NUDGE_LIMIT, NUDGE_LIMIT);
      if (cmd.action && player.actionMsLeft <= 0) {
        player.actionAnim = actionAnimFor(cmd.action.kind);
        player.actionMsLeft = ACTION_ANIM_MS;
        if (player.index === this.ownerIndexWithin(player.team)) {
          this.lastPossessionMs = this.clockMs - POSSESSION_EVERY_MS;
        }
      }
    }
  }

  private ownerIndexWithin(team: TeamId): number {
    const owner = this.players[this.ownerIndex];
    return owner && owner.team === team ? owner.index : -1;
  }

  /**
   * The ball walks a closed Lissajous loop over the pitch, so it always keeps
   * moving, always stays in bounds and never needs collision handling.
   */
  private moveBall(): void {
    const t = this.tick * DT;
    const prevX = this.ball.pos.x;
    const prevZ = this.ball.pos.z;
    const x = Math.sin(t * 0.21) * (HALF_LENGTH - 8) * 0.9
      + Math.sin(t * 0.53 + 1.1) * 6;
    const z = Math.sin(t * 0.33 + 0.7) * (HALF_WIDTH - 6) * 0.8
      + Math.cos(t * 0.71) * 4;
    const y = BALL_RADIUS + Math.abs(Math.sin(t * 1.7)) * 1.4;
    this.ball = {
      pos: { x, y, z },
      vel: { x: (x - prevX) / DT, y: 0, z: (z - prevZ) / DT },
      spin: { x: 0, y: Math.sin(t * 0.4) * 6, z: 0 },
      ownerId: this.ball.ownerId,
      lastTouchId: this.ball.lastTouchId,
    };
  }

  private movePlayers(): void {
    const t = this.tick * DT;
    const ball = this.ball.pos;
    for (const player of this.players) {
      // The block slides with the ball, the way a real defensive line does.
      const shiftX = ball.x * 0.32;
      const shiftZ = ball.z * 0.24;
      const angle = player.orbitPhase + t * player.orbitSpeed * Math.PI * 2;
      const x = clamp(
        player.slot.x + shiftX + Math.cos(angle) * player.orbitRadius + player.nudge.x,
        -HALF_LENGTH + 1,
        HALF_LENGTH - 1,
      );
      const z = clamp(
        player.slot.z + shiftZ + Math.sin(angle) * player.orbitRadius * 0.7 + player.nudge.z,
        -HALF_WIDTH + 1,
        HALF_WIDTH - 1,
      );
      const vx = (x - player.prev.x) / DT;
      const vz = (z - player.prev.z) / DT;
      const speed = Math.hypot(vx, vz);
      player.prev = { x, z };
      player.animPhase = (player.animPhase + speed * DT * 0.55) % 1;
      const hasBall = this.players[this.ownerIndex] === player;
      const facing = hasBall
        ? Math.atan2(vz, vx)
        : Math.atan2(ball.z - z, ball.x - x);
      player.state = {
        id: player.def.id,
        team: player.team,
        shirt: player.def.shirt,
        pos: { x, z },
        vel: { x: vx, z: vz },
        facing,
        stamina: clamp(1 - (this.clockMs / Math.max(1, this.cfg.halfLengthMs)) * 0.4, 0, 1),
        anim: player.actionAnim ?? animFor(speed),
        animPhase: player.animPhase,
        hasBall,
        onPitch: true,
        cards: 0,
      };
    }
  }

  private handlePossession(events: MatchEvent[]): void {
    if (this.clockMs - this.lastPossessionMs < POSSESSION_EVERY_MS) return;
    this.lastPossessionMs = this.clockMs;
    const from = this.players[this.ownerIndex];
    // Whoever stands closest to the ball picks it up.
    let best = this.ownerIndex;
    let bestDist = Infinity;
    this.players.forEach((p, i) => {
      if (i === this.ownerIndex) return;
      const d = Math.hypot(p.state.pos.x - this.ball.pos.x, p.state.pos.z - this.ball.pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    this.ownerIndex = best;
    const to = this.players[best];
    if (!to) return;
    this.possession = to.team;
    this.ball = { ...this.ball, ownerId: to.def.id, lastTouchId: to.def.id };
    if (from) {
      events.push({
        t: 'pass',
        fromId: from.def.id,
        toId: to.def.id,
        complete: from.team === to.team,
      });
    }
  }

  private handleGoal(events: MatchEvent[]): void {
    if (this.clockMs - this.lastGoalMs < GOAL_EVERY_MS) return;
    const scorer = this.players[this.ownerIndex];
    if (!scorer) return;
    this.lastGoalMs = this.clockMs;
    this.score = {
      home: this.score.home + (scorer.team === 'home' ? 1 : 0),
      away: this.score.away + (scorer.team === 'away' ? 1 : 0),
    };
    this.phase = 'goal-celebration';
    this.celebrationMsLeft = CELEBRATION_MS;
    this.possession = scorer.team;
    events.push({ t: 'shot', playerId: scorer.def.id, onTarget: true });
    events.push({
      t: 'goal',
      team: scorer.team,
      scorerId: scorer.def.id,
      assistId: null,
    });
  }

  private buildSnapshot(events: MatchEvent[]): MatchSnapshot {
    return {
      tick: this.tick,
      clockMs: this.clockMs,
      period: this.period,
      phase: this.phase,
      score: { ...this.score },
      players: this.players.map((p) => p.state),
      ball: {
        pos: { ...this.ball.pos },
        vel: { ...this.ball.vel },
        spin: { ...this.ball.spin },
        ownerId: this.ball.ownerId,
        lastTouchId: this.ball.lastTouchId,
      },
      restart: this.phase === 'kickoff'
        ? {
          phase: 'kickoff',
          team: this.possession ?? 'home',
          spot: { x: 0, z: 0 },
          takerId: this.players[this.ownerIndex]?.def.id ?? null,
          readyInMs: Math.max(0, this.celebrationMsLeft),
        }
        : null,
      possession: this.possession,
      events,
    };
  }
}

function actionAnimFor(kind: string): PlayerAnim {
  switch (kind) {
    case 'shoot': return 'shoot';
    case 'tackle': return 'tackle';
    case 'slide': return 'slide';
    case 'keeper-rush': return 'dive';
    case 'shield': return 'idle';
    default: return 'pass';
  }
}

export function createStubEngine(config: MatchConfig): MatchEngine {
  return new StubEngine(config);
}

/** A Renderer that draws nothing, so crew C can boot the shell without crew B. */
export function createStubRenderer(): Renderer {
  const state: {
    host: HTMLElement | null;
    camera: CameraMode;
    controlled: PlayerId | null;
  } = { host: null, camera: 'broadcast', controlled: null };
  return {
    async mount(el: HTMLElement): Promise<void> {
      state.host = el;
    },
    render(): void {
      // Intentionally blank: the stub renderer never draws.
    },
    setCamera(mode: CameraMode): void {
      state.camera = mode;
    },
    setControlledPlayer(id: PlayerId | null): void {
      state.controlled = id;
    },
    resize(): void {
      // Nothing to resize.
    },
    dispose(): void {
      state.host = null;
      state.camera = 'broadcast';
      state.controlled = null;
    },
  };
}

/** Convenience for harnesses: a pair of fictional teams to feed the stub. */
export function createStubTeams(): { home: TeamSetup; away: TeamSetup } {
  return {
    home: makeTeam('home', 'Club Ribera', 'RIB', {
      primary: '#1e5fd8', secondary: '#ffffff', keeper: '#22c55e',
    }, '4-4-2', 1),
    away: makeTeam('away', 'Atlético Faro', 'FAR', {
      primary: '#d81e2f', secondary: '#1a1a1a', keeper: '#eab308',
    }, '4-3-3', 100),
  };
}

const FIRST_NAMES = [
  'Nico', 'Álvaro', 'Iker', 'Bruno', 'Rubén', 'Marc', 'Aitor', 'Diego',
  'Pau', 'Hugo', 'Íñigo',
];
const LAST_NAMES = [
  'Ferrer', 'Salas', 'Ledesma', 'Cabral', 'Otero', 'Mena', 'Vidal', 'Rojas',
  'Prieto', 'Alonso', 'Cuesta',
];
const SHAPE: readonly PlayerDef['position'][] = [
  'GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'ST', 'ST',
];

function makeTeam(
  id: TeamId,
  name: string,
  shortName: string,
  colors: TeamSetup['colors'],
  formation: FormationName,
  seed: number,
): TeamSetup {
  const rnd = mulberry32(seed);
  const players: PlayerDef[] = [];
  for (let i = 0; i < 11; i += 1) {
    const rating = (): number => Math.round(55 + rnd() * 40);
    players.push({
      id: `${id}-${i + 1}`,
      shirt: i + 1,
      name: `${FIRST_NAMES[i] ?? 'Jugador'} ${LAST_NAMES[(i + seed) % LAST_NAMES.length] ?? 'Anónimo'}`,
      position: SHAPE[i] ?? 'CM',
      ratings: {
        pace: rating(), accel: rating(), stamina: rating(), strength: rating(),
        passing: rating(), shooting: rating(), dribbling: rating(),
        defending: rating(), heading: rating(), keeping: rating(),
      },
    });
  }
  return { id, name, shortName, colors, formation, players };
}

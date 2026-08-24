import type {
  CommandMap,
  MatchConfig,
  MatchEngine,
  MatchEvent,
  MatchPhase,
  MatchSnapshot,
  PlayerCommand,
  PlayerId,
  PlayerState,
  RestartState,
  TeamId,
  Vec2,
} from '@futbol/core';
import {
  BALL_RADIUS,
  CENTRE_CIRCLE_RADIUS,
  DT,
  HALF_LENGTH,
  HALF_WIDTH,
  NO_COMMAND,
  PENALTY_AREA_DEPTH,
} from '@futbol/core';
import { resolveKick, resolveTackle, type ChallengeResult } from './actions';
import { goalCrossed, integrateBall, isOverGoalLine, isOverTouchline } from './ball';
import type { SimCtx } from './context';
import { updateControl } from './control';
import { anchorFor, anchorToPitch } from './formation';
import { inPenaltyArea, onPitch, penaltySpot } from './geometry';
import { confine, resolveBodies, stepPlayer } from './kinematics';
import { keeperAutoCommand, keeperDistribute, keeperReflex, keeperRush } from './keeper';
import { clamp, copy2, copy3, dist2, fromAngle } from './math';
import { Rng } from './rng';
import * as T from './tuning';
import type { BallSim, OffsideWatch, PendingFoul, PlayerSim, RestartSim } from './types';

const TICK_MS = DT * 1000;

const otherTeam = (team: TeamId): TeamId => team === 'home' ? 'away' : 'home';

const cloneCommand = (command: PlayerCommand | undefined): PlayerCommand => command ?? NO_COMMAND;

/** Pure, fixed-step match simulation. No wall clock or browser state enters here. */
export class MatchEngineImpl implements MatchEngine, SimCtx {
  private currentConfig!: MatchConfig;
  rng = new Rng(1);
  players: PlayerSim[] = [];
  ball!: BallSim;
  events: MatchEvent[] = [];
  tick = 0;

  private playerById = new Map<PlayerId, PlayerSim>();
  private phase: MatchPhase = 'pre-kickoff';
  private restartState: RestartSim | null = null;
  private period: 1 | 2 = 1;
  private clockMs = 0;
  private periodElapsedMs = 0;
  private addedMs = 0;
  private phaseTimerMs = 0;
  private celebrationConceding: TeamId = 'away';
  private score = { home: 0, away: 0 };
  private offside: OffsideWatch | null = null;
  private pendingFoul: PendingFoul | null = null;
  private pendingPass: { fromId: PlayerId; team: TeamId } | null = null;

  constructor(config: MatchConfig) {
    this.reset(config);
  }

  get config(): MatchConfig {
    return this.currentConfig;
  }

  reset(config: MatchConfig): void {
    this.currentConfig = config;
    this.rng = new Rng(config.seed);
    this.tick = 0;
    this.period = 1;
    this.clockMs = 0;
    this.periodElapsedMs = 0;
    this.addedMs = 0;
    this.phase = 'pre-kickoff';
    this.restartState = null;
    this.phaseTimerMs = 0;
    this.celebrationConceding = 'away';
    this.score = { home: 0, away: 0 };
    this.offside = null;
    this.pendingFoul = null;
    this.pendingPass = null;
    this.events = [];
    this.players = [];
    this.playerById = new Map();

    const ids = new Set<string>();
    for (const [team, setup] of [['home', config.home], ['away', config.away]] as const) {
      for (let slot = 0; slot < setup.players.length; slot++) {
        const def = setup.players[slot];
        if (!def) continue;
        if (ids.has(def.id)) throw new Error(`Duplicate player id: ${def.id}`);
        ids.add(def.id);
        const anchor = anchorFor(setup.formation, slot);
        const dir = team === 'home' ? 1 : -1;
        const pos = anchorToPitch(anchor, dir, 0);
        const p: PlayerSim = {
          def,
          id: def.id,
          team,
          shirt: def.shirt,
          slot,
          isKeeper: slot === 0 || def.position === 'GK',
          anchor,
          pos,
          vel: { x: 0, z: 0 },
          facing: dir > 0 ? 0 : Math.PI,
          stamina: 1,
          anim: 'idle',
          animPhase: 0,
          onPitch: slot < 11,
          cards: 0,
          touchCooldown: 0,
          actionLock: 0,
          slideTimer: 0,
          fallenTimer: 0,
          diveSide: 0,
          shielding: false,
          dribbleTimer: 0,
        };
        this.players.push(p);
        this.playerById.set(p.id, p);
      }
    }

    this.ball = {
      pos: { x: 0, y: BALL_RADIUS, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      spin: { x: 0, y: 0, z: 0 },
      ownerId: null,
      lastTouchId: null,
      lastTouchTeam: null,
      lastTouchTick: -1,
      lastKickerId: null,
      lastKickerTeam: null,
      priorKickerId: null,
      priorKickerTeam: null,
      heldBy: null,
      heldFor: 0,
      restartImmunity: true,
      controlLock: 0,
    };
  }

  byId(id: PlayerId | null): PlayerSim | undefined {
    return id === null ? undefined : this.playerById.get(id);
  }

  /** +1 if the team attacks toward +x in the current period. */
  dir(team: TeamId): number {
    const firstHalf = team === 'home' ? 1 : -1;
    return this.period === 1 ? firstHalf : -firstHalf;
  }

  onDeliberateKick(kicker: PlayerSim): void {
    const b = this.ball;
    if (b.lastKickerTeam === kicker.team) {
      b.priorKickerId = b.lastKickerId;
      b.priorKickerTeam = b.lastKickerTeam;
    } else {
      b.priorKickerId = null;
      b.priorKickerTeam = null;
    }
    b.lastKickerId = kicker.id;
    b.lastKickerTeam = kicker.team;
    this.touch(kicker);

    if (b.restartImmunity) {
      b.restartImmunity = false;
      this.offside = null;
      return;
    }
    this.armOffside(kicker);
  }

  onTouch(player: PlayerSim): void {
    this.touch(player);
    if (this.pendingPass && player.id !== this.pendingPass.fromId) {
      this.events.push({
        t: 'pass',
        fromId: this.pendingPass.fromId,
        toId: player.id,
        complete: player.team === this.pendingPass.team,
      });
      this.pendingPass = null;
    }

    if (this.offside?.team === player.team && this.offside.spots.has(player.id)) {
      const spot = this.offside.spots.get(player.id) ?? player.pos;
      this.events.push({ t: 'offside', playerId: player.id });
      this.offside = null;
      this.startRestart('free-kick', otherTeam(player.team), spot);
      return;
    }

    if (this.offside && player.team !== this.offside.team) this.offside = null;
  }

  private touch(player: PlayerSim): void {
    this.ball.lastTouchId = player.id;
    this.ball.lastTouchTeam = player.team;
    this.ball.lastTouchTick = this.tick;
  }

  step(commands: CommandMap): MatchSnapshot {
    this.events = [];
    this.tick++;

    if (this.phase === 'full-time') return this.snapshot();

    if (this.phase === 'pre-kickoff') {
      this.startRestart('kickoff', 'home', { x: 0, z: 0 });
    }

    if (this.phase === 'half-time') {
      this.phaseTimerMs -= TICK_MS;
      if (this.phaseTimerMs <= 0) this.startSecondHalf();
      return this.snapshot();
    }

    this.advanceClock();

    if (this.phase === 'goal-celebration') {
      this.phaseTimerMs -= TICK_MS;
      for (const p of this.players) {
        p.vel.x = 0;
        p.vel.z = 0;
        if (p.onPitch && p.team === otherTeam(this.celebrationConceding)) p.anim = 'celebrate';
      }
      if (this.phaseTimerMs <= 0) {
        this.startRestart('kickoff', this.celebrationConceding, { x: 0, z: 0 });
      }
      return this.snapshot();
    }

    if (this.restartState) {
      this.stepRestart(commands);
    } else if (this.phase === 'open-play') {
      this.stepOpenPlay(commands);
    }

    this.maybeEndPeriod();
    return this.snapshot();
  }

  snapshot(): MatchSnapshot {
    const players: PlayerState[] = this.players.map((p) => ({
      id: p.id,
      team: p.team,
      shirt: p.shirt,
      pos: copy2(p.pos),
      vel: copy2(p.vel),
      facing: p.facing,
      stamina: p.stamina,
      anim: p.anim,
      animPhase: p.animPhase,
      hasBall: this.ball.ownerId === p.id,
      onPitch: p.onPitch,
      cards: p.cards,
    }));
    const restart: RestartState | null = this.restartState ? {
      phase: this.restartState.phase,
      team: this.restartState.team,
      spot: copy2(this.restartState.spot),
      takerId: this.restartState.takerId,
      readyInMs: Math.max(0, this.restartState.readyInMs),
    } : null;
    const owner = this.byId(this.ball.ownerId);
    return {
      tick: this.tick,
      clockMs: this.clockMs,
      period: this.period,
      phase: this.phase,
      score: { home: this.score.home, away: this.score.away },
      players,
      ball: {
        pos: copy3(this.ball.pos),
        vel: copy3(this.ball.vel),
        spin: copy3(this.ball.spin),
        ownerId: this.ball.ownerId,
        lastTouchId: this.ball.lastTouchId,
      },
      restart,
      possession: owner?.team ?? null,
      events: this.events.map((event) => cloneEvent(event)),
    };
  }

  private stepOpenPlay(commands: CommandMap): void {
    this.updateAdvantage();
    if (this.phase !== 'open-play') return;

    for (const p of this.players) {
      if (!p.onPitch) continue;
      let cmd = cloneCommand(commands.get(p.id));
      p.shielding = cmd.action?.kind === 'shield';
      if (p.isKeeper) cmd = keeperAutoCommand(this, p, cmd);
      stepPlayer(p, cmd, DT);
      confine(p);
    }
    resolveBodies(this.players, DT);
    for (const p of this.players) if (p.onPitch) confine(p);

    for (const p of this.players) {
      if (!p.onPitch) continue;
      const cmd = cloneCommand(commands.get(p.id));
      const kind = cmd.action?.kind;
      if (!kind || kind === 'shield') continue;
      if (kind === 'keeper-rush') {
        if (p.isKeeper) keeperRush(this, p);
        continue;
      }
      if (p.isKeeper && this.ball.heldBy === p.id) {
        keeperDistribute(this, p);
        continue;
      }
      if (kind === 'tackle' || kind === 'slide') {
        const challenge = resolveTackle(this, p, kind === 'slide');
        if (challenge?.foul) this.handleFoul(p, challenge);
        if (this.phase !== 'open-play') return;
        continue;
      }
      const outcome = resolveKick(this, p, cmd);
      if (!outcome) continue;
      if (outcome.kind === 'shoot') {
        this.events.push({ t: 'shot', playerId: p.id, onTarget: outcome.onTarget ?? false });
      } else {
        this.pendingPass = { fromId: p.id, team: p.team };
      }
    }

    integrateBall(this.ball, DT, this.events);
    for (const p of this.players) if (p.onPitch && p.isKeeper) keeperReflex(this, p, DT);
    updateControl(this, DT);
    if (this.phase !== 'open-play') return;
    if (this.ball.heldBy && this.ball.heldFor <= 0) {
      const keeper = this.byId(this.ball.heldBy);
      if (keeper) keeperDistribute(this, keeper);
    }
    this.checkBallBoundary();
  }

  private advanceClock(): void {
    this.clockMs += TICK_MS;
    this.periodElapsedMs += TICK_MS;
    if (this.phase === 'goal-celebration') {
      this.addedMs += TICK_MS * T.STOPPAGE_RATE_DEAD;
    } else if (this.phase !== 'open-play') {
      this.addedMs += TICK_MS * T.STOPPAGE_RATE_RESTART;
    }
  }

  private maybeEndPeriod(): void {
    if (this.phase !== 'open-play') return;
    const nominal = Math.max(TICK_MS, this.currentConfig.halfLengthMs);
    const due = nominal + this.addedMs;
    if (this.periodElapsedMs + 1e-6 < due && this.periodElapsedMs < nominal + T.PERIOD_HARD_STOP_MS) return;

    this.stopBall();
    this.offside = null;
    this.pendingFoul = null;
    if (this.period === 1) {
      this.phase = 'half-time';
      this.phaseTimerMs = T.HALF_TIME_MS;
      this.events.push({ t: 'half-time' });
    } else {
      this.phase = 'full-time';
      this.events.push({ t: 'full-time' });
    }
  }

  private startSecondHalf(): void {
    this.period = 2;
    this.periodElapsedMs = 0;
    this.addedMs = 0;
    this.placeFormation();
    this.startRestart('kickoff', 'away', { x: 0, z: 0 });
  }

  private stepRestart(commands: CommandMap): void {
    const restart = this.restartState;
    if (!restart) return;
    this.dressRestart(restart);
    if (restart.readyInMs > 0) {
      restart.readyInMs = Math.max(0, restart.readyInMs - TICK_MS);
      return;
    }
    restart.waitingMs += TICK_MS;
    const taker = this.byId(restart.takerId);
    if (!taker || !taker.onPitch) {
      restart.takerId = this.chooseTaker(restart.team, restart.spot)?.id ?? null;
      return;
    }

    const cmd = commands.get(taker.id);
    const legalAction = cmd?.action && !['tackle', 'slide', 'shield', 'keeper-rush'].includes(cmd.action.kind);
    if (legalAction && cmd) {
      const outcome = resolveKick(this, taker, cmd);
      if (outcome) {
        if (outcome.kind === 'shoot') {
          this.events.push({ t: 'shot', playerId: taker.id, onTarget: outcome.onTarget ?? false });
        } else {
          this.pendingPass = { fromId: taker.id, team: taker.team };
        }
        this.finishRestart(restart);
      }
      return;
    }

    if (restart.waitingMs >= T.AUTO_TAKE_MS) {
      this.autoTake(restart, taker);
      this.finishRestart(restart);
    }
  }

  private finishRestart(restart: RestartSim): void {
    if (restart.phase === 'kickoff') this.events.push({ t: 'kickoff', team: restart.team });
    this.phase = 'open-play';
    restart.taken = true;
    this.restartState = null;
  }

  private autoTake(restart: RestartSim, taker: PlayerSim): void {
    const dir = this.dir(taker.team);
    const angle = (dir > 0 ? 0 : Math.PI) + this.rng.spread(restart.phase === 'kickoff' ? 0.35 : 0.7);
    const speed = restart.phase === 'penalty' ? 25 : restart.phase === 'corner' ? 18 : 11;
    const v = fromAngle(angle, speed);
    this.ball.vel.x = v.x;
    this.ball.vel.z = v.z;
    this.ball.vel.y = restart.phase === 'corner' || restart.phase === 'goal-kick' ? 6 : 0.4;
    this.ball.spin.x = 0;
    this.ball.spin.y = this.rng.spread(10);
    this.ball.spin.z = restart.phase === 'corner' ? T.LOFT_BACKSPIN : 0;
    this.ball.ownerId = null;
    this.ball.controlLock = T.KICK_LOCKOUT;
    taker.touchCooldown = T.KICK_COOLDOWN;
    taker.anim = restart.phase === 'penalty' ? 'shoot' : 'pass';
    this.onDeliberateKick(taker);
    this.pendingPass = { fromId: taker.id, team: taker.team };
  }

  private checkBallBoundary(): void {
    const goalLine = goalCrossed(this.ball.pos);
    if (goalLine !== 0) {
      this.awardGoal(goalLine);
      return;
    }
    if (isOverTouchline(this.ball.pos)) {
      const team = this.ball.lastTouchTeam ? otherTeam(this.ball.lastTouchTeam) : 'home';
      const spot = onPitch({ x: this.ball.pos.x, z: this.ball.pos.z }, 0);
      this.events.push({ t: 'out', side: 'touch', spot: copy2(spot) });
      this.startRestart('throw-in', team, spot);
      return;
    }
    if (isOverGoalLine(this.ball.pos)) {
      const line = this.ball.pos.x > 0 ? 1 : -1;
      const defending = this.defendingTeam(line);
      const attacking = otherTeam(defending);
      const phase: MatchPhase = this.ball.lastTouchTeam === defending ? 'corner' : 'goal-kick';
      const team = phase === 'corner' ? attacking : defending;
      const spot = phase === 'corner'
        ? { x: line * HALF_LENGTH, z: this.ball.pos.z >= 0 ? HALF_WIDTH : -HALF_WIDTH }
        : { x: line * (HALF_LENGTH - 5.5), z: clamp(this.ball.pos.z, -9, 9) };
      this.events.push({
        t: 'out',
        side: line > 0 ? 'goal-away' : 'goal-home',
        spot: copy2(spot),
      });
      this.startRestart(phase, team, spot);
    }
  }

  private awardGoal(line: -1 | 1): void {
    const team = otherTeam(this.defendingTeam(line));
    this.score[team]++;
    const fallback = this.players.find((p) => p.team === team && p.onPitch);
    const scorer = this.byId(this.ball.lastTouchId) ?? fallback;
    if (!scorer) throw new Error('Cannot award a goal without an on-pitch player');

    if (scorer.team !== team) {
      this.events.push({ t: 'own-goal', team, scorerId: scorer.id });
    } else {
      const assist = this.ball.priorKickerTeam === team && this.ball.priorKickerId !== scorer.id
        ? this.ball.priorKickerId
        : null;
      this.events.push({ t: 'goal', team, scorerId: scorer.id, assistId: assist });
    }
    this.stopBall();
    this.phase = 'goal-celebration';
    this.phaseTimerMs = T.CELEBRATION_MS;
    this.celebrationConceding = otherTeam(team);
    this.restartState = null;
    this.offside = null;
    this.pendingFoul = null;
  }

  private defendingTeam(goalLine: -1 | 1): TeamId {
    return this.dir('home') === -goalLine ? 'home' : 'away';
  }

  private handleFoul(offender: PlayerSim, challenge: ChallengeResult): void {
    const victim = this.byId(challenge.targetId);
    if (!victim) return;
    const ownGoalSign = -this.dir(offender.team);
    const foul: PendingFoul = {
      offenderId: offender.id,
      victimId: victim.id,
      awardTo: victim.team,
      spot: copy2(victim.pos),
      inBox: inPenaltyArea(victim.pos, ownGoalSign),
      card: challenge.reckless ? 'red' : challenge.fromBehind || challenge.late ? 'yellow' : 'none',
      advantage: 0,
    };
    this.events.push({ t: 'foul', playerId: offender.id, victimId: victim.id, spot: copy2(foul.spot) });
    this.applyCard(offender, foul.card);

    const owner = this.byId(this.ball.ownerId);
    const favourable = owner?.team === victim.team && victim.pos.x * this.dir(victim.team) > -HALF_LENGTH * 0.35;
    if (favourable) {
      foul.advantage = T.ADVANTAGE_SECONDS;
      this.pendingFoul = foul;
    } else {
      this.whistleFoul(foul);
    }
  }

  private updateAdvantage(): void {
    const foul = this.pendingFoul;
    if (!foul) return;
    foul.advantage -= DT;
    const owner = this.byId(this.ball.ownerId);
    if (owner && owner.team !== foul.awardTo) {
      this.whistleFoul(foul);
    } else if (foul.advantage <= 0) {
      this.pendingFoul = null;
    }
  }

  private whistleFoul(foul: PendingFoul): void {
    this.pendingFoul = null;
    if (foul.inBox) {
      this.startRestart('penalty', foul.awardTo, penaltySpot(this.dir(foul.awardTo)));
    } else {
      this.startRestart('free-kick', foul.awardTo, foul.spot);
    }
  }

  private applyCard(player: PlayerSim, color: PendingFoul['card']): void {
    if (color === 'none' || player.cards === 2) return;
    if (color === 'red') {
      player.cards = 2;
      this.events.push({ t: 'card', playerId: player.id, color: 'red' });
      this.sendOff(player);
      return;
    }
    this.events.push({ t: 'card', playerId: player.id, color: 'yellow' });
    if (player.cards === 1) {
      player.cards = 2;
      this.events.push({ t: 'card', playerId: player.id, color: 'red' });
      this.sendOff(player);
    } else {
      player.cards = 1;
    }
  }

  private sendOff(player: PlayerSim): void {
    player.onPitch = false;
    player.vel.x = 0;
    player.vel.z = 0;
    player.pos.z = player.team === 'home' ? HALF_WIDTH + 2 : -HALF_WIDTH - 2;
    if (this.ball.ownerId === player.id) this.ball.ownerId = null;
  }

  private armOffside(kicker: PlayerSim): void {
    const dir = this.dir(kicker.team);
    const defenders = this.players
      .filter((p) => p.onPitch && p.team !== kicker.team)
      .map((p) => p.pos.x * dir)
      .sort((a, b) => b - a);
    const secondLast = defenders[1] ?? defenders[0] ?? HALF_LENGTH;
    const ballLine = this.ball.pos.x * dir;
    const line = Math.max(secondLast, ballLine);
    const spots = new Map<PlayerId, Vec2>();
    for (const p of this.players) {
      if (!p.onPitch || p.team !== kicker.team || p.id === kicker.id) continue;
      const along = p.pos.x * dir;
      if (along > 0 && along > line + T.OFFSIDE_MARGIN) spots.set(p.id, copy2(p.pos));
    }
    this.offside = spots.size > 0 ? { team: kicker.team, spots, passerId: kicker.id } : null;
  }

  private startRestart(phase: MatchPhase, team: TeamId, requestedSpot: Vec2): void {
    const spot = phase === 'kickoff' ? { x: 0, z: 0 } : requestedSpot;
    this.phase = phase;
    this.stopBall();
    this.ball.pos.x = spot.x;
    this.ball.pos.z = spot.z;
    this.ball.pos.y = BALL_RADIUS;
    this.ball.restartImmunity = phase === 'throw-in' || phase === 'goal-kick' || phase === 'corner';
    this.ball.controlLock = 0;
    this.ball.ownerId = null;
    this.ball.heldBy = null;
    this.offside = null;
    this.pendingPass = null;
    const restart: RestartSim = {
      phase,
      team,
      spot: copy2(spot),
      takerId: this.chooseTaker(team, spot)?.id ?? null,
      readyInMs: readyTime(phase),
      waitingMs: 0,
      taken: false,
    };
    this.restartState = restart;
    this.dressRestart(restart);
    this.events.push({ t: 'restart', phase, team });
  }

  private chooseTaker(team: TeamId, spot: Vec2): PlayerSim | undefined {
    let best: PlayerSim | undefined;
    let bestDistance = Infinity;
    for (const p of this.players) {
      if (!p.onPitch || p.team !== team) continue;
      const keeperPenalty = this.restartState?.phase === 'penalty' && p.isKeeper ? 100 : 0;
      const d = dist2(p.pos, spot) + keeperPenalty;
      if (d < bestDistance) {
        best = p;
        bestDistance = d;
      }
    }
    return best;
  }

  private dressRestart(restart: RestartSim): void {
    const taker = this.byId(restart.takerId);
    if (taker) {
      taker.pos.x = restart.spot.x;
      taker.pos.z = restart.spot.z;
      taker.vel.x = 0;
      taker.vel.z = 0;
      taker.facing = this.dir(taker.team) > 0 ? 0 : Math.PI;
    }
    this.ball.pos.x = restart.spot.x;
    this.ball.pos.z = restart.spot.z;
    this.ball.pos.y = BALL_RADIUS;

    for (const p of this.players) {
      if (!p.onPitch || p.id === restart.takerId) continue;
      p.vel.x = 0;
      p.vel.z = 0;
      if (restart.phase === 'kickoff') {
        const teamDir = this.dir(p.team);
        if (p.pos.x * teamDir > -0.25) p.pos.x = -0.25 * teamDir;
        if (p.team !== restart.team && dist2(p.pos, restart.spot) < CENTRE_CIRCLE_RADIUS) {
          const side = p.pos.z >= 0 ? 1 : -1;
          p.pos.z = side * (CENTRE_CIRCLE_RADIUS + 0.2);
        }
      }
      if (restart.phase === 'free-kick' || restart.phase === 'corner') {
        this.keepAway(p, restart.spot, restart.team, T.RESTART_KEEP_OUT);
      }
      if (restart.phase === 'goal-kick' && p.team !== restart.team) {
        const sx = -this.dir(restart.team);
        if (inPenaltyArea(p.pos, sx)) p.pos.x = sx * (HALF_LENGTH - PENALTY_AREA_DEPTH - 0.5);
      }
      if (restart.phase === 'penalty') {
        const defending = otherTeam(restart.team);
        const defendingKeeper = p.team === defending && p.isKeeper;
        if (defendingKeeper) {
          const goalSign = -this.dir(defending);
          p.pos.x = goalSign * (HALF_LENGTH - 0.2);
          p.pos.z = clamp(p.pos.z, -3.2, 3.2);
        } else if (inPenaltyArea(p.pos, -this.dir(defending)) || dist2(p.pos, restart.spot) < T.RESTART_KEEP_OUT) {
          p.pos.x = restart.spot.x - this.dir(restart.team) * (T.RESTART_KEEP_OUT + 0.5);
          p.pos.z = clamp(p.pos.z, -22, 22);
        }
      }
      confine(p);
    }
  }

  private keepAway(player: PlayerSim, spot: Vec2, restartTeam: TeamId, distance: number): void {
    if (player.team === restartTeam) return;
    const dx = player.pos.x - spot.x;
    const dz = player.pos.z - spot.z;
    const d = Math.hypot(dx, dz);
    if (d >= distance) return;
    const angle = d > 1e-6 ? Math.atan2(dz, dx) : (player.slot / 11) * Math.PI * 2;
    player.pos.x = spot.x + Math.cos(angle) * (distance + 0.1);
    player.pos.z = spot.z + Math.sin(angle) * (distance + 0.1);
  }

  private placeFormation(): void {
    for (const p of this.players) {
      if (!p.onPitch) continue;
      p.pos = anchorToPitch(p.anchor, this.dir(p.team), 0);
      p.vel = { x: 0, z: 0 };
      p.facing = this.dir(p.team) > 0 ? 0 : Math.PI;
      p.actionLock = 0;
      p.slideTimer = 0;
      p.fallenTimer = 0;
      p.shielding = false;
    }
  }

  private stopBall(): void {
    this.ball.vel.x = 0;
    this.ball.vel.y = 0;
    this.ball.vel.z = 0;
    this.ball.spin.x = 0;
    this.ball.spin.y = 0;
    this.ball.spin.z = 0;
    this.ball.ownerId = null;
    this.ball.heldBy = null;
    this.ball.heldFor = 0;
  }
}

function readyTime(phase: MatchPhase): number {
  switch (phase) {
    case 'kickoff': return T.READY_MS_KICKOFF;
    case 'throw-in': return T.READY_MS_THROW_IN;
    case 'corner': return T.READY_MS_CORNER;
    case 'goal-kick': return T.READY_MS_GOAL_KICK;
    case 'penalty': return T.READY_MS_PENALTY;
    case 'free-kick': return T.READY_MS_FREE_KICK;
    default: return 0;
  }
}

function cloneEvent(event: MatchEvent): MatchEvent {
  if ('spot' in event) return { ...event, spot: copy2(event.spot) } as MatchEvent;
  return { ...event };
}

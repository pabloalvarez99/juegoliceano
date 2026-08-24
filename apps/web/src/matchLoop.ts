import { DT, type MatchConfig, type MatchSnapshot, type PlayerId } from '@futbol/core';
import {
  InputManager,
  closestPlayerToBall,
  createBrain,
  cycleControlledPlayer,
  sampleToCommand,
  type Difficulty,
  type TeamTactics,
} from '@futbol/game';
import { wireMatch } from './wire.js';

const STEP_MS = DT * 1000;
const MAX_FRAME_MS = 250;

export interface MatchLoopHooks {
  onFrame(snapshot: MatchSnapshot, power: number, controlledId: PlayerId | null): void;
  onHalfTime(snapshot: MatchSnapshot): void;
  onFullTime(snapshot: MatchSnapshot): void;
}

export class MatchLoop {
  private readonly engine;
  private readonly renderer;
  private readonly input = new InputManager();
  private readonly homeBrain;
  private readonly awayBrain;
  private previous: MatchSnapshot;
  private next: MatchSnapshot;
  private controlledId: PlayerId | null;
  private lastPossession = null as MatchSnapshot['possession'];
  private accumulatorMs = 0;
  private lastFrameMs = 0;
  private frameId = 0;
  private paused = false;
  private halfTimeShown = false;

  constructor(
    private readonly config: MatchConfig,
    tactics: TeamTactics,
    difficulty: Difficulty,
    private readonly hooks: MatchLoopHooks,
  ) {
    const wired = wireMatch(config);
    this.engine = wired.engine;
    this.renderer = wired.renderer;
    this.previous = this.engine.snapshot();
    this.next = this.previous;
    this.controlledId = closestPlayerToBall(this.next, 'home');
    this.lastPossession = this.next.possession;
    this.homeBrain = createBrain({ team: 'home', setup: config.home, tactics, difficulty, seed: config.seed });
    this.awayBrain = createBrain({ team: 'away', setup: config.away, difficulty, seed: config.seed + 1 });
  }

  async start(mount: HTMLElement): Promise<void> {
    await this.renderer.mount(mount, this.config);
    this.renderer.setControlledPlayer(this.controlledId);
    this.lastFrameMs = performance.now();
    this.frameId = requestAnimationFrame(this.frame);
  }

  pause(): void { this.paused = true; }
  resume(): void {
    this.paused = false;
    this.lastFrameMs = performance.now();
  }
  get isPaused(): boolean { return this.paused; }

  dispose(): void {
    cancelAnimationFrame(this.frameId);
    this.input.dispose();
    this.renderer.dispose();
  }

  private readonly frame = (now: number): void => {
    const frameDeltaMs = Math.min(MAX_FRAME_MS, Math.max(0, now - this.lastFrameMs));
    this.lastFrameMs = now;
    if (!this.paused) {
      this.accumulatorMs += frameDeltaMs;
      while (this.accumulatorMs >= STEP_MS) {
        this.previous = this.next;
        const attacking = this.next.possession === 'home';
        const sample = this.input.sample(attacking, STEP_MS);
        if (sample.switchPlayer) this.controlledId = cycleControlledPlayer(this.next, 'home', this.controlledId);
        if (this.lastPossession === 'home' && this.next.possession !== 'home') {
          this.controlledId = closestPlayerToBall(this.next, 'home');
        }
        this.lastPossession = this.next.possession;

        const commands = new Map([
          ...this.homeBrain.decide(this.next, 'home', this.controlledId),
          ...this.awayBrain.decide(this.next, 'away', null),
        ]);
        if (this.controlledId) commands.set(this.controlledId, sampleToCommand(sample));
        this.next = this.engine.step(commands);
        this.renderer.setControlledPlayer(this.controlledId);
        this.accumulatorMs -= STEP_MS;

        if (!this.halfTimeShown && this.next.period === 2) {
          this.halfTimeShown = true;
          this.paused = true;
          this.hooks.onHalfTime(this.next);
        }
        if (this.next.phase === 'full-time') {
          this.paused = true;
          this.hooks.onFullTime(this.next);
        }
      }
    }
    this.renderer.render(this.previous, this.next, this.accumulatorMs / STEP_MS);
    this.hooks.onFrame(this.next, this.input.power, this.controlledId);
    this.frameId = requestAnimationFrame(this.frame);
  };
}

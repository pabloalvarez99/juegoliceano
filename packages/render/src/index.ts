import * as THREE from 'three';
import { BALL_RADIUS, DT } from '@futbol/core';
import type {
  CameraMode,
  MatchConfig,
  MatchSnapshot,
  PlayerId,
  Renderer,
  TeamSetup,
} from '@futbol/core';
import { CameraDirector } from './camera.js';
import { MatchHud } from './hud.js';
import { createRenderFrame, interpolateFrame } from './interpolate.js';
import type { RenderFrame, RenderPlayer } from './interpolate.js';
import { createPlayerRig, disposePlayerRig, updatePlayerRig } from './player.js';
import type { PlayerRig } from './player.js';
import { createBallVisual, createWorld } from './world.js';

export { CAMERA_TUNING, CameraDirector } from './camera.js';
export { createRenderFrame, interpolateFrame } from './interpolate.js';
export { createPose, solvePose } from './pose.js';

const REPLAY_TICKS = 8 * 60;
const REPLAY_SPEED = 0.55;
const CELEBRATION_MS = 3_600;

interface ReplayState {
  frames: MatchSnapshot[];
  cursor: number;
  scorerId: PlayerId | null;
}

class ThreeRenderer implements Renderer {
  private host: HTMLElement | null = null;
  private scene: THREE.Scene | null = null;
  private webgl: THREE.WebGLRenderer | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private hud: MatchHud | null = null;
  private config: MatchConfig | null = null;
  private director = new CameraDirector();
  private manualCamera: CameraMode = 'broadcast';
  private players = new Map<PlayerId, PlayerRig>();
  private ball: THREE.Group | null = null;
  private ballShadow: THREE.Mesh | null = null;
  private controlledMarker: THREE.Group | null = null;
  private controlledId: PlayerId | null = null;
  private frame: RenderFrame = createRenderFrame();
  private history: MatchSnapshot[] = [];
  private lastStoredTick = -1;
  private lastGoalTick = -1;
  private replay: ReplayState | null = null;
  private celebrationSubjectId: PlayerId | null = null;
  private celebrationUntil = 0;
  private lastNow = 0;
  private firstFrame = true;
  private width = 1280;
  private height = 720;
  private oldHostPosition = '';
  private deterministicHarness = false;
  private resizeObserver: ResizeObserver | null = null;

  async mount(el: HTMLElement, config: MatchConfig): Promise<void> {
    if (this.host) this.dispose();
    this.host = el;
    this.config = config;
    this.oldHostPosition = el.style.position;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.style.overflow = 'hidden';

    this.scene = new THREE.Scene();
    createWorld(this.scene);
    this.deterministicHarness = new URLSearchParams(window.location.search).has('smoke');
    this.webgl = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: this.deterministicHarness,
    });
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.12;
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.webgl.setPixelRatio(this.pixelRatio());
    this.webgl.domElement.className = 'fl-canvas';
    Object.assign(this.webgl.domElement.style, { width: '100%', height: '100%', display: 'block' });
    el.append(this.webgl.domElement);

    this.camera = new THREE.PerspectiveCamera(30, this.width / this.height, 0.08, 280);
    this.director = new CameraDirector(this.camera.aspect);
    this.createPlayers(config);
    this.ball = createBallVisual();
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(BALL_RADIUS * 1.9, 20),
      new THREE.MeshBasicMaterial({ color: 0x061209, transparent: true, opacity: 0.32, depthWrite: false }),
    );
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.position.y = 0.035;
    this.scene.add(this.ballShadow);
    this.controlledMarker = this.createControlledMarker();
    this.scene.add(this.controlledMarker);

    this.hud = new MatchHud(config);
    el.append(this.hud.root);
    const bounds = el.getBoundingClientRect();
    this.resize(Math.max(1, Math.round(bounds.width || this.width)), Math.max(1, Math.round(bounds.height || this.height)));
    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      this.resize(Math.max(1, Math.round(entry.contentRect.width)), Math.max(1, Math.round(entry.contentRect.height)));
    });
    this.resizeObserver.observe(el);
    this.lastNow = performance.now();
    this.firstFrame = true;
  }

  render(prev: MatchSnapshot, next: MatchSnapshot, alpha: number): void {
    if (!this.scene || !this.webgl || !this.camera || !this.config) return;
    const now = performance.now();
    const elapsed = this.deterministicHarness
      ? DT
      : Math.min(0.1, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.record(next);
    this.handleGoal(next, now);

    if (this.replay) {
      this.replay.cursor += elapsed * 60 * REPLAY_SPEED;
      const finalIndex = this.replay.frames.length - 1;
      if (this.replay.cursor >= finalIndex) {
        const scorerId = this.replay.scorerId;
        this.replay = null;
        this.celebrationSubjectId = scorerId;
        this.hud?.setReplay(false);
        this.celebrationUntil = now + CELEBRATION_MS;
        this.director.setMode('celebration', true);
        if (scorerId) this.controlledId = this.controlledId ?? scorerId;
        this.frame = interpolateFrame(prev, next, alpha, this.frame, DT);
      } else {
        const lower = Math.max(0, Math.floor(this.replay.cursor));
        const a = this.replay.frames[lower];
        const b = this.replay.frames[Math.min(finalIndex, lower + 1)];
        if (a && b) this.frame = interpolateFrame(a, b, this.replay.cursor - lower, this.frame, DT);
      }
    } else {
      if (this.celebrationUntil > 0 && now >= this.celebrationUntil) {
        this.celebrationUntil = 0;
        this.celebrationSubjectId = null;
        this.director.setMode(this.manualCamera, true);
      }
      this.frame = interpolateFrame(prev, next, alpha, this.frame, DT);
    }

    const renderTime = this.deterministicHarness ? this.frame.tick * DT : now / 1000;
    this.updateScene(elapsed, renderTime);
    this.updateCamera(elapsed);
    this.webgl.domElement.dataset.cameraX = this.camera.position.x.toFixed(3);
    this.webgl.domElement.dataset.cameraZ = this.camera.position.z.toFixed(3);
    this.webgl.domElement.dataset.cameraTargetX = this.director.pose.target.x.toFixed(3);
    this.webgl.domElement.dataset.cameraTargetZ = this.director.pose.target.z.toFixed(3);
    this.hud?.update(this.frame, this.controlledId, this.camera, { width: this.width, height: this.height });
    this.webgl.render(this.scene, this.camera);
  }

  setCamera(mode: CameraMode): void {
    this.manualCamera = mode;
    this.replay = null;
    this.celebrationSubjectId = null;
    this.celebrationUntil = 0;
    this.hud?.setReplay(false);
    this.director.setMode(mode, true);
  }

  setControlledPlayer(id: PlayerId | null): void {
    this.controlledId = id;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    if (this.webgl) {
      this.webgl.setPixelRatio(this.pixelRatio());
      this.webgl.setSize(this.width, this.height, false);
    }
    if (this.camera) {
      this.camera.aspect = this.width / this.height;
      this.camera.updateProjectionMatrix();
    }
    this.director.setAspect(this.width / this.height);
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    for (const rig of this.players.values()) disposePlayerRig(rig);
    this.players.clear();
    if (this.scene) {
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      this.scene.traverse((node) => {
        if (!(node instanceof THREE.Mesh || node instanceof THREE.Line || node instanceof THREE.LineSegments)) return;
        if (node.geometry) geometries.add(node.geometry);
        const nodeMaterials = Array.isArray(node.material) ? node.material : [node.material];
        for (const mat of nodeMaterials) materials.add(mat);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    }
    this.hud?.dispose();
    this.webgl?.dispose();
    this.webgl?.domElement.remove();
    if (this.host) this.host.style.position = this.oldHostPosition;
    this.host = null;
    this.scene = null;
    this.webgl = null;
    this.camera = null;
    this.hud = null;
    this.config = null;
    this.ball = null;
    this.ballShadow = null;
    this.controlledMarker = null;
    this.history = [];
    this.replay = null;
    this.firstFrame = true;
    this.deterministicHarness = false;
  }

  private pixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, 1.5);
  }

  private createPlayers(config: MatchConfig): void {
    if (!this.scene) return;
    for (const setup of [config.home, config.away]) {
      for (const def of setup.players.slice(0, 11)) {
        const rig = createPlayerRig(setup, def);
        this.players.set(def.id, rig);
        this.scene.add(rig.root);
      }
    }
  }

  private createControlledMarker(): THREE.Group {
    const marker = new THREE.Group();
    marker.name = 'Controlled player marker';
    const material = new THREE.MeshBasicMaterial({ color: 0xffdf43, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.5, 4), material);
    arrow.rotation.z = Math.PI;
    arrow.position.y = 2.75;
    marker.add(arrow);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 28), new THREE.MeshBasicMaterial({ color: 0xffdf43, transparent: true, opacity: 0.68, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.045;
    marker.add(ring);
    marker.visible = false;
    return marker;
  }

  private updateScene(elapsed: number, time: number): void {
    for (const state of this.frame.players) {
      const rig = this.players.get(state.id);
      if (rig) {
        const celebrating = this.director.mode === 'celebration'
          && state.id === this.celebrationSubjectId;
        updatePlayerRig(rig, celebrating
          ? { ...state, anim: 'celebrate', animPhase: (time * 0.72) % 1, speed: 0 }
          : state, time);
      }
    }
    if (this.ball) {
      this.ball.position.set(this.frame.ball.pos.x, this.frame.ball.pos.y, this.frame.ball.pos.z);
      const rollX = this.frame.ball.vel.z / BALL_RADIUS;
      const rollZ = -this.frame.ball.vel.x / BALL_RADIUS;
      this.ball.rotateX((this.frame.ball.spin.x + rollX) * elapsed);
      this.ball.rotateY(this.frame.ball.spin.y * elapsed);
      this.ball.rotateZ((this.frame.ball.spin.z + rollZ) * elapsed);
    }
    if (this.ballShadow) {
      this.ballShadow.position.set(this.frame.ball.pos.x, 0.037, this.frame.ball.pos.z);
      const heightFade = Math.max(0.12, 1 - this.frame.ball.pos.y / 7);
      this.ballShadow.scale.setScalar(1 + this.frame.ball.pos.y * 0.16);
      (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = 0.34 * heightFade;
    }
    const controlled = this.controlledPlayer();
    if (this.controlledMarker) {
      this.controlledMarker.visible = Boolean(controlled?.onPitch);
      if (controlled) {
        this.controlledMarker.position.set(controlled.x, 0, controlled.z);
        const arrow = this.controlledMarker.children[0]!;
        arrow.visible = this.director.mode !== 'celebration';
        arrow.position.y = 2.72 + Math.sin(time * 4.5) * 0.08;
      }
    }
  }

  private updateCamera(elapsed: number): void {
    if (!this.camera) return;
    const subject = this.cameraSubject();
    const celebrationFocus = this.director.mode === 'celebration' && subject
      ? { x: subject.x, y: 1.25, z: subject.z }
      : null;
    const focus = {
      ball: celebrationFocus ?? this.frame.ball.pos,
      ballVel: celebrationFocus ? { x: 0, y: 0, z: 0 } : this.frame.ball.vel,
      subject: subject ? { x: subject.x, y: 1.1, z: subject.z } : null,
    };
    const pose = this.firstFrame ? this.director.snap(focus) : this.director.update(elapsed, focus);
    this.firstFrame = false;
    this.camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    this.camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    if (Math.abs(this.camera.fov - pose.fov) > 0.001) {
      this.camera.fov = pose.fov;
      this.camera.updateProjectionMatrix();
    }
    // HUD projection happens before WebGLRenderer.render(), so update the
    // view matrix here instead of showing labels from the previous camera.
    this.camera.updateMatrixWorld();
  }

  private cameraSubject(): RenderPlayer | null {
    const replayScorer = this.replay?.scorerId;
    const id = this.director.mode === 'celebration'
      ? this.celebrationSubjectId ?? replayScorer ?? this.controlledId
      : this.controlledId;
    return id ? this.frame.players.find((player) => player.id === id) ?? null : null;
  }

  private controlledPlayer(): RenderPlayer | null {
    return this.controlledId
      ? this.frame.players.find((player) => player.id === this.controlledId) ?? null
      : null;
  }

  private record(snapshot: MatchSnapshot): void {
    if (snapshot.tick === this.lastStoredTick) return;
    this.lastStoredTick = snapshot.tick;
    this.history.push(snapshot);
    if (this.history.length > REPLAY_TICKS) this.history.splice(0, this.history.length - REPLAY_TICKS);
  }

  private handleGoal(snapshot: MatchSnapshot, now: number): void {
    if (snapshot.tick === this.lastGoalTick) return;
    const goal = snapshot.events.find((event) => event.t === 'goal' || event.t === 'own-goal');
    if (!goal || this.history.length < 2) return;
    this.lastGoalTick = snapshot.tick;
    this.celebrationSubjectId = goal.scorerId;
    this.replay = {
      frames: this.history.slice(),
      cursor: Math.max(0, this.history.length - 5 * 60),
      scorerId: goal.scorerId,
    };
    this.celebrationUntil = 0;
    this.director.setMode('replay', true);
    this.hud?.setReplay(true);
    this.lastNow = now;
  }
}

export function createRenderer(): Renderer {
  return new ThreeRenderer();
}

/** Exported only for the visual harness and non-production diagnostics. */
export type { RenderFrame } from './interpolate.js';
export type { TeamSetup };

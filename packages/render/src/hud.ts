import * as THREE from 'three';
import { CENTRE_CIRCLE_RADIUS, HALF_LENGTH, HALF_WIDTH, PITCH_WIDTH } from '@futbol/core';
import type { MatchConfig, MatchEvent, PlayerId } from '@futbol/core';
import type { RenderFrame, RenderPlayer } from './interpolate.js';

const HUD_CSS = `
.fl-hud{position:absolute;inset:0;pointer-events:none;color:#fff;font-family:Inter,ui-sans-serif,system-ui,sans-serif;text-shadow:0 2px 5px #000b;overflow:hidden}
.fl-score{position:absolute;top:18px;left:50%;transform:translateX(-50%);display:grid;grid-template-columns:auto 46px auto;align-items:center;min-width:280px;background:linear-gradient(110deg,#101920ed,#192831e8);border:1px solid #ffffff28;border-radius:6px;box-shadow:0 8px 24px #0008;overflow:hidden;font-variant-numeric:tabular-nums}
.fl-score__team{padding:10px 15px;font-size:15px;font-weight:900;letter-spacing:.12em}.fl-score__team:last-child{text-align:right}
.fl-score__goals{height:100%;display:grid;place-items:center;background:#f1c942;color:#172028;text-shadow:none;font:900 20px/1 ui-monospace,monospace}
.fl-clock{position:absolute;top:64px;left:50%;transform:translateX(-50%);padding:4px 11px;border-radius:0 0 5px 5px;background:#101920e8;font:750 12px/1.2 ui-monospace,monospace;letter-spacing:.08em}
.fl-radar{position:absolute;left:24px;bottom:22px;width:226px;height:145px;border:1px solid #fff5;border-radius:7px;background:#07140dba;box-shadow:0 8px 25px #0008}
.fl-player-card{position:absolute;right:24px;bottom:24px;width:min(265px,32vw);padding:10px 12px;border-radius:6px;background:linear-gradient(110deg,#101920ed,#273942dc);border-left:4px solid var(--team,#f1c942);box-shadow:0 8px 24px #0008}
.fl-player-card__name{display:flex;justify-content:space-between;gap:12px;font-size:13px;font-weight:850;letter-spacing:.045em}.fl-player-card__shirt{color:#f1c942}
.fl-meter{height:5px;margin-top:7px;background:#ffffff26;border-radius:5px;overflow:hidden}.fl-meter>i{display:block;width:100%;height:100%;background:linear-gradient(90deg,#49d67d,#f1d44b);transform-origin:left}
.fl-power{margin-top:8px;opacity:0;transition:opacity .1s}.fl-power.is-active{opacity:1}.fl-power span{display:block;margin-bottom:4px;font-size:9px;font-weight:900;letter-spacing:.14em;color:#e8eef0}.fl-power .fl-meter>i{background:linear-gradient(90deg,#f7de56,#f4843f,#e13934)}
.fl-tag{position:absolute;transform:translate(-50%,-100%);padding:4px 8px 5px;border-radius:4px;background:#101920e8;border-bottom:2px solid #f1c942;font-size:11px;font-weight:800;white-space:nowrap;opacity:0;transition:opacity .08s}
.fl-tag.is-visible{opacity:1}
.fl-notices{position:absolute;top:115px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:8px}
.fl-notice{animation:fl-notice 2.8s both;padding:9px 22px;border:1px solid #ffffff55;border-radius:4px;background:#111d25eb;box-shadow:0 8px 24px #0009;font-size:18px;font-weight:950;letter-spacing:.13em;text-transform:uppercase}
.fl-notice--goal{font-size:30px;background:#e9c83bea;color:#172028;text-shadow:none}
.fl-replay{position:absolute;top:24px;left:24px;display:none;align-items:center;gap:8px;padding:7px 11px;border-radius:4px;background:#101920dd;font-size:11px;font-weight:900;letter-spacing:.13em}.fl-replay.is-active{display:flex}.fl-replay:before{content:'';width:8px;height:8px;border-radius:50%;background:#e34b43;box-shadow:0 0 0 3px #e34b4333}
@keyframes fl-notice{0%{opacity:0;transform:translateY(-8px) scale(.96)}12%,78%{opacity:1;transform:none}100%{opacity:0;transform:translateY(-6px)}}
@media(max-width:700px){.fl-score{top:10px;min-width:235px}.fl-radar{left:10px;bottom:10px;width:170px;height:109px}.fl-player-card{right:10px;bottom:10px;width:180px}.fl-player-card__name{font-size:11px}}
`;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function formatClock(clockMs: number, period: 1 | 2, halfLengthMs: number): string {
  const periodOffset = period === 2 ? halfLengthMs : 0;
  const totalSeconds = Math.max(0, Math.floor((clockMs + periodOffset) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function eventNotice(event: MatchEvent): { text: string; goal: boolean } | null {
  switch (event.t) {
    case 'goal': return { text: '¡GOL!', goal: true };
    case 'own-goal': return { text: 'Gol en propia puerta', goal: true };
    case 'offside': return { text: 'Fuera de juego', goal: false };
    case 'foul': return { text: 'Falta', goal: false };
    case 'card': return { text: event.color === 'yellow' ? 'Tarjeta amarilla' : 'Tarjeta roja', goal: false };
    case 'half-time': return { text: 'Descanso', goal: false };
    case 'full-time': return { text: 'Final del partido', goal: false };
    default: return null;
  }
}

export class MatchHud {
  readonly root = element('div', 'fl-hud');
  private readonly scoreHome = element('span', 'fl-score__team');
  private readonly scoreGoals = element('span', 'fl-score__goals');
  private readonly scoreAway = element('span', 'fl-score__team');
  private readonly clock = element('div', 'fl-clock');
  private readonly radar = element('canvas', 'fl-radar');
  private readonly card = element('div', 'fl-player-card');
  private readonly cardName = element('span');
  private readonly cardShirt = element('span', 'fl-player-card__shirt');
  private readonly staminaFill = element('i');
  private readonly power = element('div', 'fl-power');
  private readonly powerFill = element('i');
  private readonly tag = element('div', 'fl-tag');
  private readonly notices = element('div', 'fl-notices');
  private readonly replay = element('div', 'fl-replay');
  private readonly names = new Map<PlayerId, string>();
  private readonly teamColors: Record<'home' | 'away', string>;
  private lastEventTick = -1;

  constructor(private readonly config: MatchConfig) {
    this.teamColors = { home: config.home.colors.primary, away: config.away.colors.primary };
    for (const team of [config.home, config.away]) {
      for (const player of team.players) this.names.set(player.id, player.name);
    }
    const style = element('style');
    style.textContent = HUD_CSS;
    const score = element('div', 'fl-score');
    this.scoreHome.textContent = config.home.shortName;
    this.scoreAway.textContent = config.away.shortName;
    score.append(this.scoreHome, this.scoreGoals, this.scoreAway);
    this.radar.width = 452;
    this.radar.height = 290;
    const nameRow = element('div', 'fl-player-card__name');
    nameRow.append(this.cardName, this.cardShirt);
    const stamina = element('div', 'fl-meter');
    stamina.append(this.staminaFill);
    const powerLabel = element('span');
    powerLabel.textContent = 'POTENCIA';
    const powerMeter = element('div', 'fl-meter');
    powerMeter.append(this.powerFill);
    this.power.append(powerLabel, powerMeter);
    this.card.append(nameRow, stamina, this.power);
    this.replay.textContent = 'REPETICIÓN';
    this.root.append(style, score, this.clock, this.radar, this.card, this.tag, this.notices, this.replay);
  }

  setReplay(active: boolean): void {
    this.replay.classList.toggle('is-active', active);
  }

  update(
    frame: RenderFrame,
    controlledId: PlayerId | null,
    camera: THREE.Camera,
    viewport: { width: number; height: number },
  ): void {
    this.scoreGoals.textContent = `${frame.score.home}  ${frame.score.away}`;
    this.clock.textContent = `${frame.period === 1 ? '1T' : '2T'}  ${formatClock(frame.clockMs, frame.period, this.config.halfLengthMs)}`;
    const controlled = frame.players.find((player) => player.id === controlledId) ?? null;
    this.updatePlayer(controlled, camera, viewport);
    this.drawRadar(frame, controlledId);
    if (frame.tick !== this.lastEventTick) {
      this.lastEventTick = frame.tick;
      for (const event of frame.events) {
        const notice = eventNotice(event);
        if (notice) this.showNotice(notice.text, notice.goal);
      }
    }
  }

  private updatePlayer(
    player: RenderPlayer | null,
    camera: THREE.Camera,
    viewport: { width: number; height: number },
  ): void {
    this.card.style.display = player ? '' : 'none';
    this.tag.classList.toggle('is-visible', Boolean(player));
    if (!player) return;
    const name = this.names.get(player.id) ?? player.id;
    this.cardName.textContent = name.toUpperCase();
    this.cardShirt.textContent = `#${player.shirt}`;
    this.card.style.setProperty('--team', this.teamColors[player.team]);
    this.staminaFill.style.transform = `scaleX(${Math.max(0, Math.min(1, player.stamina))})`;
    const charging = player.anim === 'pass' || player.anim === 'shoot';
    this.power.classList.toggle('is-active', charging);
    this.powerFill.style.transform = `scaleX(${charging ? Math.max(0.08, Math.min(1, player.animPhase)) : 0})`;
    this.tag.textContent = name;
    const screen = new THREE.Vector3(player.x, 2.15, player.z).project(camera);
    const onScreen = screen.z > -1 && screen.z < 1 && Math.abs(screen.x) < 1.08 && Math.abs(screen.y) < 1.08;
    this.tag.classList.toggle('is-visible', onScreen);
    this.tag.style.left = `${(screen.x * 0.5 + 0.5) * viewport.width}px`;
    this.tag.style.top = `${(-screen.y * 0.5 + 0.5) * viewport.height}px`;
  }

  private drawRadar(frame: RenderFrame, controlledId: PlayerId | null): void {
    const context = this.radar.getContext('2d');
    if (!context) return;
    const width = this.radar.width;
    const height = this.radar.height;
    const padding = 13;
    context.clearRect(0, 0, width, height);
    context.fillStyle = '#0c4428';
    context.fillRect(padding, padding, width - padding * 2, height - padding * 2);
    context.strokeStyle = 'rgba(255,255,255,.64)';
    context.lineWidth = 2;
    context.strokeRect(padding, padding, width - padding * 2, height - padding * 2);
    context.beginPath();
    context.moveTo(width / 2, padding);
    context.lineTo(width / 2, height - padding);
    context.stroke();
    context.beginPath();
    context.arc(width / 2, height / 2, (height - padding * 2) * CENTRE_CIRCLE_RADIUS / PITCH_WIDTH, 0, Math.PI * 2);
    context.stroke();
    const project = (x: number, z: number): [number, number] => [
      padding + ((x + HALF_LENGTH) / (HALF_LENGTH * 2)) * (width - padding * 2),
      padding + ((z + HALF_WIDTH) / (HALF_WIDTH * 2)) * (height - padding * 2),
    ];
    for (const player of frame.players) {
      if (!player.onPitch) continue;
      const [x, y] = project(player.x, player.z);
      context.beginPath();
      context.arc(x, y, player.id === controlledId ? 7 : 5, 0, Math.PI * 2);
      context.fillStyle = this.teamColors[player.team];
      context.fill();
      context.strokeStyle = player.id === controlledId ? '#ffe969' : '#ffffffaa';
      context.lineWidth = player.id === controlledId ? 3 : 1.5;
      context.stroke();
    }
    const [bx, by] = project(frame.ball.pos.x, frame.ball.pos.z);
    context.beginPath();
    context.arc(bx, by, 4.5, 0, Math.PI * 2);
    context.fillStyle = '#fff';
    context.fill();
    context.strokeStyle = '#101820';
    context.lineWidth = 2;
    context.stroke();
  }

  private showNotice(text: string, goal: boolean): void {
    const notice = element('div', `fl-notice${goal ? ' fl-notice--goal' : ''}`);
    notice.textContent = text;
    this.notices.append(notice);
    window.setTimeout(() => notice.remove(), 3_000);
  }

  dispose(): void {
    this.root.remove();
  }
}

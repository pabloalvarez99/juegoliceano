import type { FormationName, MatchConfig, MatchSnapshot } from '@futbol/core';
import {
  CLUBS,
  CONTROL_ACTIONS,
  FORMATION_NAMES,
  KeyMapStore,
  createTeamSetup,
  getClub,
  getFormation,
  makeTactics,
  type ControlAction,
  type KeyMap,
} from '@futbol/game';
import { MatchLoop } from './matchLoop.js';
import { loadSettings, saveSettings, type AppSettings } from './storage.js';

type Screen = 'home' | 'select' | 'tactics' | 'settings' | 'match';

const ACTION_LABELS: Record<ControlAction, string> = {
  moveUp: 'Mover arriba', moveDown: 'Mover abajo', moveLeft: 'Mover izquierda', moveRight: 'Mover derecha',
  pass: 'Pase raso', lob: 'Pase alto / centro', shoot: 'Tiro', through: 'Pase filtrado', sprint: 'Sprint',
  press: 'Presionar', tackle: 'Entrada', slide: 'Entrada a ras', switchPlayer: 'Cambiar jugador',
};

export class FutbolLibreApp {
  private settings: AppSettings = loadSettings();
  private screen: Screen = 'home';
  private loop: MatchLoop | null = null;
  private keyMapStore = new KeyMapStore(localStorage);
  private keyMap: KeyMap = this.keyMapStore.load();
  private waitingForKey: ControlAction | null = null;
  private matchSnapshot: MatchSnapshot | null = null;
  private possessionTicks = { home: 0, away: 0 };
  private readonly escapeHandler = (event: KeyboardEvent): void => {
    if (event.code === 'Escape' && this.screen === 'match') this.togglePause();
  };

  constructor(private readonly root: HTMLElement) {}

  start(): void {
    window.addEventListener('keydown', this.escapeHandler);
    this.show('home');
  }

  private show(screen: Screen): void {
    if (this.screen === 'match' && screen !== 'match') {
      this.loop?.dispose();
      this.loop = null;
    }
    this.screen = screen;
    if (screen === 'home') this.renderHome();
    if (screen === 'select') this.renderSelection();
    if (screen === 'tactics') this.renderTactics();
    if (screen === 'settings') this.renderSettings();
    if (screen === 'match') void this.renderMatch();
  }

  private shell(content: string, section: string): void {
    this.root.innerHTML = `
      <main class="app-shell" data-screen="${section}">
        <header class="topbar">
          <button class="brand" data-nav="home" aria-label="Volver al inicio">
            <span class="brand-ball" aria-hidden="true"></span>
            <span>FÚTBOL <b>LIBRE</b></span>
          </button>
          <div class="topbar-meta"><span>Temporada cero</span><i></i><span>Juego local</span></div>
        </header>
        ${content}
      </main>`;
    this.root.querySelector<HTMLElement>('[data-nav="home"]')?.addEventListener('click', () => this.show('home'));
  }

  private renderHome(): void {
    this.shell(`
      <section class="hero screen-pad" data-testid="home-screen">
        <div class="hero-copy">
          <p class="eyebrow">FÚTBOL SIN LICENCIAS · PURA PIZARRA</p>
          <h1>Once mentes.<br><em>Un solo equipo.</em></h1>
          <p class="lede">Elige tu club, dibuja tu bloque y juega cada balón. Aquí gana el equipo que mejor ocupa el campo.</p>
          <div class="hero-actions">
            <button class="primary-btn" data-action="start" data-testid="start-game">JUGAR PARTIDO <span>→</span></button>
            <button class="ghost-btn" data-action="settings">AJUSTES</button>
          </div>
          <div class="control-hint"><kbd>WASD</kbd><span>Mover</span><kbd>J</kbd><span>Pasar</span><kbd>L</kbd><span>Tirar</span></div>
        </div>
        <div class="hero-board" aria-label="Vista táctica decorativa">
          <div class="chalk-circle"></div><div class="chalk-mid"></div>
          ${[12, 25, 38, 52, 66, 79, 88, 30, 50, 70, 55].map((top, index) => `<i class="tactic-dot ${index === 10 ? 'accent' : ''}" style="--top:${top}%;--left:${18 + ((index * 31) % 65)}%"></i>`).join('')}
          <span class="board-note">EL BLOQUE<br>SE MUEVE JUNTO</span>
        </div>
      </section>
      <footer class="home-footer"><span>16 clubes ficticios</span><span>5 sistemas tácticos</span><span>Teclado + mando</span></footer>
    `, 'home');
    this.root.querySelector('[data-action="start"]')?.addEventListener('click', () => this.show('select'));
    this.root.querySelector('[data-action="settings"]')?.addEventListener('click', () => this.show('settings'));
  }

  private renderSelection(): void {
    const cards = CLUBS.map((club) => {
      const selectedHome = club.id === this.settings.homeClubId;
      const selectedAway = club.id === this.settings.awayClubId;
      return `<article class="club-card ${selectedHome || selectedAway ? 'selected' : ''}" style="--club:${club.colors.primary};--club2:${club.colors.secondary}">
        <div class="club-kit"><i></i><b>${club.shortName}</b></div>
        <div class="club-info"><h3>${club.name}</h3><p>${club.formation} · Nivel ${club.strength}</p></div>
        <div class="club-pick">
          <button class="side-pick ${selectedHome ? 'active' : ''}" data-home="${club.id}" aria-label="Elegir ${club.name} como local">L</button>
          <button class="side-pick ${selectedAway ? 'active' : ''}" data-away="${club.id}" aria-label="Elegir ${club.name} como visitante">V</button>
        </div>
      </article>`;
    }).join('');
    const home = getClub(this.settings.homeClubId);
    const away = getClub(this.settings.awayClubId);
    this.shell(`
      <section class="screen-pad selection" data-testid="team-selection-screen">
        <div class="section-title"><div><p class="eyebrow">PASO 1 DE 2</p><h1>Elige los clubes</h1></div><p>Marca un equipo local y un visitante. Todos los nombres y plantillas son ficticios.</p></div>
        <div class="versus-strip"><strong style="--club:${home.colors.primary}">${home.shortName}</strong><span>${home.name}</span><b>VS</b><span>${away.name}</span><strong style="--club:${away.colors.primary}">${away.shortName}</strong></div>
        <div class="club-grid">${cards}</div>
        <div class="sticky-actions"><button class="ghost-btn" data-back>ATRÁS</button><button class="primary-btn" data-continue data-testid="continue-to-tactics">EDITAR TÁCTICA <span>→</span></button></div>
      </section>
    `, 'select');
    this.root.querySelectorAll<HTMLElement>('[data-home]').forEach((button) => button.addEventListener('click', () => {
      const id = button.dataset.home;
      if (!id || id === this.settings.awayClubId) return;
      this.settings.homeClubId = id; this.persist(); this.renderSelection();
    }));
    this.root.querySelectorAll<HTMLElement>('[data-away]').forEach((button) => button.addEventListener('click', () => {
      const id = button.dataset.away;
      if (!id || id === this.settings.homeClubId) return;
      this.settings.awayClubId = id; this.persist(); this.renderSelection();
    }));
    this.root.querySelector('[data-back]')?.addEventListener('click', () => this.show('home'));
    this.root.querySelector('[data-continue]')?.addEventListener('click', () => this.show('tactics'));
  }

  private renderTactics(): void {
    const club = getClub(this.settings.homeClubId);
    const formation = getFormation(this.settings.tactics.formation);
    const pins = formation.slots.map((slot) => {
      const offset = this.settings.tactics.slotOffsets[slot.index] ?? { nx: 0, nz: 0 };
      const top = (1 - (slot.nx + offset.nx + 1) / 2) * 100;
      const left = ((slot.nz + offset.nz + 1) / 2) * 100;
      const player = club.players[slot.index];
      return `<button class="player-pin ${slot.index === 0 ? 'keeper' : ''}" data-slot="${slot.index}" style="--top:${top}%;--left:${left}%" title="Arrastrar ${player?.name ?? slot.role}"><b>${player?.shirt ?? slot.index + 1}</b><span>${slot.role}</span></button>`;
    }).join('');
    this.shell(`
      <section class="screen-pad tactics" data-testid="tactics-screen">
        <div class="section-title"><div><p class="eyebrow">PASO 2 DE 2 · ${club.shortName}</p><h1>Ordena tu bloque</h1></div><p>Arrastra jugadores y ajusta cómo responde el equipo cuando cambia el balón.</p></div>
        <div class="tactics-layout">
          <div class="formation-field" data-field><div class="field-lines"></div>${pins}</div>
          <aside class="tactics-panel">
            <label class="select-label">FORMACIÓN<select data-formation>${FORMATION_NAMES.map((name) => `<option ${name === formation.name ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
            ${this.slider('lineHeight', 'Altura defensiva', 'Replegar', 'Adelantar', this.settings.tactics.lineHeight)}
            ${this.slider('pressing', 'Presión', 'Contener', 'Ahogar', this.settings.tactics.pressing)}
            ${this.slider('width', 'Amplitud', 'Cerrar', 'Abrir', this.settings.tactics.width)}
            ${this.slider('tempo', 'Ritmo', 'Pausa', 'Vertical', this.settings.tactics.tempo)}
            <label class="switch-row"><span><b>Trampa del fuera de juego</b><small>La defensa salta como una línea.</small></span><input type="checkbox" data-trap ${this.settings.tactics.offsideTrap ? 'checked' : ''}></label>
            <button class="reset-link" data-reset>Restablecer posiciones</button>
          </aside>
        </div>
        <div class="sticky-actions"><button class="ghost-btn" data-back>ATRÁS</button><button class="primary-btn" data-play data-testid="start-match">SALTAR AL CAMPO <span>→</span></button></div>
      </section>
    `, 'tactics');
    this.bindTactics();
  }

  private slider(key: 'lineHeight' | 'pressing' | 'width' | 'tempo', title: string, low: string, high: string, value: number): string {
    return `<label class="range-row"><span><b>${title}</b><output>${Math.round(value * 100)}</output></span><input type="range" min="0" max="1" step="0.01" value="${value}" data-tactic="${key}"><small><i>${low}</i><i>${high}</i></small></label>`;
  }

  private bindTactics(): void {
    this.root.querySelector<HTMLSelectElement>('[data-formation]')?.addEventListener('change', (event) => {
      this.settings.tactics = makeTactics({ ...this.settings.tactics, formation: (event.currentTarget as HTMLSelectElement).value as FormationName, slotOffsets: {} });
      this.persist(); this.renderTactics();
    });
    this.root.querySelectorAll<HTMLInputElement>('[data-tactic]').forEach((input) => input.addEventListener('input', () => {
      const key = input.dataset.tactic as 'lineHeight' | 'pressing' | 'width' | 'tempo';
      this.settings.tactics = makeTactics({ ...this.settings.tactics, [key]: Number(input.value) });
      const output = input.closest('label')?.querySelector('output'); if (output) output.textContent = String(Math.round(Number(input.value) * 100));
      this.persist();
    }));
    this.root.querySelector<HTMLInputElement>('[data-trap]')?.addEventListener('change', (event) => {
      this.settings.tactics.offsideTrap = (event.currentTarget as HTMLInputElement).checked; this.persist();
    });
    this.root.querySelector('[data-reset]')?.addEventListener('click', () => { this.settings.tactics.slotOffsets = {}; this.persist(); this.renderTactics(); });
    this.root.querySelector('[data-back]')?.addEventListener('click', () => this.show('select'));
    this.root.querySelector('[data-play]')?.addEventListener('click', () => this.show('match'));

    const field = this.root.querySelector<HTMLElement>('[data-field]');
    if (field) this.root.querySelectorAll<HTMLElement>('[data-slot]').forEach((pin) => pin.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      const slotIndex = Number(pin.dataset.slot);
      const slot = getFormation(this.settings.tactics.formation).slots[slotIndex];
      if (!slot) return;
      pin.setPointerCapture(event.pointerId);
      const move = (moveEvent: PointerEvent): void => {
        const rect = field.getBoundingClientRect();
        const nz = Math.max(-0.95, Math.min(0.95, ((moveEvent.clientX - rect.left) / rect.width) * 2 - 1));
        const nx = Math.max(-0.95, Math.min(0.95, 1 - ((moveEvent.clientY - rect.top) / rect.height) * 2));
        this.settings.tactics.slotOffsets[slotIndex] = { nx: nx - slot.nx, nz: nz - slot.nz };
        pin.style.setProperty('--top', `${(1 - (nx + 1) / 2) * 100}%`);
        pin.style.setProperty('--left', `${((nz + 1) / 2) * 100}%`);
      };
      const up = (): void => { pin.removeEventListener('pointermove', move); this.persist(); };
      pin.addEventListener('pointermove', move); pin.addEventListener('pointerup', up, { once: true });
    }));
  }

  private renderSettings(): void {
    this.shell(`
      <section class="screen-pad settings" data-testid="settings-screen">
        <div class="section-title"><div><p class="eyebrow">TU PARTIDO, TUS REGLAS</p><h1>Ajustes</h1></div><p>Las preferencias y teclas se guardan solo en este dispositivo.</p></div>
        <div class="settings-grid">
          <section class="settings-card"><h2>Partido</h2>
            <label>Duración de cada tiempo<select data-half>${[1,3,5].map((n) => `<option value="${n}" ${this.settings.halfMinutes === n ? 'selected' : ''}>${n} minuto${n > 1 ? 's' : ''}</option>`).join('')}</select></label>
            <label>Dificultad<select data-difficulty><option value="easy" ${this.settings.difficulty === 'easy' ? 'selected' : ''}>Amateur</option><option value="normal" ${this.settings.difficulty === 'normal' ? 'selected' : ''}>Profesional</option><option value="hard" ${this.settings.difficulty === 'hard' ? 'selected' : ''}>Leyenda</option></select></label>
          </section>
          <section class="settings-card controls-card"><h2>Teclado</h2><p>Selecciona una acción y pulsa la nueva tecla.</p>
            <div class="key-list">${CONTROL_ACTIONS.map((action) => `<button data-bind="${action}" class="key-bind ${this.waitingForKey === action ? 'listening' : ''}"><span>${ACTION_LABELS[action]}</span><kbd>${this.waitingForKey === action ? '…' : this.keyMap[action][0]?.replace('Key', '')}</kbd></button>`).join('')}</div>
          </section>
        </div>
        <div class="sticky-actions"><button class="primary-btn" data-done>GUARDAR Y VOLVER</button></div>
      </section>
    `, 'settings');
    this.root.querySelector<HTMLSelectElement>('[data-half]')?.addEventListener('change', (event) => { this.settings.halfMinutes = Number((event.currentTarget as HTMLSelectElement).value) as 1 | 3 | 5; this.persist(); });
    this.root.querySelector<HTMLSelectElement>('[data-difficulty]')?.addEventListener('change', (event) => { this.settings.difficulty = (event.currentTarget as HTMLSelectElement).value as AppSettings['difficulty']; this.persist(); });
    this.root.querySelectorAll<HTMLElement>('[data-bind]').forEach((button) => button.addEventListener('click', () => {
      this.waitingForKey = button.dataset.bind as ControlAction; this.renderSettings();
      window.addEventListener('keydown', this.captureBinding, { once: true });
    }));
    this.root.querySelector('[data-done]')?.addEventListener('click', () => this.show('home'));
  }

  private readonly captureBinding = (event: KeyboardEvent): void => {
    event.preventDefault();
    if (!this.waitingForKey) return;
    this.keyMap[this.waitingForKey] = [event.code];
    this.keyMap = this.keyMapStore.save(this.keyMap);
    this.waitingForKey = null;
    this.renderSettings();
  };

  private async renderMatch(): Promise<void> {
    const home = getClub(this.settings.homeClubId);
    const away = getClub(this.settings.awayClubId);
    this.shell(`
      <section class="match-screen" data-testid="match-screen">
        <div class="scorebar"><span class="team-chip"><i style="--club:${home.colors.primary}"></i>${home.shortName}</span><strong><b data-home-score>0</b><small data-clock>00:00</small><b data-away-score>0</b></strong><span class="team-chip away">${away.shortName}<i style="--club:${away.colors.primary}"></i></span></div>
        <button class="pause-button" data-pause aria-label="Pausar partido">Ⅱ</button>
        <div class="match-stage">
          <div class="stadium-glow"></div><div class="broadcast-field"><div class="render-mount" data-render-mount></div></div>
          <div class="radar" data-radar></div>
          <div class="power-wrap"><span>POTENCIA</span><div class="power-track"><i data-power></i></div></div>
          <div class="match-help"><span><kbd>J</kbd> Pase</span><span><kbd>K</kbd> Filtrado</span><span><kbd>I</kbd> Centro</span><span><kbd>L</kbd> Tiro</span><span><kbd>Q</kbd> Cambiar</span></div>
        </div>
        <div class="match-overlay" data-overlay hidden></div>
      </section>
    `, 'match');
    const config: MatchConfig = {
      home: createTeamSetup(home, 'home', this.settings.tactics.formation),
      away: createTeamSetup(away, 'away'),
      halfLengthMs: this.settings.halfMinutes * 60_000,
      seed: 20260823,
    };
    this.possessionTicks = { home: 0, away: 0 };
    this.loop = new MatchLoop(config, this.settings.tactics, this.settings.difficulty, {
      onFrame: (snapshot, power, controlledId) => this.updateMatchHud(snapshot, power, controlledId),
      onHalfTime: (snapshot) => this.showMatchOverlay('half', snapshot),
      onFullTime: (snapshot) => this.showMatchOverlay('full', snapshot),
    });
    this.root.querySelector('[data-pause]')?.addEventListener('click', () => this.togglePause());
    const mount = this.root.querySelector<HTMLElement>('[data-render-mount]');
    if (mount) await this.loop.start(mount);
  }

  private updateMatchHud(snapshot: MatchSnapshot, power: number, controlledId: string | null): void {
    this.matchSnapshot = snapshot;
    const mount = this.root.querySelector<HTMLElement>('[data-render-mount]');
    if (mount) {
      mount.dataset.matchTick = String(snapshot.tick);
      mount.dataset.matchClockMs = String(snapshot.clockMs);
      mount.dataset.matchPhase = snapshot.phase;
      mount.dataset.ballX = snapshot.ball.pos.x.toFixed(3);
      mount.dataset.ballZ = snapshot.ball.pos.z.toFixed(3);
      mount.dataset.ballOwner = snapshot.ball.ownerId ?? '';
      mount.dataset.possession = snapshot.possession ?? '';
      mount.dataset.controlledId = controlledId ?? '';
    }
    if (!this.loop?.isPaused && snapshot.possession) this.possessionTicks[snapshot.possession]++;
    const homeScore = this.root.querySelector('[data-home-score]'); if (homeScore) homeScore.textContent = String(snapshot.score.home);
    const awayScore = this.root.querySelector('[data-away-score]'); if (awayScore) awayScore.textContent = String(snapshot.score.away);
    const seconds = Math.floor(snapshot.clockMs / 1000);
    const clock = this.root.querySelector('[data-clock]'); if (clock) clock.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    const bar = this.root.querySelector<HTMLElement>('[data-power]'); if (bar) bar.style.width = `${power * 100}%`;
    const radar = this.root.querySelector<HTMLElement>('[data-radar]');
    if (radar && snapshot.tick % 3 === 0) {
      radar.innerHTML = snapshot.players.map((player) => `<i class="radar-player ${player.team} ${player.id === controlledId ? 'controlled' : ''}" style="--x:${(player.pos.z / 68 + 0.5) * 100}%;--y:${(0.5 - player.pos.x / 105) * 100}%"></i>`).join('') + `<b class="radar-ball" style="--x:${(snapshot.ball.pos.z / 68 + 0.5) * 100}%;--y:${(0.5 - snapshot.ball.pos.x / 105) * 100}%"></b>`;
    }
  }

  private togglePause(): void {
    if (!this.loop || this.matchSnapshot?.phase === 'full-time') return;
    if (this.loop.isPaused) { this.hideOverlay(); this.loop.resume(); }
    else { this.loop.pause(); this.showMatchOverlay('pause', this.matchSnapshot); }
  }

  private showMatchOverlay(kind: 'pause' | 'half' | 'full', snapshot: MatchSnapshot | null): void {
    const overlay = this.root.querySelector<HTMLElement>('[data-overlay]');
    if (!overlay) return;
    const total = this.possessionTicks.home + this.possessionTicks.away || 1;
    const homePossession = Math.round(this.possessionTicks.home / total * 100);
    if (kind === 'pause') overlay.innerHTML = `<div class="overlay-card" data-testid="pause-screen"><p class="eyebrow">PARTIDO DETENIDO</p><h2>Pausa</h2><button class="primary-btn" data-resume>CONTINUAR</button><button class="ghost-btn" data-restart>VOLVER AL INICIO</button></div>`;
    if (kind === 'half') overlay.innerHTML = `<div class="overlay-card" data-testid="half-time-screen"><p class="eyebrow">45 MINUTOS</p><h2>Medio tiempo</h2><strong class="final-score">${snapshot?.score.home ?? 0} — ${snapshot?.score.away ?? 0}</strong><p>Posesión local ${homePossession}%</p><button class="primary-btn" data-resume>JUGAR SEGUNDO TIEMPO</button></div>`;
    if (kind === 'full') overlay.innerHTML = `<div class="overlay-card final" data-testid="full-time-screen"><p class="eyebrow">FINAL DEL PARTIDO</p><h2>${(snapshot?.score.home ?? 0) === (snapshot?.score.away ?? 0) ? 'Todo quedó igual' : 'Partido terminado'}</h2><strong class="final-score">${snapshot?.score.home ?? 0} — ${snapshot?.score.away ?? 0}</strong><div class="stat-row"><span>Posesión</span><b>${homePossession}% · ${100 - homePossession}%</b></div><div class="stat-row"><span>Tiempo jugado</span><b>${Math.floor((snapshot?.clockMs ?? 0) / 60_000)} min</b></div><button class="primary-btn" data-restart>NUEVO PARTIDO</button></div>`;
    overlay.hidden = false;
    overlay.querySelector('[data-resume]')?.addEventListener('click', () => { this.hideOverlay(); this.loop?.resume(); });
    overlay.querySelector('[data-restart]')?.addEventListener('click', () => this.show('home'));
  }

  private hideOverlay(): void {
    const overlay = this.root.querySelector<HTMLElement>('[data-overlay]'); if (overlay) overlay.hidden = true;
  }

  private persist(): void { saveSettings(this.settings); }
}

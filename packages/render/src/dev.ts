import { DT } from '@futbol/core';
import type { CameraMode, MatchSnapshot, Renderer } from '@futbol/core';
import { createStubEngine, createStubTeams } from '../../core/src/stub.js';
import { createRenderer } from './index.js';

declare global {
  interface Window {
    __futbolRenderer?: Renderer;
    __futbolReady?: boolean;
    __futbolSetCamera?: (mode: CameraMode) => void;
  }
}

const host = document.querySelector<HTMLElement>('#app');
if (!host) throw new Error('No se encontró el contenedor del partido.');

const teams = createStubTeams();
const config = {
  ...teams,
  halfLengthMs: 5 * 60 * 1000,
  seed: 2010,
};
const engine = createStubEngine(config);
const renderer = createRenderer();
await renderer.mount(host, config);
renderer.setControlledPlayer(config.home.players[9]?.id ?? null);

let previous: MatchSnapshot = engine.snapshot();
let next: MatchSnapshot = engine.step(new Map());
let accumulator = 0;
let last = performance.now();

function frame(now: number): void {
  accumulator += Math.min(100, now - last);
  last = now;
  while (accumulator >= DT * 1000) {
    previous = next;
    next = engine.step(new Map());
    accumulator -= DT * 1000;
  }
  renderer.render(previous, next, accumulator / (DT * 1000));
  window.__futbolReady = true;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const setCamera = (mode: CameraMode): void => {
  renderer.setCamera(mode);
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-camera]')) {
    button.classList.toggle('is-active', button.dataset.camera === mode);
  }
};
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-camera]')) {
  button.addEventListener('click', () => setCamera(button.dataset.camera as CameraMode));
}

const observer = new ResizeObserver(([entry]) => {
  if (!entry) return;
  renderer.resize(entry.contentRect.width, entry.contentRect.height);
});
observer.observe(host);
window.__futbolRenderer = renderer;
window.__futbolSetCamera = setCamera;

window.addEventListener('beforeunload', () => {
  observer.disconnect();
  renderer.dispose();
});

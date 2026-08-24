import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const screenshotsDir = path.join(packageDir, 'screenshots');
await mkdir(screenshotsDir, { recursive: true });

const server = spawn('pnpm', ['exec', 'vite', '--host', '127.0.0.1'], {
  cwd: packageDir,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, NO_COLOR: '1' },
});
let serverOutput = '';
server.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
server.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });

async function waitForServer() {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Vite ended early:\n${serverOutput}`);
    try {
      const response = await fetch('http://127.0.0.1:5183/?smoke=1');
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Vite did not start:\n${serverOutput}`);
}

let browser;
try {
  await waitForServer();
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));
  await page.goto('http://127.0.0.1:5183/?smoke=1', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__futbolReady === true, null, { timeout: 15_000 });
  await page.waitForTimeout(2_500);

  const pixels = await page.evaluate(() => {
    const canvas = document.querySelector('canvas.fl-canvas');
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Three.js canvas missing');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) throw new Error('WebGL context missing');
    const sampleWidth = Math.min(canvas.width, 640);
    const sampleHeight = Math.min(canvas.height, 360);
    const data = new Uint8Array(sampleWidth * sampleHeight * 4);
    gl.readPixels(0, 0, sampleWidth, sampleHeight, gl.RGBA, gl.UNSIGNED_BYTE, data);
    let sum = 0;
    let sumSquares = 0;
    let lit = 0;
    for (let index = 0; index < data.length; index += 4) {
      const luminance = data[index] * 0.2126 + data[index + 1] * 0.7152 + data[index + 2] * 0.0722;
      sum += luminance;
      sumSquares += luminance * luminance;
      if (luminance > 15) lit += 1;
    }
    const count = data.length / 4;
    const mean = sum / count;
    return { mean, variance: sumSquares / count - mean * mean, litRatio: lit / count };
  });
  if (pixels.mean < 12 || pixels.variance < 40 || pixels.litRatio < 0.2) {
    throw new Error(`Canvas appears black or blank: ${JSON.stringify(pixels)}`);
  }
  await page.screenshot({ path: path.join(screenshotsDir, 'vista-general.png') });

  await page.evaluate(() => window.__futbolSetCamera?.('celebration'));
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: path.join(screenshotsDir, 'primer-plano-jugador.png') });

  await page.evaluate(() => window.__futbolSetCamera?.('broadcast'));
  await page.waitForTimeout(1_100);
  await page.screenshot({ path: path.join(screenshotsDir, 'hud-completo.png') });

  if (errors.length > 0) throw new Error(`Browser errors:\n${errors.join('\n')}`);
  process.stdout.write(`Smoke passed. Canvas ${JSON.stringify(pixels)}. Screenshots saved in ${screenshotsDir}.\n`);
} finally {
  await browser?.close();
  server.kill('SIGTERM');
  await new Promise((resolve) => {
    if (server.exitCode !== null) resolve();
    else server.once('exit', resolve);
    setTimeout(resolve, 2_000);
  });
}

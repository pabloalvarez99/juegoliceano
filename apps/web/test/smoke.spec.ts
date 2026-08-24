import { expect, test } from '@playwright/test';

test('inicio a partido sin errores de consola', async ({ page }) => {
  test.setTimeout(45_000);
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await expect(page.getByTestId('home-screen')).toBeVisible();
  await page.screenshot({ path: 'screenshots/01-inicio.png', fullPage: true });

  await page.getByTestId('start-game').click();
  await expect(page.getByTestId('team-selection-screen')).toBeVisible();
  await page.screenshot({ path: 'screenshots/02-seleccion.png', fullPage: true });

  await page.getByTestId('continue-to-tactics').click();
  await expect(page.getByTestId('tactics-screen')).toBeVisible();
  await page.screenshot({ path: 'screenshots/03-tactica.png', fullPage: true });

  await page.getByTestId('start-match').click();
  await expect(page.getByTestId('match-screen')).toBeVisible();
  const mount = page.locator('[data-render-mount]');
  const canvas = page.locator('canvas.fl-canvas');
  const radar = page.locator('canvas.fl-radar');
  await expect(canvas).toBeVisible();
  await expect(page.locator('.fl-hud')).toBeVisible();

  await expect(mount).toHaveAttribute('data-match-phase', 'kickoff');
  await expect(mount).toHaveAttribute('data-ball-x', '0.000');
  await expect(mount).toHaveAttribute('data-ball-z', '0.000');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'screenshots/04-partido-real-kickoff.png', fullPage: true });

  await expect(mount).toHaveAttribute('data-match-phase', 'open-play', { timeout: 8_000 });
  await expect.poll(() => mount.getAttribute('data-ball-owner'), { timeout: 12_000 }).toBeTruthy();
  const ownerBefore = await mount.getAttribute('data-ball-owner');
  for (let i = 0; i < 11 && (await mount.getAttribute('data-controlled-id')) !== ownerBefore; i += 1) {
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(75);
  }
  if ((await mount.getAttribute('data-controlled-id')) === ownerBefore) {
    await page.keyboard.down('KeyJ');
    await page.waitForTimeout(450);
    await page.keyboard.up('KeyJ');
  }
  const samples: Array<{ clock: number; x: number; z: number; owner: string; cameraX: number; cameraZ: number; targetX: number; targetZ: number }> = [];
  for (let i = 0; i < 12; i += 1) {
    samples.push(await mount.evaluate((element) => {
      const canvas = element.querySelector<HTMLCanvasElement>('canvas.fl-canvas');
      return {
        clock: Number(element.dataset.matchClockMs ?? 0),
        x: Number(element.dataset.ballX ?? 0),
        z: Number(element.dataset.ballZ ?? 0),
        owner: element.dataset.ballOwner ?? '',
        cameraX: Number(canvas?.dataset.cameraX ?? 0),
        cameraZ: Number(canvas?.dataset.cameraZ ?? 0),
        targetX: Number(canvas?.dataset.cameraTargetX ?? 0),
        targetZ: Number(canvas?.dataset.cameraTargetZ ?? 0),
      };
    }));
    await page.waitForTimeout(250);
  }
  const first = samples[0]!;
  const last = samples.at(-1)!;
  expect(last.clock).toBeGreaterThan(first.clock);
  expect(Math.hypot(last.x - first.x, last.z - first.z)).toBeGreaterThan(0.5);
  expect(new Set(samples.map((sample) => sample.owner).filter(Boolean)).size).toBeGreaterThan(0);
  expect(Math.hypot(last.cameraX - first.cameraX, last.cameraZ - first.cameraZ)).toBeGreaterThan(0.1);
  expect(Math.hypot(last.targetX - last.x, last.targetZ - last.z)).toBeLessThan(15);
  const radarBefore = await radar.evaluate((element) => (element as HTMLCanvasElement).toDataURL());
  await page.waitForTimeout(350);
  const radarAfter = await radar.evaluate((element) => (element as HTMLCanvasElement).toDataURL());
  expect(radarAfter).not.toBe(radarBefore);
  await expect(page.locator('.fl-clock')).not.toHaveText('1T  00:00');
  await expect(page.locator('[data-home-score]')).toBeVisible();
  await expect.poll(() => mount.getAttribute('data-ball-owner'), { timeout: 8_000 }).not.toBe(ownerBefore);
  await page.screenshot({ path: 'screenshots/05-partido-real-open-play.png', fullPage: true });

  const fps = await page.evaluate(() => new Promise<number>((resolve) => {
    const started = performance.now();
    let frames = 0;
    const sample = (now: number): void => {
      frames += 1;
      if (now - started >= 2_000) resolve(frames * 1_000 / (now - started));
      else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
  console.log(`real-match-fps=${fps.toFixed(1)}`);
  expect(errors).toEqual([]);
});

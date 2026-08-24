import { expect, test } from '@playwright/test';

test('inicio a partido sin errores de consola', async ({ page }) => {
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
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'screenshots/04-partido.png', fullPage: true });
  expect(errors).toEqual([]);
});

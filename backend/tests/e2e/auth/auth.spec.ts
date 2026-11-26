import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test.describe('Clerk authentication', () => {
  test('landing page exposes Clerk sign-in and sign-up actions', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Fast, secure chat for teams and friends.' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Sign Up' })).toBeVisible({ timeout: 15_000 });
  });

  test('protected routes redirect unauthenticated users', async ({ page }) => {
    await page.goto('/app/conversations');
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
    await expect(
      page.getByRole('heading', {
        name: 'Fast, secure chat for teams and friends.',
      }),
    ).toBeVisible();
  });

  test('authenticated storage state persists across refresh', async ({ browser }) => {
    const state = process.env.E2E_AUTH_STATE_A;
    test.skip(!state || !fs.existsSync(path.resolve(state || '')), 'Set E2E_AUTH_STATE_A to a Clerk Playwright storage state');

    const context = await browser.newContext({
      baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
      storageState: path.resolve(state!),
    });
    const page = await context.newPage();
    await page.goto('/app/conversations');
    await expect(page).toHaveURL(/\/app\/conversations/);
    await page.reload();
    await expect(page).toHaveURL(/\/app\/conversations/);
    await context.close();
  });
});

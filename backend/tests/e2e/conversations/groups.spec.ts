import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test('authenticated users can open group management', async ({ browser }) => {
  const state = process.env.E2E_AUTH_STATE_A;
  test.skip(!state || !fs.existsSync(path.resolve(state || '')), 'Set E2E_AUTH_STATE_A to a Clerk Playwright storage state');

  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    storageState: path.resolve(state!),
  });
  const page = await context.newPage();
  await page.goto('/app/groups', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/app\/groups$/);
  await expect(page.getByRole('heading', { name: 'Groups' })).toBeVisible();
  await expect(page.getByPlaceholder('Search groups by name')).toBeVisible();
  await page.locator('button.create-group').click();
  await expect(page.getByRole('dialog', { name: 'Create group' })).toBeVisible();
  await context.close();
});

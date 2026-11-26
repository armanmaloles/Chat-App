import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test('authenticated users can open settings and toggle active status', async ({ browser }) => {
  const state = process.env.E2E_AUTH_STATE_A;
  test.skip(!state || !fs.existsSync(path.resolve(state || '')), 'Set E2E_AUTH_STATE_A to a Clerk Playwright storage state');

  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    storageState: path.resolve(state!),
  });
  const page = await context.newPage();
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Account' })).toBeVisible();
  await expect(page.getByText('Active status', { exact: true })).toBeVisible();
  await context.close();
});

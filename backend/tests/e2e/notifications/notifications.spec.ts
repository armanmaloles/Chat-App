import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test('notification bell opens and exposes filters', async ({ browser }) => {
  const state = process.env.E2E_AUTH_STATE_A;
  test.skip(!state || !fs.existsSync(path.resolve(state || '')), 'Set E2E_AUTH_STATE_A to a Clerk Playwright storage state');

  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    storageState: path.resolve(state!),
  });
  const page = await context.newPage();
  await page.goto('/app/conversations');
  await page.getByRole('button', { name: 'Notifications' }).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'All' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chats' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Groups' })).toBeVisible();
  await context.close();
});

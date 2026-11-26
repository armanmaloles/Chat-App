import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test('authenticated users can load and search conversations', async ({ browser }) => {
  const state = process.env.E2E_AUTH_STATE_A;
  test.skip(!state || !fs.existsSync(path.resolve(state || '')), 'Set E2E_AUTH_STATE_A to a Clerk Playwright storage state');

  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    storageState: path.resolve(state!),
  });
  const page = await context.newPage();
  await page.goto('/app/conversations');
  await expect(page.getByRole('heading', { name: 'Conversations' })).toBeVisible();

  const search = page.getByPlaceholder('Search users by name or email');
  await expect(search).toBeVisible({ timeout: 15_000 });
  await search.fill('__no-such-user__');
  await expect(search).toHaveValue('__no-such-user__');
  await expect(
    page
      .locator('.user-list__item--clickable')
      .filter({ hasText: '__no-such-user__' }),
  ).toHaveCount(0);
  await context.close();
});

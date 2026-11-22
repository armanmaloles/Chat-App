import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test('conversation message input prevents empty sends', async ({ browser }) => {
  const state = process.env.E2E_AUTH_STATE_A;
  test.skip(!state || !fs.existsSync(path.resolve(state || '')), 'Set E2E_AUTH_STATE_A to a Clerk Playwright storage state');

  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    storageState: path.resolve(state!),
  });
  const page = await context.newPage();
  await page.goto('/app/conversations');

  const conversationLinks = page.locator('a[href^="/app/chat/"]');
  test.skip(await conversationLinks.count() === 0, 'No existing private conversation is available');
  await conversationLinks.first().click();

  const input = page.getByPlaceholder('Type a message...');
  await expect(input).toBeVisible();
  await input.fill('   ');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(input).toHaveValue('   ');
  await context.close();
});

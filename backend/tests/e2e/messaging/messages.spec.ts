import { test, expect } from '@playwright/test';
import path from 'node:path';

test('conversation message input prevents empty sends', async ({ browser }) => {
  const state = process.env.E2E_AUTH_STATE_A;
  const userBEmail = process.env.E2E_TEST_USER_B_EMAIL!;

  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    storageState: path.resolve(state!),
  });
  const page = await context.newPage();
  await page.goto('/app/conversations');

  await page.getByPlaceholder('Search users by name or email').fill(userBEmail);
  const userResult = page.locator('.user-list__item--clickable');
  await expect(userResult).toHaveCount(1);
  await userResult.click();
  await page.waitForURL(/\/app\/chat\//);

  const input = page.getByPlaceholder('Type a message...');
  await expect(input).toBeVisible();
  await input.fill('   ');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(input).toHaveValue('   ');
  await context.close();
});

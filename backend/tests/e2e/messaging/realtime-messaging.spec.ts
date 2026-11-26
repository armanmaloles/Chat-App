import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test('two Clerk contexts receive a real Socket.IO message', async ({ browser }) => {
  const stateA = process.env.E2E_AUTH_STATE_A;
  const stateB = process.env.E2E_AUTH_STATE_B;
  const userBEmail = process.env.E2E_TEST_USER_B_EMAIL;
  test.skip(
    !stateA || !stateB || !userBEmail ||
      !fs.existsSync(path.resolve(stateA)) ||
      !fs.existsSync(path.resolve(stateB)),
    'Configure E2E_AUTH_STATE_A/B and E2E_TEST_USER_B_NAME',
  );

  const baseURL = process.env.E2E_BASE_URL || 'http://localhost:5173';
  const contextA = await browser.newContext({
    baseURL,
    storageState: path.resolve(stateA!),
  });
  const contextB = await browser.newContext({
    baseURL,
    storageState: path.resolve(stateB!),
  });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  await pageA.goto('/app/conversations', { waitUntil: 'domcontentloaded' });
  await pageA.getByPlaceholder('Search users by name or email').fill(userBEmail!);
  const userResult = pageA.locator('.user-list__item--clickable');
  await expect(userResult).toHaveCount(1);
  await userResult.click();
  await pageA.waitForURL(/\/app\/chat\//);

  await pageB.goto('/app/conversations');
  await expect(pageB.getByRole('heading', { name: 'Conversations' })).toBeVisible({
    timeout: 15_000,
  });
  await pageB.goto(pageA.url());
  await expect(pageB).toHaveURL(pageA.url());
  await expect(pageB.getByPlaceholder('Type a message...')).toBeVisible({
    timeout: 15_000,
  });
  const content = `E2E realtime ${Date.now()}`;
  await pageA.getByPlaceholder('Type a message...').fill(content);
  await pageA.getByRole('button', { name: 'Send message' }).click();
  await expect(pageB.getByText(content, { exact: true })).toBeVisible({ timeout: 15_000 });

  await contextA.close();
  await contextB.close();
});

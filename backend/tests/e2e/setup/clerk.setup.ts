import fs from 'node:fs';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { clerk, clerkSetup } from '@clerk/testing/playwright';

export default async function setupClerkSessions() {
  const publishableKey =
    process.env.CLERK_PUBLISHABLE_KEY ||
    process.env.VITE_CLERK_PUBLISHABLE_KEY;
  const secretKey = process.env.CLERK_SECRET_KEY;

  if (!publishableKey || !secretKey) {
    throw new Error(
      'CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY are required for E2E setup',
    );
  }

  await clerkSetup({ publishableKey, secretKey });

  const accounts = [
    {
      email: process.env.E2E_TEST_USER_A_EMAIL,
      state: process.env.E2E_AUTH_STATE_A,
    },
    {
      email: process.env.E2E_TEST_USER_B_EMAIL,
      state: process.env.E2E_AUTH_STATE_B,
    },
  ];

  if (accounts.some((account) => !account.email || !account.state)) {
    throw new Error(
      'Configure E2E_TEST_USER_A_EMAIL, E2E_TEST_USER_B_EMAIL, E2E_AUTH_STATE_A, and E2E_AUTH_STATE_B',
    );
  }

  const browser = await chromium.launch();
  const baseURL = process.env.E2E_BASE_URL || 'http://localhost:5173';

  try {
    for (const account of accounts) {
      const context = await browser.newContext({ baseURL });
      const page = await context.newPage();

      await page.goto('/');
      const userSyncResponsePromise = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/users/upsert') &&
          response.request().method() === 'POST',
      );
      await clerk.signIn({
        page,
        emailAddress: account.email!,
      });
      const userSyncResponse = await userSyncResponsePromise;
      if (!userSyncResponse.ok()) {
        throw new Error(
          `Failed to sync E2E user: ${userSyncResponse.status()} ${userSyncResponse.statusText()}`,
        );
      }

      await page.goto('/app/conversations');
      await expect(page).toHaveURL(/\/app\/conversations/);

      fs.mkdirSync(path.dirname(path.resolve(account.state!)), {
        recursive: true,
      });
      await context.storageState({ path: path.resolve(account.state!) });
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

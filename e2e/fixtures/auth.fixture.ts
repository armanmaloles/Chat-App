import { test as base, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

type AuthFixtures = {
  authenticatedPage: import('@playwright/test').Page;
};

export const test = base.extend<AuthFixtures>({
  authenticatedPage: async ({ browser }, use) => {
    const statePath = process.env.E2E_AUTH_STATE_A;
    if (!statePath || !fs.existsSync(path.resolve(statePath))) {
      await use(null as unknown as import('@playwright/test').Page);
      return;
    }

    const context = await browser.newContext({ storageState: path.resolve(statePath) });
    const page = await context.newPage();
    await use(page);
    await context.close();
  },
});

export { expect };

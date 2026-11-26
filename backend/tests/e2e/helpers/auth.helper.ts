import type { BrowserContext, Page } from '@playwright/test';
import fs from 'node:fs';

export function authStatePath(key: 'A' | 'B'): string | undefined {
  const configured = process.env[`E2E_AUTH_STATE_${key}`];
  if (!configured) return undefined;
  return fs.existsSync(configured) ? configured : undefined;
}

export async function openAuthenticatedPage(
  context: BrowserContext,
  stateKey: 'A' | 'B',
): Promise<Page> {
  const state = authStatePath(stateKey);
  if (!state) throw new Error(`Missing Clerk Playwright storage state for user ${stateKey}`);
  const page = await context.newPage();
  await page.goto('/app/conversations');
  return page;
}

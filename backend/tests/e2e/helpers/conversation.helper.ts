import type { Page } from '@playwright/test';

export async function searchAndOpenUser(page: Page, name: string) {
  await page.goto('/app/conversations');
  const search = page.getByPlaceholder('Search users by name or email');
  await search.fill(name);
  await page.getByText(name, { exact: true }).click();
  await page.waitForURL(/\/app\/chat\//);
}

export async function openGroups(page: Page) {
  await page.goto('/app/groups');
  await page.getByRole('heading', { name: 'Groups' }).waitFor();
}

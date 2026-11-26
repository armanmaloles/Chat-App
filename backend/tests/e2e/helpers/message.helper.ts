import type { Page } from '@playwright/test';

export async function sendMessage(page: Page, content: string) {
  const input = page.getByPlaceholder('Type a message...');
  await input.fill(content);
  await page.getByRole('button', { name: 'Send message' }).click();
  await page.getByText(content, { exact: true }).waitFor();
}

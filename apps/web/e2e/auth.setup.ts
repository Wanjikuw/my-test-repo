import { test as setup, expect } from '@playwright/test';

setup('sign in once', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(process.env.E2E_EMAIL!);
  await page.getByLabel('Password').fill(process.env.E2E_PASSWORD!);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page).toHaveURL(/check/);
  await page.context().storageState({ path: 'e2e/.auth/user.json' });
});

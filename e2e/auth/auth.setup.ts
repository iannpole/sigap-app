import fs from 'node:fs';
import path from 'node:path';
import { test as setup, expect } from '@playwright/test';
import { ADMIN_STORAGE_STATE_PATH, getAdminCredentials } from '../fixtures/env';
import { clearTestRateLimits } from '../fixtures/db';
import { waitForSplashDone } from '../fixtures/test';

setup('authenticate admin test account and persist storage state', async ({ page, context }) => {
  await clearTestRateLimits();

  const { username, password } = getAdminCredentials();
  await page.goto('/admin/login');
  await waitForSplashDone(page);

  await expect(page.getByRole('heading', { name: 'Masuk panel admin' })).toBeVisible();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Masuk' }).click();

  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  const cookies = await context.cookies();
  const adminCookie = cookies.find((c) => c.name === 'sigap_admin');
  expect(adminCookie, 'Cookie HttpOnly sigap_admin harus diset oleh server').toBeDefined();
  expect(adminCookie?.httpOnly).toBe(true);

  fs.mkdirSync(path.dirname(ADMIN_STORAGE_STATE_PATH), { recursive: true });
  await context.storageState({ path: ADMIN_STORAGE_STATE_PATH });
});

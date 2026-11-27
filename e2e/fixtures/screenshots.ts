import fs from 'node:fs';
import path from 'node:path';
import type { Page, TestInfo } from '@playwright/test';

const SCREENSHOT_ROOT = path.resolve(process.cwd(), 'reports', 'screenshots');

function sanitize(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
}

/**
 * Menyimpan screenshot untuk skenario penting ke reports/screenshots/<project>/<slug>.png
 * dan melampirkannya ke laporan HTML Playwright.
 */
export async function captureScenarioScreenshot(
  page: Page,
  testInfo: TestInfo,
  slug: string,
  options: { fullPage?: boolean } = {}
): Promise<string> {
  const projectDir = path.join(SCREENSHOT_ROOT, sanitize(testInfo.project.name || 'default'));
  fs.mkdirSync(projectDir, { recursive: true });
  const filePath = path.join(projectDir, `${sanitize(slug)}.png`);

  await page.screenshot({
    path: filePath,
    fullPage: options.fullPage ?? false,
    animations: 'disabled',
  });

  await testInfo.attach(`screenshot-${slug}`, {
    path: filePath,
    contentType: 'image/png',
  });

  return filePath;
}

import { defineConfig, devices } from '@playwright/test';
import { assertSafeTestDatabase, detectBravePath } from './e2e/fixtures/env';

const testEnv = assertSafeTestDatabase();
const baseURL = testEnv.PLAYWRIGHT_BASE_URL;
const parsedUrl = new URL(baseURL);
const host = parsedUrl.hostname || 'localhost';
const port = parsedUrl.port || '3100';
const bravePath = testEnv.BRAVE_EXECUTABLE_PATH || detectBravePath();

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 1,
  workers: 1,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },

  outputDir: 'test-results',

  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/html', open: 'never' }],
    ['json', { outputFile: 'reports/json/results.json' }],
    ['junit', { outputFile: 'reports/junit/results.xml' }],
  ],

  use: {
    baseURL,
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },

  webServer: {
    command: 'node e2e/fixtures/start-server.mjs',
    url: `${baseURL}/api/kategori`,
    timeout: 180_000,
    reuseExistingServer: process.env.PLAYWRIGHT_REUSE_SERVER === '1',
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      ...process.env,
      DATABASE_URL: testEnv.DATABASE_URL,
      DIRECT_URL: testEnv.DIRECT_URL,
      JWT_SECRET: testEnv.JWT_SECRET,
      APP_ORIGIN: baseURL,
      HOSTNAME: host,
      PORT: port,
    },
  },

  projects: [
    {
      name: 'auth-setup',
      testMatch: /auth\/auth\.setup\.ts/,
      use: {
        ...devices['Desktop Chrome'],
      },
    },
    {
      name: 'chromium',
      dependencies: ['auth-setup'],
      testIgnore: /auth\/auth\.setup\.ts/,
      use: {
        ...devices['Desktop Chrome'],
      },
    },
    {
      name: 'mobile-chrome',
      dependencies: ['auth-setup'],
      testIgnore: /auth\/auth\.setup\.ts/,
      use: {
        ...devices['Pixel 5'],
      },
    },
    {
      name: 'brave',
      dependencies: ['auth-setup'],
      testIgnore: /auth\/auth\.setup\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: bravePath ? { executablePath: bravePath } : undefined,
      },
    },
    {
      name: 'firefox',
      dependencies: ['auth-setup'],
      testIgnore: /auth\/auth\.setup\.ts/,
      use: {
        ...devices['Desktop Firefox'],
      },
    },
    {
      name: 'webkit',
      dependencies: ['auth-setup'],
      testIgnore: /auth\/auth\.setup\.ts/,
      use: {
        ...devices['Desktop Safari'],
      },
    },
  ],
});

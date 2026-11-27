import { publicTest as test, expect } from '../fixtures/test';
import { getAdminCredentials, getBaseUrl } from '../fixtures/env';
import { clearTestRateLimits } from '../fixtures/db';
import { captureScenarioScreenshot } from '../fixtures/screenshots';

test.describe.configure({ mode: 'serial' });

test.describe('Authentication & Authorization', () => {
  test.beforeEach(async () => {
    await clearTestRateLimits();
  });

  test.afterAll(async () => {
    await clearTestRateLimits();
  });

  test('redirects unauthenticated visitors from protected admin routes to /admin/login', async ({
    page,
    waitAppReady,
  }) => {
    for (const route of ['/admin', '/admin/lokasi', '/admin/beranda', '/admin/footer']) {
      await page.goto(route);
      await waitAppReady(page);
      await expect(page).toHaveURL(/\/admin\/login$/);
      await expect(page.getByRole('heading', { name: 'Masuk panel admin' })).toBeVisible();
    }
  });

  test('shows validation error when submitting empty login credentials', async ({
    page,
    waitAppReady,
  }) => {
    await page.goto('/admin/login');
    await waitAppReady(page);

    await page.getByRole('button', { name: 'Masuk' }).click();

    await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText(
      'username dan password wajib diisi'
    );
    await expect(page).toHaveURL(/\/admin\/login$/);
  });

  test('rejects invalid credentials with generic error without leaking valid usernames', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    await page.goto('/admin/login');
    await waitAppReady(page);

    await page.getByLabel('Username').fill('e2e_unknown_user');
    await page.getByLabel('Password').fill('WrongPassword!123');
    await page.getByRole('button', { name: 'Masuk' }).click();

    await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText(
      'Username atau password salah'
    );
    await expect(page).toHaveURL(/\/admin\/login$/);

    await captureScenarioScreenshot(page, testInfo, 'auth-login-invalid');
  });

  test('logs in with valid test admin credentials, sets HttpOnly SameSite=Strict cookie, and logs out cleanly', async ({
    page,
    context,
    waitAppReady,
  }, testInfo) => {
    const { username, password } = getAdminCredentials();

    await page.goto('/admin/login');
    await waitAppReady(page);

    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Masuk' }).click();

    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    const cookies = await context.cookies();
    const sessionCookie = cookies.find((c) => c.name === 'sigap_admin');
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(sessionCookie?.sameSite).toBe('Strict');

    await captureScenarioScreenshot(page, testInfo, 'auth-login-dashboard');

    // Logout: desktop menampilkan tombol Keluar di sidebar; mobile di dalam <details> Menu admin
    const mobileMenu = page.locator('summary[aria-label="Menu admin"]');
    if (await mobileMenu.isVisible()) {
      await mobileMenu.click();
    }
    await page.getByRole('button', { name: 'Keluar' }).first().click();

    await expect(page).toHaveURL(/\/admin\/login$/);
    await expect(page.getByRole('heading', { name: 'Masuk panel admin' })).toBeVisible();

    // Setelah logout, akses ulang ke /admin harus redirect kembali ke /admin/login
    await page.goto('/admin');
    await waitAppReady(page);
    await expect(page).toHaveURL(/\/admin\/login$/);
  });

  test('blocks unauthenticated API calls to protected admin and write endpoints with 401', async ({
    request,
  }) => {
    const checks: Array<{ method: 'get' | 'post' | 'put' | 'delete'; url: string; data?: unknown }> = [
      { method: 'post', url: '/api/lokasi', data: { nama: 'Unauth' } },
      { method: 'put', url: '/api/lokasi/1', data: { nama: 'Unauth' } },
      { method: 'delete', url: '/api/lokasi/1' },
      { method: 'post', url: '/api/kategori', data: { namaKategori: 'Unauth' } },
      { method: 'put', url: '/api/kategori/1', data: { namaKategori: 'Unauth' } },
      { method: 'delete', url: '/api/kategori/1' },
      { method: 'get', url: '/api/admin/beranda/fitur' },
      { method: 'get', url: '/api/admin/footer' },
      { method: 'post', url: '/api/auth/logout' },
    ];

    for (const c of checks) {
      const res = await request[c.method](c.url, c.data ? { data: c.data } : undefined);
      expect(res.status(), `${c.method.toUpperCase()} ${c.url} harus 401`).toBe(401);
    }
  });

  test('enforces CSRF Origin check (403) for cookie-authenticated write requests from foreign origin', async ({
    playwright,
  }) => {
    const baseURL = getBaseUrl();
    const { username, password } = getAdminCredentials();
    const api = await playwright.request.newContext({ baseURL });

    try {
      const loginRes = await api.post('/api/auth/login', {
        data: { username, password },
      });
      expect(loginRes.status()).toBe(200);

      const csrfRes = await api.post('/api/lokasi', {
        headers: {
          Origin: 'https://evil.example.invalid',
          'Content-Type': 'application/json',
        },
        data: { nama: 'CSRF Test' },
      });
      expect(csrfRes.status()).toBe(403);
      const body = await csrfRes.json();
      expect(body.message).toContain('Origin tidak diizinkan');
    } finally {
      await api.dispose();
    }
  });

  test('enforces DB-backed login rate limiting (429 after 5 failed attempts)', async ({
    request,
  }) => {
    const syntheticIp = `198.51.100.${Math.floor(Math.random() * 200) + 10}`;
    const syntheticUser = `e2e_ratelimit_${Date.now()}`;

    try {
      for (let i = 1; i <= 5; i++) {
        const res = await request.post('/api/auth/login', {
          headers: { 'X-Forwarded-For': syntheticIp },
          data: { username: syntheticUser, password: 'wrong-password' },
        });
        expect(res.status(), `Percobaan gagal ke-${i} harus 401`).toBe(401);
      }

      const blockedRes = await request.post('/api/auth/login', {
        headers: { 'X-Forwarded-For': syntheticIp },
        data: { username: syntheticUser, password: 'wrong-password' },
      });
      expect(blockedRes.status()).toBe(429);
      const json = await blockedRes.json();
      expect(json.message).toContain('Terlalu banyak percobaan login');
    } finally {
      await clearTestRateLimits([`login-ip:${syntheticIp}`, `login-user:${syntheticUser}`]);
    }
  });

  test.fixme(
    '[NOT IMPLEMENTED] Auth.js (/api/auth/[...nextauth]) sesuai docs/backend.md — aplikasi menggunakan custom JWT HttpOnly cookie (/api/auth/login & /api/auth/logout)',
    async ({ request }) => {
      const res = await request.get('/api/auth/session');
      expect(res.status()).toBe(200);
    }
  );
});

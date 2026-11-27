import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN_STORAGE_STATE_PATH, getBaseUrl } from './env';

export interface CleanupRegistry {
  add: (fn: () => Promise<void>) => void;
  trackLokasi: (id: number) => void;
  trackFitur: (id: number) => void;
  trackGambar: (id: number) => void;
}

export interface SigapFixtures {
  waitAppReady: (page?: Page) => Promise<void>;
  adminApi: APIRequestContext;
  cleanup: CleanupRegistry;
}

/**
 * Menunggu SplashLoader selesai agar interaksi tidak terhalang overlay z-[9998].
 */
export async function waitForSplashDone(page: Page): Promise<void> {
  const splash = page.getByRole('status').filter({ hasText: 'Memuat SIGAP Bogor' });
  await splash.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
}

export const test = base.extend<SigapFixtures>({
  waitAppReady: async ({ page }, use) => {
    await use(async (targetPage?: Page) => {
      await waitForSplashDone(targetPage ?? page);
    });
  },

  adminApi: async ({ playwright }, use) => {
    const baseURL = getBaseUrl();
    const api = await playwright.request.newContext({
      baseURL,
      storageState: ADMIN_STORAGE_STATE_PATH,
      extraHTTPHeaders: {
        Origin: baseURL,
        Referer: `${baseURL}/admin`,
      },
    });

    await use(api);
    await api.dispose();
  },

  cleanup: async ({ adminApi }, use) => {
    const tasks: (() => Promise<void>)[] = [];
    const registry: CleanupRegistry = {
      add(fn) {
        tasks.push(fn);
      },
      trackLokasi(id: number) {
        tasks.push(async () => {
          await adminApi.delete(`/api/lokasi/${id}`).catch(() => {});
        });
      },
      trackFitur(id: number) {
        tasks.push(async () => {
          await adminApi.delete(`/api/admin/beranda/fitur/${id}`).catch(() => {});
        });
      },
      trackGambar(id: number) {
        tasks.push(async () => {
          await adminApi.delete(`/api/admin/beranda/section/gambar/${id}`).catch(() => {});
        });
      },
    };

    await use(registry);

    // Jalankan cleanup dalam urutan LIFO agar dependensi dibersihkan dengan aman.
    for (const fn of tasks.reverse()) {
      try {
        await fn();
      } catch (err) {
        console.warn('[E2E cleanup warning]', err);
      }
    }
  },
});

/** Test fixture untuk skenario publik / unauthenticated (browser context bersih tanpa cookie). */
export const publicTest = test.extend({
  storageState: async ({}, use) => {
    await use({ cookies: [], origins: [] });
  },
});

/** Test fixture untuk skenario admin (menggunakan storageState hasil auth.setup.ts). */
export const adminTest = test.extend({
  storageState: async ({}, use) => {
    await use(ADMIN_STORAGE_STATE_PATH);
  },
});

export { expect };

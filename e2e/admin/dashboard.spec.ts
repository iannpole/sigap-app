import { adminTest as test, expect } from '../fixtures/test';
import { countLokasi } from '../fixtures/db';
import { captureScenarioScreenshot } from '../fixtures/screenshots';

test.describe('Admin Dashboard (/admin) & Panel Navigation', () => {
  test('displays real facility statistics, latest facilities, and quick actions', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    const dbCount = await countLokasi();

    await page.goto('/admin');
    await waitAppReady(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    const statsSection = page.locator('section[aria-label="Statistik Fasilitas"]');
    await expect(statsSection).toBeVisible();
    await expect(statsSection).toContainText('Total Fasilitas');
    await expect(statsSection).toContainText(String(dbCount));
    await expect(statsSection).toContainText('Kesehatan');
    await expect(statsSection).toContainText('Keamanan');
    await expect(statsSection).toContainText('Keselamatan');
    await expect(statsSection).toContainText('Hiburan');

    await expect(page.getByRole('heading', { name: 'Fasilitas Terbaru Ditambahkan' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Kelengkapan Data' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Aksi Cepat' })).toBeVisible();

    await captureScenarioScreenshot(page, testInfo, 'admin-dashboard');
  });

  test('navigates across all implemented admin modules (/admin/lokasi, /admin/beranda, /admin/footer)', async ({
    page,
    waitAppReady,
  }) => {
    await page.goto('/admin');
    await waitAppReady(page);

    const openNavIfMobile = async () => {
      const mobileMenu = page.locator('summary[aria-label="Menu admin"]');
      if (await mobileMenu.isVisible()) {
        const details = mobileMenu.locator('..');
        const isOpen = await details.evaluate((el) => (el as HTMLDetailsElement).open);
        if (!isOpen) await mobileMenu.click();
      }
    };

    const getNav = () => {
      return page.locator('nav[aria-label="Navigasi admin"]:visible');
    };

    await openNavIfMobile();
    await getNav().getByRole('link', { name: 'Kelola fasilitas' }).click();
    await expect(page).toHaveURL(/\/admin\/lokasi$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Kelola Fasilitas' })).toBeVisible();

    await openNavIfMobile();
    await getNav().getByRole('link', { name: 'Beranda' }).click();
    await expect(page).toHaveURL(/\/admin\/beranda$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Fitur beranda' })).toBeVisible();

    await openNavIfMobile();
    await getNav().getByRole('link', { name: 'Footer' }).click();
    await expect(page).toHaveURL(/\/admin\/footer$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Footer' })).toBeVisible();
  });
});

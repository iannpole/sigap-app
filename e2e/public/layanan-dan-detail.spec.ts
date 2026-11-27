import fs from 'node:fs';
import { publicTest as test, expect } from '../fixtures/test';
import { captureScenarioScreenshot } from '../fixtures/screenshots';

test.describe('Public Layanan Directory (/layanan) & Detail Page (/layanan/[id])', () => {
  test('renders katalog data summary, paginated facility cards, search, and category filter', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    await page.goto('/layanan');
    await waitAppReady(page);

    await expect(page).toHaveTitle(/Daftar layanan \| SIGAP Bogor/);
    await expect(page.getByRole('heading', { level: 1, name: 'Daftar layanan' })).toBeVisible();

    // Katalog data section
    const katalog = page.locator('section[aria-labelledby="judul-katalog"]');
    await expect(katalog).toBeVisible();
    await expect(katalog.getByText(/\d+ fasilitas terdaftar, dalam format GeoJSON/)).toBeVisible({ timeout: 15_000 });

    // Daftar layanan siap (12 kartu di halaman 1)
    await expect(page.getByText(/Menampilkan 1–12 dari \d+ layanan\./)).toBeVisible({ timeout: 15_000 });
    await captureScenarioScreenshot(page, testInfo, 'public-layanan-directory');

    // Pagination ke halaman 2
    const navPage = page.locator('nav[aria-label="Navigasi halaman"]');
    await expect(navPage).toBeVisible();
    await navPage.getByRole('button', { name: 'Berikutnya' }).click();
    await expect(page.getByText(/Menampilkan 13–24 dari \d+ layanan\./)).toBeVisible();

    // Filter kategori via dropdown
    const kategoriSelect = page.getByRole('combobox', { name: /Kategori/i });
    await kategoriSelect.selectOption({ label: 'Kesehatan' });
    await expect(page.getByText(/Menampilkan 1–\d+ dari \d+ layanan\./)).toBeVisible();

    // Pencarian teks (debounced 350ms)
    const search = page.getByPlaceholder('Cari nama atau alamat layanan');
    await search.fill('RS');
    await expect(page.getByText(/Menampilkan 1–\d+ dari \d+ layanan\./)).toBeVisible();
  });

  test('pre-selects category from URL query (?kategori=Kesehatan)', async ({
    page,
    waitAppReady,
  }) => {
    await page.goto('/layanan?kategori=Kesehatan');
    await waitAppReady(page);

    const kategoriSelect = page.getByRole('combobox', { name: /Kategori/i });
    await expect(kategoriSelect.locator('option:checked')).toHaveText('Kesehatan', { timeout: 15_000 });
  });

  test('downloads valid GeoJSON catalog file from /api/katalog', async ({
    page,
    waitAppReady,
  }) => {
    await page.goto('/layanan');
    await waitAppReady(page);
    await expect(page.getByRole('link', { name: /Unduh katalog \(GeoJSON\)/i })).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: /Unduh katalog \(GeoJSON\)/i }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe('katalog-sigap-bogor.geojson');
    const filePath = await download.path();
    expect(filePath).toBeTruthy();

    const parsed = JSON.parse(fs.readFileSync(filePath!, 'utf8'));
    expect(parsed.type).toBe('FeatureCollection');
    expect(Array.isArray(parsed.features)).toBe(true);
    expect(parsed.features.length).toBeGreaterThan(0);
    expect(parsed.metadata?.lisensi).toContain('ODbL');
  });

  test('opens PetunjukArahModal, switches transport modes, and closes with Escape', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    await page.goto('/layanan');
    await waitAppReady(page);
    await expect(page.getByText(/Menampilkan 1–12/)).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: /Petunjuk arah/i }).first().click();

    const dialog = page.getByRole('dialog', { name: 'Petunjuk Arah' });
    await expect(dialog).toBeVisible();

    const googleLink = dialog.getByRole('link', { name: /Buka di Google Maps/i });
    const osmLink = dialog.getByRole('link', { name: /OpenStreetMap/i });
    await expect(googleLink).toHaveAttribute('href', /travelmode=driving/);
    await expect(osmLink).toHaveAttribute('href', /openstreetmap\.org/);

    await dialog.getByRole('radio', { name: /Jalan Kaki/i }).click();
    await expect(googleLink).toHaveAttribute('href', /travelmode=walking/);

    await dialog.getByRole('radio', { name: /Angkutan Umum/i }).click();
    await expect(googleLink).toHaveAttribute('href', /travelmode=transit/);

    await captureScenarioScreenshot(page, testInfo, 'public-petunjuk-arah-modal');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('navigates to SSR facility detail page (/layanan/[id]) with metadata and complete info', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    await page.goto('/layanan');
    await waitAppReady(page);
    await expect(page.getByText(/Menampilkan 1–12/)).toBeVisible({ timeout: 15_000 });

    const detailLink = page.getByRole('link', { name: 'Detail lengkap' }).first();
    const href = await detailLink.getAttribute('href');
    expect(href).toMatch(/^\/layanan\/\d+$/);

    await detailLink.click();
    await waitAppReady(page);

    await expect(page).toHaveURL(/\/layanan\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Informasi fasilitas lengkap' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Lokasi fasilitas' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Buka di peta/i })).toHaveAttribute('href', /openstreetmap\.org/);
    await expect(page.getByRole('link', { name: /Kembali ke daftar/i })).toBeVisible();

    await captureScenarioScreenshot(page, testInfo, 'public-layanan-detail');
  });

  test('returns 404 for invalid or non-existent facility IDs on /layanan/[id]', async ({ page }) => {
    const invalidRes = await page.goto('/layanan/bukan-angka');
    expect(invalidRes?.status()).toBe(404);

    const missingRes = await page.goto('/layanan/99999999');
    expect(missingRes?.status()).toBe(404);
  });
});

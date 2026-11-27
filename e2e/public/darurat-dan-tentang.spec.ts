import { publicTest as test, expect } from '../fixtures/test';
import { captureScenarioScreenshot } from '../fixtures/screenshots';

test.describe('Public Pages — Darurat (/darurat) & Tentang (/tentang)', () => {
  test('renders Darurat 112 page with all emergency tel: links and return link', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    await page.goto('/darurat');
    await waitAppReady(page);

    await expect(page).toHaveTitle(/Darurat 112 \| SIGAP Bogor/);
    await expect(page.getByRole('heading', { level: 1, name: 'Butuh Bantuan Darurat?' })).toBeVisible();

    await expect(page.getByRole('link', { name: 'Hubungi 110' })).toHaveAttribute('href', 'tel:110');
    await expect(page.getByRole('link', { name: 'Hubungi 113' })).toHaveAttribute('href', 'tel:113');
    await expect(page.getByRole('link', { name: 'Hubungi 119' })).toHaveAttribute('href', 'tel:119');
    await expect(page.getByRole('link', { name: 'CALL 112' })).toHaveAttribute('href', 'tel:112');
    await expect(page.getByRole('link', { name: 'Tutup dan kembali ke peta' })).toHaveAttribute('href', '/');

    await captureScenarioScreenshot(page, testInfo, 'public-darurat');
  });

  test('renders Tentang SIGAP page with coverage, category cards, and ODbL links', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    await page.goto('/tentang');
    await waitAppReady(page);

    await expect(page).toHaveTitle(/Tentang SIGAP Bogor/);
    await expect(
      page.getByRole('heading', { level: 1, name: /Layanan publik Bogor/i })
    ).toBeVisible();

    await expect(page.getByRole('link', { name: 'Buka peta layanan' })).toHaveAttribute('href', '/#peta-hasil');
    await expect(page.getByRole('link', { name: 'Lihat daftar fasilitas' })).toHaveAttribute('href', '/layanan');
    await expect(page.getByRole('heading', { name: 'Kota Bogor', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Kabupaten Bogor', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /© OpenStreetMap contributors/i }).first()).toHaveAttribute(
      'href',
      'https://www.openstreetmap.org/copyright'
    );
    await expect(page.getByRole('link', { name: /Lisensi ODbL 1\.0/i })).toHaveAttribute(
      'href',
      'https://opendatacommons.org/licenses/odbl/'
    );

    await captureScenarioScreenshot(page, testInfo, 'public-tentang');
  });
});

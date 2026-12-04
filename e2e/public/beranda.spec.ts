import { publicTest as test, expect } from '../fixtures/test';
import { captureScenarioScreenshot } from '../fixtures/screenshots';

test.describe('Public Beranda (/) — Peta, Filter, Pencarian, Tema & Responsivitas', () => {
  test('renders hero, interactive Leaflet map, nearby panel, fitur beranda, and footer with ODbL attribution', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    await page.goto('/');
    await waitAppReady(page);

    await expect(page).toHaveTitle(/SIGAP Bogor/);
    await expect(page.getByRole('heading', { level: 1, name: /SIGAP\s+Bogor/i })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buka peta layanan' })).toBeVisible();

    // Tunggu data real dari /api/kategori & /api/lokasi selesai dimuat
    await expect(page.getByText(/\d+\s+lokasi\s+·\s+4\s+kategori/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Temukan layanan publik' })).toBeVisible();

    // Leaflet map ter-render tanpa titik lokasi user & lingkaran radius secara default
    await expect(page.locator('.leaflet-container')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/\d+ lokasi ditemukan\./)).toBeVisible();
    await expect(page.locator('.user-dot')).toHaveCount(0);
    await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(0);

    // Fitur beranda (4 fitur aktif default dari migrasi)
    const fiturSection = page.locator('section[aria-label="Fitur utama"]');
    await expect(fiturSection).toBeVisible();
    await expect(fiturSection.locator('article, a')).toHaveCount(4);

    // Footer + atribusi OpenStreetMap ODbL
    const footer = page.locator('footer');
    await expect(footer).toBeVisible();
    await expect(footer.getByRole('link', { name: /OpenStreetMap contributors/i })).toBeVisible();
    await expect(footer.getByRole('link', { name: /Lisensi ODbL/i })).toBeVisible();

    await captureScenarioScreenshot(page, testInfo, 'public-beranda-home');
  });

  test('filters by category and subcategory and synchronizes URL query parameters', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    await page.goto('/');
    await waitAppReady(page);

    const kategoriSection = page.locator('section[aria-label="Kategori layanan"]');
    await expect(kategoriSection).toBeVisible({ timeout: 20_000 });

    const btnKesehatan = kategoriSection.getByRole('button', { name: /Kesehatan/i });
    await btnKesehatan.click();
    await expect(btnKesehatan).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/[?&]kategori=\d+/);

    // Subkategori muncul setelah kategori dipilih
    await expect(kategoriSection.getByText('Subkategori')).toBeVisible();
    const subButtons = kategoriSection
      .getByRole('button')
      .filter({ hasNotText: /^(Semua|Kesehatan|Keamanan|Keselamatan|Hiburan|Olahraga)/ });
    const firstSub = subButtons.first();
    await expect(firstSub).toBeVisible();
    await firstSub.click();
    await expect(firstSub).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/[?&]subkategori=\d+/);

    await captureScenarioScreenshot(page, testInfo, 'public-beranda-filter-kategori');

    // Reset kembali ke Semua
    await kategoriSection.getByRole('button', { name: /^Semua\s+\d+/ }).click();
    await expect(page).not.toHaveURL(/[?&]kategori=/);
  });

  test('supports text search, displays empty state for unknown query, and resets filter cleanly', async ({
    page,
    waitAppReady,
  }) => {
    await page.goto('/');
    await waitAppReady(page);
    await expect(page.getByText(/\d+ lokasi ditemukan/)).toBeVisible({ timeout: 20_000 });

    const searchInput = page.getByPlaceholder('Cari nama atau alamat lokasi');
    await searchInput.fill('Bogor');
    await expect(page).toHaveURL(/[?&]q=Bogor/);
    await expect(page.getByText(/\d+ lokasi ditemukan/)).toBeVisible();

    // Pencarian yang tidak cocok -> empty state + tombol Hapus filter
    await searchInput.fill('zzzz-fasilitas-tidak-ada-e2e');
    await expect(page.getByRole('heading', { name: 'Lokasi tidak ditemukan' })).toBeVisible();
    await page.getByRole('button', { name: 'Hapus filter' }).click();

    await expect(searchInput).toHaveValue('');
    await expect(page.getByText(/\d+ lokasi ditemukan/)).toBeVisible();
  });

  test('changes radius filter and interacts with Leaflet map controls (layers, zoom, recenter)', async ({
    context,
    page,
    waitAppReady,
  }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: -6.5971, longitude: 106.806 });

    await page.goto('/');
    await waitAppReady(page);
    await expect(page.locator('.leaflet-container')).toBeVisible({ timeout: 20_000 });

    const radiusSelect = page.getByLabel('Radius');
    await radiusSelect.selectOption('20');
    await expect(page).toHaveURL(/[?&]radius=20/);
    await expect(page.locator('.user-dot')).toHaveCount(0);
    await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(0);

    await page.getByRole('button', { name: 'Gunakan lokasi saya' }).click();
    await expect(page.getByText(/dalam radius 20 km\./)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.user-dot')).toHaveCount(1);
    await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(1);

    // Kontrol lapisan peta Leaflet
    const layerBtn = page.getByRole('button', { name: 'Atur lapisan peta' });
    await expect(layerBtn).toBeVisible();
    await layerBtn.click();
    await expect(page.getByRole('button', { name: 'Peta Terang' })).toBeVisible();
    await page.getByRole('button', { name: 'Peta Terang' }).click();

    const radiusToggle = page.getByRole('checkbox', { name: /Radius 20 km/i });
    await expect(radiusToggle).toBeChecked();
    await radiusToggle.uncheck();
    await expect(radiusToggle).not.toBeChecked();
    await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(0);

    await page.getByRole('button', { name: 'Perbesar', exact: true }).click();
    await page.getByRole('button', { name: 'Perkecil', exact: true }).click();
    await page.getByRole('button', { name: 'Pusatkan titik acuan', exact: true }).click();
  });

  test('updates origin when geolocation permission is granted and shows user & radius indicator only after radius is also selected', async ({
    context,
    page,
    waitAppReady,
  }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: -6.5885, longitude: 106.8125 });

    await page.goto('/');
    await waitAppReady(page);
    await expect(page.getByText('Titik acuan: Pusat Kota Bogor')).toBeVisible();

    await page.getByRole('button', { name: 'Gunakan lokasi saya' }).click();

    await expect(page.getByText('Titik acuan: Lokasi Anda')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'Perbarui lokasi' })).toBeVisible();
    await expect(page.locator('.user-dot')).toHaveCount(0);
    await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(0);

    await page.getByLabel('Radius').selectOption('10');
    await expect(page.locator('.user-dot')).toHaveCount(1);
    await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(1);

    const nearbyRouteBtn = page.locator('aside').getByRole('button', { name: /Petunjuk arah/i }).first();
    if (await nearbyRouteBtn.isVisible()) {
      await nearbyRouteBtn.click();
      const dialog = page.getByRole('dialog', { name: 'Petunjuk Arah' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('link', { name: /Buka di Google Maps/i })).toHaveAttribute(
        'href',
        /origin=-6\.5885%2C106\.8125/
      );
      await page.keyboard.press('Escape');
    }
  });

  test('toggles dark mode and persists theme preference in localStorage across reloads', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    await page.goto('/');
    await waitAppReady(page);

    const html = page.locator('html');
    await expect(html).not.toHaveClass(/\bdark\b/);

    await page.getByRole('button', { name: 'Aktifkan mode gelap' }).click();
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(page.getByRole('button', { name: 'Matikan mode gelap' })).toHaveAttribute('aria-pressed', 'true');

    await captureScenarioScreenshot(page, testInfo, 'public-beranda-dark-mode');

    await page.reload();
    await waitAppReady(page);
    await expect(html).toHaveClass(/\bdark\b/);

    await page.getByRole('button', { name: 'Matikan mode gelap' }).click();
    await expect(html).not.toHaveClass(/\bdark\b/);
  });

  test('supports responsive navigation menu and nearby panel drawer on mobile viewports', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes('mobile');
    await page.goto('/');
    await waitAppReady(page);
    await expect(page.locator('.leaflet-container')).toBeVisible({ timeout: 20_000 });

    if (isMobile) {
      const openMenuBtn = page.getByRole('button', { name: 'Buka menu' });
      await expect(openMenuBtn).toBeVisible();
      await openMenuBtn.click();
      await expect(page.locator('nav[aria-label="Navigasi seluler"]')).toBeVisible();
      await page.getByRole('button', { name: 'Tutup menu' }).click();

      const mobileSummary = page.locator('details summary', { hasText: 'Layanan terdekat' });
      await expect(mobileSummary).toBeVisible();
      await mobileSummary.click();
      await captureScenarioScreenshot(page, testInfo, 'public-beranda-mobile-drawer');
    } else {
      await expect(page.locator('nav[aria-label="Navigasi utama"]')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Layanan terdekat' })).toBeVisible();
    }
  });
});

import { adminTest as test, expect } from '../fixtures/test';
import { captureScenarioScreenshot } from '../fixtures/screenshots';

test.describe.configure({ mode: 'serial' });

// Minimal valid 1x1 PNG pixel untuk pengujian upload gambar SectionManager (<= 2 MB)
const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=',
  'base64'
);

test.describe('Admin Beranda (/admin/beranda) & Footer (/admin/footer) dengan Cleanup & Restore', () => {
  test('enforces 4-6 active feature rule and runs full Fitur Beranda UI CRUD with cleanup', async ({
    page,
    adminApi,
    cleanup,
    waitAppReady,
  }, testInfo) => {
    const initialSectionLoaded = page.waitForResponse(
      (res) => res.url().endsWith('/api/beranda/section') && res.request().method() === 'GET'
    );
    await page.goto('/admin/beranda');
    await initialSectionLoaded;
    await waitAppReady(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Fitur beranda' })).toBeVisible();
    await expect(page.getByText(/Aktif: 4 dari \d+/)).toBeVisible({ timeout: 15_000 });

    // Verifikasi aturan bisnis: saat fitur aktif == 4, hapus fitur aktif ditolak 409 (tidak merusak data)
    const listBefore = (await (await adminApi.get('/api/admin/beranda/fitur')).json()).data as Array<{
      id: number;
      aktif: boolean;
    }>;
    const firstActive = listBefore.find((f) => f.aktif);
    expect(firstActive).toBeDefined();
    if (listBefore.filter((f) => f.aktif).length === 4) {
      const blockedDel = await adminApi.delete(`/api/admin/beranda/fitur/${firstActive!.id}`);
      expect(blockedDel.status()).toBe(409);
      expect((await blockedDel.json()).message).toContain('Fitur aktif minimal 4');
    }

    // CREATE fitur baru via UI
    const judulBaru = `[E2E] Fitur Uji ${Date.now()}`;
    const judulEdit = `${judulBaru} Rev`;

    await page.getByRole('button', { name: 'Tambah fitur' }).click();
    await page.locator('#f-judul').fill(judulBaru);
    await page.locator('#f-deskripsi').fill('Fitur sementara untuk verifikasi E2E beranda.');
    await page.locator('#f-ikon').selectOption('info');

    const [createRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().endsWith('/api/admin/beranda/fitur') && res.request().method() === 'POST'
      ),
      page.getByRole('button', { name: 'Simpan', exact: true }).click(),
    ]);
    expect(createRes.status()).toBe(201);
    const createdId = (await createRes.json()).data.id as number;
    cleanup.trackFitur(createdId);

    await expect(page.locator('li p', { hasText: judulBaru })).toBeVisible();
    await expect(page.getByText(/Aktif: 5 dari \d+/)).toBeVisible();
    await captureScenarioScreenshot(page, testInfo, 'admin-beranda-fitur');

    // Verifikasi tampil di API publik /api/beranda/fitur
    const pubJson = await (await adminApi.get('/api/beranda/fitur')).json();
    expect(pubJson.data.some((f: { judul: string }) => f.judul === judulBaru)).toBe(true);

    // UPDATE via UI
    await page.getByRole('button', { name: `Ubah ${judulBaru}` }).click();
    await page.locator('#f-judul').fill(judulEdit);
    await page.getByRole('button', { name: 'Simpan', exact: true }).click();
    await expect(page.locator('li p', { hasText: judulEdit })).toBeVisible();

    // DELETE via UI (cleanup)
    await page.getByRole('button', { name: `Hapus ${judulEdit}` }).click();
    await page.getByRole('button', { name: `Ya, hapus ${judulEdit}` }).click();
    await expect(page.locator('li p', { hasText: judulEdit })).toBeHidden();
    await expect(page.getByText(/Aktif: 4 dari \d+/)).toBeVisible();
  });

  test('updates Section Gambar text & uploads/renames/deletes gallery image with full restore', async ({
    page,
    adminApi,
    cleanup,
    waitAppReady,
  }) => {
    // Snapshot state section awal agar dikembalikan saat teardown
    const origRes = await adminApi.get('/api/beranda/section');
    const orig = (await origRes.json()).data as {
      eyebrow: string;
      judul: string;
      deskripsi: string;
      gambar: Array<{ id: number; label: string }>;
    };

    cleanup.add(async () => {
      const form = new FormData();
      form.set('eyebrow', orig.eyebrow ?? '');
      form.set('judul', orig.judul ?? '');
      form.set('deskripsi', orig.deskripsi ?? '');
      await adminApi.put('/api/admin/beranda/section', {
        multipart: {
          eyebrow: orig.eyebrow ?? '',
          judul: orig.judul ?? '',
          deskripsi: orig.deskripsi ?? '',
        },
      });
    });

    const initialSectionLoaded = page.waitForResponse(
      (res) => res.url().endsWith('/api/beranda/section') && res.request().method() === 'GET'
    );
    await page.goto('/admin/beranda');
    await initialSectionLoaded;
    await waitAppReady(page);

    const sectionForm = page.locator('form', { has: page.getByRole('heading', { name: 'Section gambar' }) });
    await expect(sectionForm).toBeVisible();

    const testJudul = `Uji Galeri E2E ${Date.now()}`;
    await sectionForm.getByLabel('Label kecil (opsional)').fill('UJI E2E');
    await sectionForm.getByLabel('Judul').fill(testJudul);
    await sectionForm.getByLabel('Deskripsi').fill('Deskripsi uji sementara untuk validasi section beranda.');
    await sectionForm.getByRole('button', { name: 'Simpan teks' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Teks tersimpan.' })).toBeVisible();

    // Verifikasi lewat API publik
    const checkSection = await (await adminApi.get('/api/beranda/section')).json();
    expect(checkSection.data.judul).toBe(testJudul);

    // Upload gambar baru via UI
    const galeriSection = page.locator('section[aria-labelledby="judul-galeri"]');
    const imgLabel = `Foto E2E ${Date.now()}`;
    await galeriSection.getByLabel('Label gambar (opsional)').fill(imgLabel);
    await galeriSection.locator('input[type="file"]').setInputFiles({
      name: 'e2e-pixel.png',
      mimeType: 'image/png',
      buffer: ONE_PIXEL_PNG,
    });

    const [uploadRes] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().endsWith('/api/admin/beranda/section/gambar') && res.request().method() === 'POST'
      ),
      galeriSection.getByRole('button', { name: 'Tambah gambar' }).click(),
    ]);
    expect(uploadRes.status()).toBe(201);
    const uploadedId = (await uploadRes.json()).data.id as number;
    cleanup.trackGambar(uploadedId);

    await expect(page.getByRole('status').filter({ hasText: 'Gambar ditambahkan.' })).toBeVisible();

    // Verifikasi binary image endpoint publik mengembalikan PNG valid
    const imgRes = await adminApi.get(`/api/beranda/section/gambar/${uploadedId}`);
    expect(imgRes.status()).toBe(200);
    expect(imgRes.headers()['content-type']).toBe('image/png');

    // Rename label gambar via UI
    const card = galeriSection.locator('li', {
      has: page.locator(`img[src="/api/beranda/section/gambar/${uploadedId}"]`),
    });
    await expect(card).toBeVisible();
    await card.getByLabel('Label gambar').fill(`${imgLabel} Edited`);
    await card.getByRole('button', { name: 'Simpan label' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Label tersimpan.' })).toBeVisible();

    // Delete gambar via UI (cleanup)
    await card.getByRole('button', { name: 'Hapus' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Gambar dihapus.' })).toBeVisible();
    expect((await adminApi.get(`/api/beranda/section/gambar/${uploadedId}`)).status()).toBe(404);
  });

  test('updates Footer settings via /admin/footer, verifies public API, and restores original footer', async ({
    page,
    adminApi,
    cleanup,
    waitAppReady,
  }, testInfo) => {
    const origRes = await adminApi.get('/api/admin/footer');
    expect(origRes.status()).toBe(200);
    const orig = (await origRes.json()).data;
    expect(orig).toBeTruthy();

    cleanup.add(async () => {
      await adminApi.put('/api/admin/footer', {
        data: {
          nama: orig.nama,
          tagline: orig.tagline,
          email: orig.email ?? null,
          hakCipta: orig.hakCipta,
          alamat: orig.alamat ?? null,
          tampilkanAlamat: Boolean(orig.tampilkanAlamat),
          urlLogo: orig.urlLogo ?? '/logo/sigap-logo.png',
          tautan: (orig.tautan ?? []).map((t: { label: string; url: string; urutan: number }) => ({
            label: t.label,
            url: t.url,
            urutan: t.urutan,
          })),
          sosial: (orig.sosial ?? []).map((s: { platform: string; url: string; urutan: number }) => ({
            platform: s.platform,
            url: s.url,
            urutan: s.urutan,
          })),
        },
      });
    });

    await page.goto('/admin/footer');
    await waitAppReady(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Footer' })).toBeVisible();
    await expect(page.getByLabel('Nama')).toBeVisible({ timeout: 15_000 });

    const testTagline = `Tagline uji E2E ${Date.now()}`;
    await page.getByLabel('Tagline').fill(testTagline);
    await page.getByLabel(/Email kontak/i).fill('uji-e2e@sigapbogor.example');
    await page.getByRole('button', { name: 'Simpan footer' }).click();

    await expect(page.getByRole('status')).toContainText('Footer disimpan.');
    await captureScenarioScreenshot(page, testInfo, 'admin-footer');

    const pubFooter = await (await adminApi.get('/api/beranda/footer')).json();
    expect(pubFooter.data.tagline).toBe(testTagline);
    expect(pubFooter.data.email).toBe('uji-e2e@sigapbogor.example');
  });
});

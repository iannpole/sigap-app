import { adminTest as test, expect } from '../fixtures/test';
import { countLokasi, deleteTestLokasiByPrefix } from '../fixtures/db';
import { captureScenarioScreenshot } from '../fixtures/screenshots';

test.describe.configure({ mode: 'serial' });

const E2E_PREFIX = '[E2E-TEST]';

test.describe('Admin Kelola Fasilitas (/admin/lokasi) & Lokasi CRUD API', () => {
  let baselineCount = 0;

  test.beforeAll(async () => {
    await deleteTestLokasiByPrefix(E2E_PREFIX);
    baselineCount = await countLokasi();
  });

  test.afterAll(async () => {
    await deleteTestLokasiByPrefix(E2E_PREFIX);
    const finalCount = await countLokasi();
    expect(
      finalCount,
      `Integritas seed data harus terjaga (baseline=${baselineCount}, akhir=${finalCount})`
    ).toBe(baselineCount);
  });

  test('renders table, filters by category/region/search, and paginates existing facilities', async ({
    page,
    waitAppReady,
  }, testInfo) => {
    await page.goto('/admin/lokasi');
    await waitAppReady(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Kelola Fasilitas' })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Menampilkan 1 - 10 dari \d+ fasilitas/)).toBeVisible();

    await captureScenarioScreenshot(page, testInfo, 'admin-lokasi-list');

    // Pagination ke halaman 2
    await page.getByRole('button', { name: 'Selanjutnya' }).click();
    await expect(page.getByText(/Menampilkan 11 - 20 dari \d+ fasilitas/)).toBeVisible();

    // Filter kategori via dropdown
    await page.locator('#filter-kategori').selectOption({ label: 'Kesehatan' });
    await expect(page.getByText(/Menampilkan 1 - \d+ dari \d+ fasilitas/)).toBeVisible();

    // Filter wilayah
    await page.locator('#filter-wilayah').selectOption('Kota Bogor');
    await expect(page.getByRole('table')).toBeVisible();

    // Search tidak ada hasil
    await page.getByPlaceholder('Cari nama fasilitas, alamat, subkategori...').fill('zzzz-tidak-ada-e2e');
    await expect(
      page.getByText('Tidak ada fasilitas yang cocok dengan filter atau pencarian.')
    ).toBeVisible();
  });

  test('validates required coordinates and subcategory in Tambah Fasilitas form', async ({
    page,
    waitAppReady,
  }) => {
    await page.goto('/admin/lokasi');
    await waitAppReady(page);
    await expect(page.getByRole('table')).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: 'Tambah Fasilitas' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tambah Fasilitas Baru' })).toBeVisible();

    const formAlert = page.locator('[role="alert"]:not(#__next-route-announcer__)');

    // Submit tanpa koordinat valid
    await page.getByLabel(/Nama Fasilitas/i).fill(`${E2E_PREFIX} Validasi Form`);
    await page.getByLabel(/Latitude/i).fill('bukan-angka');
    await page.getByLabel(/Longitude/i).fill('106.8060');
    await page.getByRole('button', { name: 'Simpan Fasilitas' }).click();
    await expect(formAlert).toContainText('Koordinat harus berupa angka desimal valid');

    // Koordinat valid tetapi subkategori kosong
    await page.getByRole('button', { name: /Pusat Kota Bogor/i }).click();
    await page.getByRole('button', { name: 'Simpan Fasilitas' }).click();
    await expect(formAlert).toContainText('Pilih subkategori fasilitas.');

    await page.getByRole('button', { name: 'Batal' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Kelola Fasilitas' })).toBeVisible();
  });

  test('creates a new facility via /admin/lokasi UI, verifies SSR detail & admin dashboard, and cleans up automatically', async ({
    page,
    adminApi,
    cleanup,
    waitAppReady,
  }, testInfo) => {
    const uniqueName = `${E2E_PREFIX} Klinik Uji ${Date.now()}`;

    await page.goto('/admin/lokasi');
    await waitAppReady(page);
    await expect(page.getByRole('table')).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: 'Tambah Fasilitas' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tambah Fasilitas Baru' })).toBeVisible();

    await page.getByLabel(/Nama Fasilitas/i).fill(uniqueName);
    await page.locator('#l-kat').selectOption({ label: 'Kesehatan' });
    // Pilih subkategori pertama selain placeholder
    const firstSubValue = await page.locator('#l-sub option').nth(1).getAttribute('value');
    expect(firstSubValue).toBeTruthy();
    await page.locator('#l-sub').selectOption(firstSubValue!);
    await page.locator('#l-wilayah').selectOption('Kota Bogor');
    await page.getByLabel(/Alamat Lengkap/i).fill('Jl. Pengujian Otomatis No. 1, Kota Bogor');
    await page.getByRole('button', { name: /Pusat Kota Bogor/i }).click();
    await page.getByLabel(/Nomor Telepon Utama/i).fill('0251-0001122');
    await page.getByLabel(/Jam Operasional/i).fill('Senin - Jumat 08:00 - 17:00');
    await page.getByLabel(/Deskripsi Fasilitas/i).fill('Fasilitas sementara khusus pengujian E2E Playwright.');

    await captureScenarioScreenshot(page, testInfo, 'admin-lokasi-create-form');

    const [createResponse] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().endsWith('/api/lokasi') && res.request().method() === 'POST'
      ),
      page.getByRole('button', { name: 'Simpan Fasilitas' }).click(),
    ]);

    expect(createResponse.status()).toBe(201);
    const createdJson = await createResponse.json();
    const createdId = createdJson.data?.id as number;
    expect(typeof createdId).toBe('number');
    cleanup.trackLokasi(createdId);

    await expect(
      page.getByRole('status').filter({ hasText: 'Fasilitas baru berhasil ditambahkan!' })
    ).toBeVisible();

    // Verifikasi muncul di halaman detail publik SSR (/layanan/[id])
    await page.goto(`/layanan/${createdId}`);
    await waitAppReady(page);
    await expect(page.getByRole('heading', { level: 1, name: uniqueName })).toBeVisible();
    await expect(page.getByText('Jl. Pengujian Otomatis No. 1, Kota Bogor')).toBeVisible();

    // Verifikasi muncul di /admin Dashboard ("Fasilitas Terbaru Ditambahkan")
    await page.goto('/admin');
    await waitAppReady(page);
    await expect(page.getByText(uniqueName)).toBeVisible();

    // Cleanup eksplisit & verifikasi sudah terhapus
    const delRes = await adminApi.delete(`/api/lokasi/${createdId}`);
    expect(delRes.status()).toBe(200);
    const checkRes = await adminApi.get(`/api/lokasi/${createdId}`);
    expect(checkRes.status()).toBe(404);
  });

  test('executes full real API CRUD lifecycle (POST -> GET -> PUT with detailFasilitas -> SSR verify -> DELETE) with cleanup', async ({
    adminApi,
    cleanup,
    page,
    waitAppReady,
  }) => {
    // Ambil subKategoriId valid dari GET /api/kategori
    const katRes = await adminApi.get('/api/kategori');
    const katJson = await katRes.json();
    const kesehatan = katJson.data.find(
      (k: { namaKategori: string }) => k.namaKategori.toLowerCase() === 'kesehatan'
    );
    const subKategoriId = kesehatan.subKategori[0].id as number;

    const initialName = `${E2E_PREFIX} RS API CRUD ${Date.now()}`;
    const updatedName = `${initialName} (Updated)`;

    // CREATE
    const postRes = await adminApi.post('/api/lokasi', {
      data: {
        subKategoriId,
        nama: initialName,
        wilayah: 'Kota Bogor',
        lat: -6.5971,
        lng: 106.806,
        alamat: 'Jl. API Test No. 10',
        noKontak: '0251-888999',
        jamOperasional: '24 Jam',
        deskripsi: 'Data uji API CRUD Playwright.',
      },
    });
    expect(postRes.status()).toBe(201);
    const createdId = (await postRes.json()).data.id as number;
    cleanup.trackLokasi(createdId);

    // READ
    const getRes = await adminApi.get(`/api/lokasi/${createdId}`);
    expect(getRes.status()).toBe(200);
    const feat = await getRes.json();
    expect(feat.properties.nama).toBe(initialName);

    // UPDATE (termasuk detailFasilitas)
    const putRes = await adminApi.put(`/api/lokasi/${createdId}`, {
      data: {
        nama: updatedName,
        detailFasilitas: {
          statusOperasional: 'IGD 24 Jam (Uji)',
          terverifikasi: true,
          namaVerifikator: 'Dinkes Uji',
          kapasitasTempatTidur: 120,
          tempatTidurTersedia: 25,
          layananUtama: ['IGD', 'Poli Umum'],
        },
      },
    });
    expect(putRes.status()).toBe(200);
    const updatedProps = (await putRes.json()).data;
    expect(updatedProps.nama).toBe(updatedName);
    expect(updatedProps.detailFasilitas?.terverifikasi).toBe(true);
    expect(updatedProps.detailFasilitas?.kapasitasTempatTidur).toBe(120);

    // Verifikasi hasil UPDATE tampil di SSR /layanan/[id]
    await page.goto(`/layanan/${createdId}`);
    await waitAppReady(page);
    await expect(page.getByRole('heading', { level: 1, name: updatedName })).toBeVisible();
    await expect(page.getByText(/Terverifikasi Dinkes Uji/)).toBeVisible();
    await expect(page.getByText('IGD 24 Jam (Uji)')).toBeVisible();
    await expect(page.locator('footer')).toBeVisible();

    // DELETE
    const delRes = await adminApi.delete(`/api/lokasi/${createdId}`);
    expect(delRes.status()).toBe(200);

    // READ setelah DELETE -> 404
    const afterDel = await adminApi.get(`/api/lokasi/${createdId}`);
    expect(afterDel.status()).toBe(404);
  });

  test('edits and deletes a newly created facility directly from /admin/lokasi table with server-side pagination (> 100 rows)', async ({
    page,
    adminApi,
    cleanup,
    waitAppReady,
  }) => {
    const initialName = `${E2E_PREFIX} UI Table CRUD ${Date.now()}`;
    const editedName = `${initialName} (Diedit)`;

    await page.goto('/admin/lokasi');
    await waitAppReady(page);
    await expect(page.getByRole('table')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(new RegExp(`dari ${baselineCount} fasilitas`))).toBeVisible();

    // Create via UI
    await page.getByRole('button', { name: 'Tambah Fasilitas' }).click();
    await page.getByLabel(/Nama Fasilitas/i).fill(initialName);
    await page.locator('#l-kat').selectOption({ label: 'Kesehatan' });
    const firstSubValue = await page.locator('#l-sub option').nth(1).getAttribute('value');
    expect(firstSubValue).toBeTruthy();
    await page.locator('#l-sub').selectOption(firstSubValue!);
    await page.locator('#l-wilayah').selectOption('Kota Bogor');
    await page.getByRole('button', { name: /Pusat Kota Bogor/i }).click();

    const [createRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().endsWith('/api/lokasi') && res.request().method() === 'POST'
      ),
      page.getByRole('button', { name: 'Simpan Fasilitas' }).click(),
    ]);
    expect(createRes.status()).toBe(201);
    const createdId = (await createRes.json()).data.id as number;
    cleanup.trackLokasi(createdId);

    // Fasilitas baru langsung muncul di halaman 1 tabel (urut terbaru) meskipun total > 100
    const row = page.locator('tbody tr', { hasText: initialName });
    await expect(row).toBeVisible({ timeout: 15_000 });

    // Edit langsung dari tabel UI
    await row.getByRole('button', { name: 'Ubah' }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Edit Fasilitas: ${initialName}` })).toBeVisible();
    await page.getByLabel(/Nama Fasilitas/i).fill(editedName);

    const [putRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().endsWith(`/api/lokasi/${createdId}`) && res.request().method() === 'PUT'
      ),
      page.getByRole('button', { name: 'Simpan Perubahan' }).click(),
    ]);
    expect(putRes.status()).toBe(200);
    await expect(
      page.getByRole('status').filter({ hasText: 'Perubahan fasilitas berhasil disimpan!' })
    ).toBeVisible();

    // Cari lewat search server-side & hapus langsung dari tabel UI
    await page.getByPlaceholder('Cari nama fasilitas, alamat, subkategori...').fill(editedName);
    const editedRow = page.locator('tbody tr', { hasText: editedName });
    await expect(editedRow).toBeVisible({ timeout: 15_000 });

    await editedRow.getByRole('button', { name: `Hapus ${editedName}` }).click();
    const [delRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().endsWith(`/api/lokasi/${createdId}`) && res.request().method() === 'DELETE'
      ),
      editedRow.getByRole('button', { name: 'Ya, hapus' }).click(),
    ]);
    expect(delRes.status()).toBe(200);
    await expect(
      page.getByRole('status').filter({ hasText: 'Fasilitas berhasil dihapus.' })
    ).toBeVisible();

    // Verifikasi benar-benar terhapus di API
    expect((await adminApi.get(`/api/lokasi/${createdId}`)).status()).toBe(404);
  });

  test('POST /api/lokasi persists detailFasilitas on initial create without requiring PUT', async ({
    adminApi,
    cleanup,
    page,
    waitAppReady,
  }) => {
    const katJson = await (await adminApi.get('/api/kategori')).json();
    const kesehatan = katJson.data.find(
      (k: { namaKategori: string }) => k.namaKategori.toLowerCase() === 'kesehatan'
    );
    const subKategoriId = kesehatan.subKategori[0].id as number;
    const nama = `${E2E_PREFIX} Detail On Create ${Date.now()}`;

    const postRes = await adminApi.post('/api/lokasi', {
      data: {
        subKategoriId,
        nama,
        wilayah: 'Kota Bogor',
        lat: -6.5971,
        lng: 106.806,
        alamat: 'Jl. Detail Create No. 7',
        detailFasilitas: {
          statusOperasional: 'Buka 24 Jam (Create)',
          terverifikasi: true,
          namaVerifikator: 'Pemkot Bogor',
          kapasitasTempatTidur: 80,
          tempatTidurTersedia: 12,
          layananUtama: ['IGD 24 Jam', 'Rawat Inap'],
        },
      },
    });
    expect(postRes.status()).toBe(201);
    const created = (await postRes.json()).data;
    const createdId = created.id as number;
    cleanup.trackLokasi(createdId);

    expect(created.detailFasilitas?.statusOperasional).toBe('Buka 24 Jam (Create)');
    expect(created.detailFasilitas?.terverifikasi).toBe(true);
    expect(created.detailFasilitas?.kapasitasTempatTidur).toBe(80);
    expect(created.detailFasilitas?.layananUtama).toEqual(['IGD 24 Jam', 'Rawat Inap']);

    // Verifikasi tampil langsung di SSR /layanan/[id]
    await page.goto(`/layanan/${createdId}`);
    await waitAppReady(page);
    await expect(page.getByRole('heading', { level: 1, name: nama })).toBeVisible();
    await expect(page.getByText('Buka 24 Jam (Create)')).toBeVisible();
    await expect(page.getByText(/Terverifikasi Pemkot Bogor/)).toBeVisible();
    await expect(page.locator('footer')).toBeVisible();

    const delRes = await adminApi.delete(`/api/lokasi/${createdId}`);
    expect(delRes.status()).toBe(200);
    expect((await adminApi.get(`/api/lokasi/${createdId}`)).status()).toBe(404);
  });
});

import { adminTest as test, expect } from '../fixtures/test';
import { deleteTestKategoriById, deleteTestSubKategoriById } from '../fixtures/db';

test.describe('Admin Kategori API CRUD & Feature Gap Tracking', () => {
  test('POST /api/kategori & POST /api/kategori/[id]/sub-kategori validate input, reject duplicates (409), and create records (cleaned up via test DB)', async ({
    adminApi,
    cleanup,
  }) => {
    // Validasi nama kosong -> 400
    const emptyRes = await adminApi.post('/api/kategori', { data: { namaKategori: '' } });
    expect(emptyRes.status()).toBe(400);

    // Buat kategori sementara unik
    const namaKat = `E2E Kat ${Date.now().toString().slice(-6)}`;
    const createKat = await adminApi.post('/api/kategori', { data: { namaKategori: namaKat } });
    expect(createKat.status()).toBe(201);
    const katId = (await createKat.json()).data.id as number;
    cleanup.add(async () => {
      await deleteTestKategoriById(katId);
    });

    // Duplikat kategori -> 409
    const dupKat = await adminApi.post('/api/kategori', { data: { namaKategori: namaKat } });
    expect(dupKat.status()).toBe(409);

    // Buat sub-kategori pada kategori baru
    const namaSub = `E2E Sub ${Date.now().toString().slice(-6)}`;
    const createSub = await adminApi.post(`/api/kategori/${katId}/sub-kategori`, {
      data: { namaSubKategori: namaSub },
    });
    expect(createSub.status()).toBe(201);
    const subJson = await createSub.json();
    expect(subJson.data.kategoriId).toBe(katId);

    // Duplikat sub-kategori -> 409
    const dupSub = await adminApi.post(`/api/kategori/${katId}/sub-kategori`, {
      data: { namaSubKategori: namaSub },
    });
    expect(dupSub.status()).toBe(409);
  });

  test('PUT & DELETE /api/kategori/[id] handle validation (400), not found (404), duplicate (409), FK restrict (409), and clean deletion (200)', async ({
    adminApi,
    cleanup,
  }) => {
    // Validasi ID & body -> 400 / 404
    expect((await adminApi.put('/api/kategori/abc', { data: { namaKategori: 'Test' } })).status()).toBe(400);
    expect((await adminApi.put('/api/kategori/99999999', { data: { namaKategori: 'Test' } })).status()).toBe(404);
    expect((await adminApi.delete('/api/kategori/abc')).status()).toBe(400);
    expect((await adminApi.delete('/api/kategori/99999999')).status()).toBe(404);

    // Buat kategori sementara
    const suffix = Date.now().toString().slice(-6);
    const initialName = `E2E PutDel ${suffix}`;
    const renamedName = `E2E Renamed ${suffix}`;

    const createRes = await adminApi.post('/api/kategori', { data: { namaKategori: initialName } });
    expect(createRes.status()).toBe(201);
    const katId = (await createRes.json()).data.id as number;
    cleanup.add(async () => {
      await deleteTestKategoriById(katId);
    });

    // Validasi nama kosong -> 400
    expect((await adminApi.put(`/api/kategori/${katId}`, { data: { namaKategori: '   ' } })).status()).toBe(400);

    // Duplikat nama kategori existing ('Kesehatan') -> 409
    expect((await adminApi.put(`/api/kategori/${katId}`, { data: { namaKategori: 'Kesehatan' } })).status()).toBe(409);

    // Rename sukses -> 200
    const putRes = await adminApi.put(`/api/kategori/${katId}`, { data: { namaKategori: renamedName } });
    expect(putRes.status()).toBe(200);
    const putJson = await putRes.json();
    expect(putJson.data.namaKategori).toBe(renamedName);

    // Tambah sub-kategori sementara -> DELETE kategori harus ditolak 409 (FK ON DELETE RESTRICT)
    const subRes = await adminApi.post(`/api/kategori/${katId}/sub-kategori`, {
      data: { namaSubKategori: `E2E FK Sub ${suffix}` },
    });
    expect(subRes.status()).toBe(201);
    const subId = (await subRes.json()).data.id as number;

    const blockedDel = await adminApi.delete(`/api/kategori/${katId}`);
    expect(blockedDel.status()).toBe(409);

    // Hapus sub-kategori sementara, lalu hapus kategori via endpoint DELETE nyata
    await deleteTestSubKategoriById(subId);
    const delRes = await adminApi.delete(`/api/kategori/${katId}`);
    expect(delRes.status()).toBe(200);

    // Hapus ulang -> 404
    expect((await adminApi.delete(`/api/kategori/${katId}`)).status()).toBe(404);
  });

  test.fixme(
    '[NOT IMPLEMENTED] Halaman Admin Manajemen Kategori & Sub-Kategori (/admin/kategori) — sengaja belum dibangun (fokus API saja sesuai keputusan proyek)',
    async ({ page }) => {
      const res = await page.goto('/admin/kategori');
      expect(res?.status()).toBe(200);
    }
  );
});

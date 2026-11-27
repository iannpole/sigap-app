import { publicTest as test, expect } from '../fixtures/test';

test.describe('Public REST & PostGIS Spatial API Integration (Real DB, No Mocks)', () => {
  test('GET /api/kategori returns 4 seeded categories with nested subKategori and counts', async ({
    request,
  }) => {
    const res = await request.get('/api/kategori');
    expect(res.status()).toBe(200);
    const json = await res.json();

    expect(json.success).toBe(true);
    expect(Array.isArray(json.data)).toBe(true);
    expect(json.data.length).toBeGreaterThanOrEqual(4);

    const names = json.data.map((k: { namaKategori: string }) => k.namaKategori.toLowerCase());
    expect(names).toEqual(expect.arrayContaining(['kesehatan', 'keamanan', 'keselamatan', 'hiburan']));

    for (const kat of json.data) {
      expect(typeof kat.id).toBe('number');
      expect(typeof kat.jumlahLokasi).toBe('number');
      expect(Array.isArray(kat.subKategori)).toBe(true);
    }
  });

  test('GET /api/lokasi supports GeoJSON FeatureCollection, pagination, cursor, bbox, search, and PostGIS radius sorting', async ({
    request,
  }) => {
    // 1. Page pagination
    const pageRes = await request.get('/api/lokasi?page=1&limit=10');
    expect(pageRes.status()).toBe(200);
    const pageJson = await pageRes.json();
    expect(pageJson.type).toBe('FeatureCollection');
    expect(pageJson.features.length).toBe(10);
    expect(pageJson.metadata.page).toBe(1);
    expect(pageJson.metadata.total).toBeGreaterThan(10);
    expect(pageJson.metadata.totalPages).toBeGreaterThan(1);

    // Validasi struktur GeoJSON Point [lng, lat]
    const first = pageJson.features[0];
    expect(first.type).toBe('Feature');
    expect(first.geometry.type).toBe('Point');
    expect(first.geometry.coordinates[0]).toBeGreaterThan(106); // longitude Bogor
    expect(first.geometry.coordinates[1]).toBeLessThan(-6); // latitude Bogor

    // 2. Cursor pagination
    const cursorRes = await request.get('/api/lokasi?limit=5');
    expect(cursorRes.status()).toBe(200);
    const cursorJson = await cursorRes.json();
    expect(cursorJson.metadata.nextCursor).toBeTruthy();

    const nextCursorRes = await request.get(`/api/lokasi?limit=5&cursor=${cursorJson.metadata.nextCursor}`);
    expect(nextCursorRes.status()).toBe(200);
    const nextCursorJson = await nextCursorRes.json();
    expect(nextCursorJson.features[0].properties.id).toBeGreaterThan(cursorJson.metadata.nextCursor);

    // 3. PostGIS spatial query (ST_DWithin + ST_Distance ordered ASC)
    const spatialRes = await request.get('/api/lokasi?lat=-6.5971&lng=106.806&radius=5000&urut=jarak&limit=20');
    expect(spatialRes.status()).toBe(200);
    const spatialJson = await spatialRes.json();
    expect(spatialJson.features.length).toBeGreaterThan(0);

    let prevDist = -1;
    for (const f of spatialJson.features) {
      expect(typeof f.properties.jarak).toBe('number');
      expect(f.properties.jarak).toBeLessThanOrEqual(5000.1);
      expect(f.properties.jarak).toBeGreaterThanOrEqual(prevDist);
      prevDist = f.properties.jarak;
    }

    // 4. BBox filter
    const bboxRes = await request.get('/api/lokasi?bbox=106.75,-6.65,106.85,-6.55&limit=10');
    expect(bboxRes.status()).toBe(200);
    const bboxJson = await bboxRes.json();
    expect(bboxJson.features.length).toBeGreaterThan(0);
  });

  test('GET /api/lokasi rejects malformed query parameters with 400', async ({ request }) => {
    const badQueries = [
      '/api/lokasi?kategori=abc',
      '/api/lokasi?lat=-6.5971', // lng missing
      '/api/lokasi?lat=999&lng=106.8',
      '/api/lokasi?radius=5000', // lat/lng missing
      '/api/lokasi?lat=-6.5971&lng=106.806&radius=200000',
      '/api/lokasi?bbox=106.9,-6.5,106.7,-6.6', // min > max
      '/api/lokasi?urut=nama',
      '/api/lokasi?page=1&cursor=10',
    ];

    for (const url of badQueries) {
      const res = await request.get(url);
      expect(res.status(), `${url} harus mengembalikan 400`).toBe(400);
    }
  });

  test('GET /api/lokasi/[id] returns single GeoJSON Feature, 400 for invalid ID, and 404 for unknown ID', async ({
    request,
  }) => {
    const listRes = await request.get('/api/lokasi?limit=1');
    const firstId = (await listRes.json()).features[0].properties.id as number;

    const okRes = await request.get(`/api/lokasi/${firstId}`);
    expect(okRes.status()).toBe(200);
    const feat = await okRes.json();
    expect(feat.type).toBe('Feature');
    expect(feat.properties.id).toBe(firstId);

    expect((await request.get('/api/lokasi/abc')).status()).toBe(400);
    expect((await request.get('/api/lokasi/99999999')).status()).toBe(404);
  });

  test('GET /api/facilities/nearest supports medical, safety, sport types and validates queries', async ({
    request,
  }) => {
    const medRes = await request.get('/api/facilities/nearest?type=medical&lat=-6.5971&lng=106.806&radius=10000&limit=3');
    expect(medRes.status()).toBe(200);
    const medJson = await medRes.json();
    expect(medJson.success).toBe(true);
    expect(medJson.data.type).toBe('medical');
    expect(Array.isArray(medJson.data.facilities)).toBe(true);
    expect(medJson.data.facilities.length).toBeGreaterThan(0);
    expect(medJson.data.metadata.incompleteDataWarning).toBe(false);

    const safetyRes = await request.get('/api/facilities/nearest?type=safety&lat=-6.5971&lng=106.806');
    expect(safetyRes.status()).toBe(200);
    const safetyJson = await safetyRes.json();
    expect(safetyJson.data.facility).toBeTruthy();

    const sportRes = await request.get('/api/facilities/nearest?type=sport&lat=-6.5971&lng=106.806&radius=25000');
    expect(sportRes.status()).toBe(200);
    const sportJson = await sportRes.json();
    expect(sportJson.data.metadata.incompleteDataWarning).toBe(true);

    const badRes = await request.get('/api/facilities/nearest?type=invalid&lat=-6.5971&lng=106.806');
    expect(badRes.status()).toBe(400);
    expect((await badRes.json()).code).toBe('INVALID_QUERY');
  });

  test('GET /api/katalog and public beranda endpoints (/fitur, /footer, /section) return valid payloads', async ({
    request,
  }) => {
    const katalogRes = await request.get('/api/katalog');
    expect(katalogRes.status()).toBe(200);
    expect(katalogRes.headers()['content-type']).toContain('application/geo+json');
    expect(katalogRes.headers()['content-disposition']).toContain('katalog-sigap-bogor.geojson');
    const katalogJson = await katalogRes.json();
    expect(katalogJson.type).toBe('FeatureCollection');
    expect(katalogJson.metadata.jumlah).toBe(katalogJson.features.length);

    const fiturRes = await request.get('/api/beranda/fitur');
    expect(fiturRes.status()).toBe(200);
    const fiturJson = await fiturRes.json();
    expect(fiturJson.success).toBe(true);
    expect(fiturJson.data.length).toBeGreaterThanOrEqual(4);

    const footerRes = await request.get('/api/beranda/footer');
    expect(footerRes.status()).toBe(200);
    const footerJson = await footerRes.json();
    expect(footerJson.success).toBe(true);
    expect(footerJson.data?.nama).toBeTruthy();

    const sectionRes = await request.get('/api/beranda/section');
    expect(sectionRes.status()).toBe(200);
    const sectionJson = await sectionRes.json();
    expect(sectionJson.success).toBe(true);
    expect(Array.isArray(sectionJson.data.gambar)).toBe(true);
  });

  test('GET /api/lokasi supports server-side wilayah filter and rejects invalid wilayah with 400', async ({
    request,
  }) => {
    const kotaRes = await request.get('/api/lokasi?wilayah=Kota+Bogor&limit=20');
    expect(kotaRes.status()).toBe(200);
    const kotaJson = await kotaRes.json();
    expect(kotaJson.features.length).toBeGreaterThan(0);
    expect(
      kotaJson.features.every((f: { properties: { wilayah: string } }) => f.properties.wilayah === 'Kota Bogor')
    ).toBe(true);

    const kabRes = await request.get('/api/lokasi?wilayah=Kabupaten+Bogor&limit=20');
    expect(kabRes.status()).toBe(200);
    const kabJson = await kabRes.json();
    expect(kabJson.features.length).toBeGreaterThan(0);
    expect(
      kabJson.features.every(
        (f: { properties: { wilayah: string } }) => f.properties.wilayah === 'Kabupaten Bogor'
      )
    ).toBe(true);

    const badRes = await request.get('/api/lokasi?wilayah=Jakarta+Selatan');
    expect(badRes.status()).toBe(400);
  });
});

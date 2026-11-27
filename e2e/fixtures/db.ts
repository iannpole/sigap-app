import pg from 'pg';
import { assertSafeTestDatabase } from './env';

/**
 * Menjalankan callback terhadap database TESTING (tervalidasi oleh assertSafeTestDatabase).
 * Hanya digunakan untuk verifikasi integritas seed data & pembersihan artefak test yang tidak punya endpoint DELETE.
 */
export async function withTestDb<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const env = assertSafeTestDatabase();
  const client = new pg.Client({
    connectionString: env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function countLokasi(): Promise<number> {
  return withTestDb(async (client) => {
    const res = await client.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM lokasi_layanans');
    return res.rows[0].c;
  });
}

export async function clearTestRateLimits(
  patterns: string[] = [
    'login-ip:198.51.100.%',
    'login-user:e2e_%',
    'login-ip:unknown',
    'login-ip:127.0.0.1',
    'login-ip:::1',
    'login-ip:::ffff:127.0.0.1',
  ]
): Promise<void> {
  await withTestDb(async (client) => {
    for (const pattern of patterns) {
      await client.query('DELETE FROM rate_limits WHERE "key" LIKE $1', [pattern]);
    }
  });
}

export async function deleteTestKategoriById(id: number): Promise<void> {
  await withTestDb(async (client) => {
    await client.query('DELETE FROM sub_kategori WHERE kategori_id = $1', [id]);
    await client.query('DELETE FROM kategori WHERE id = $1', [id]);
  });
}

export async function deleteTestSubKategoriById(id: number): Promise<void> {
  await withTestDb(async (client) => {
    await client.query('DELETE FROM sub_kategori WHERE id = $1', [id]);
  });
}

export async function deleteTestLokasiByPrefix(prefix: string): Promise<number> {
  return withTestDb(async (client) => {
    const res = await client.query('DELETE FROM lokasi_layanans WHERE nama LIKE $1', [`${prefix}%`]);
    return res.rowCount ?? 0;
  });
}

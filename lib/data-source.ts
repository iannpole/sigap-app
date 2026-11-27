import 'reflect-metadata';
import { DataSource } from 'typeorm';
import pg from 'pg';
import { entities, LokasiLayanan } from '../entities';

declare global {
  var __typeormDataSourceCache: WeakMap<object, Map<string, Promise<DataSource>>> | undefined;
}

/**
 * Mengembalikan singleton TypeORM DataSource per set class entity dan DATABASE_URL.
 * Menggunakan WeakMap berbasis referensi class entity agar chunk server Next.js (SSR vs API)
 * maupun HMR dev tidak saling memanggil ds.destroy() pada pool yang masih digunakan request lain.
 */
export async function getDataSource(): Promise<DataSource> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set. Please define DATABASE_URL in your environment variables.'
    );
  }

  const cache = (globalThis.__typeormDataSourceCache ??= new WeakMap());
  let byUrl = cache.get(LokasiLayanan);
  if (!byUrl) {
    byUrl = new Map();
    cache.set(LokasiLayanan, byUrl);
  }

  const existingPromise = byUrl.get(url);
  if (existingPromise) {
    try {
      const ds = await existingPromise;
      if (ds.isInitialized) {
        return ds;
      }
    } catch {
      // Reset jika inisialisasi sebelumnya gagal
    }
    if (byUrl.get(url) === existingPromise) {
      byUrl.delete(url);
    }
  }

  const dataSource = new DataSource({
    type: 'postgres',
    url,
    driver: pg,
    ssl: { rejectUnauthorized: false },
    entities,
    synchronize: false,
    installExtensions: false,
    logging: ['error', 'warn'],
    extra: {
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
    },
  });

  const initPromise = dataSource.initialize().catch((err) => {
    if (byUrl.get(url) === initPromise) {
      byUrl.delete(url);
    }
    throw err;
  });

  byUrl.set(url, initPromise);
  return initPromise;
}

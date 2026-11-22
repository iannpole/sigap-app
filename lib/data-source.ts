import 'reflect-metadata';
import { DataSource } from 'typeorm';
import pg from 'pg';
import { entities } from '../entities';
import { LokasiLayanan, BerandaSection, BerandaGambar } from '../entities';

declare global {
  var __typeormDataSourcePromise: Promise<DataSource> | undefined;
}

export async function getDataSource(): Promise<DataSource> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set. Please define DATABASE_URL in your environment variables.'
    );
  }

  if (globalThis.__typeormDataSourcePromise) {
    try {
      const ds = await globalThis.__typeormDataSourcePromise;
      if (ds.isInitialized) {
        // Dev server hot reload caches old entity metadata; recreate when a known column is missing.
        const meta = ds.hasMetadata(LokasiLayanan) ? ds.getMetadata(LokasiLayanan) : null;
        if (meta && meta.findColumnWithPropertyName('detailFasilitas') && ds.hasMetadata(BerandaSection) && ds.hasMetadata(BerandaGambar)) {
          return ds;
        }
        await ds.destroy().catch(() => {});
      }
    } catch {
      // Reset if the cached promise failed
    }
    globalThis.__typeormDataSourcePromise = undefined;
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
    globalThis.__typeormDataSourcePromise = undefined;
    throw err;
  });

  globalThis.__typeormDataSourcePromise = initPromise;
  return initPromise;
}

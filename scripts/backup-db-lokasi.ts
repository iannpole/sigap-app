import 'reflect-metadata';
import * as nextEnv from '@next/env';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getDataSource } from '../lib/data-source';

const loadEnvConfig =
  (nextEnv as any).loadEnvConfig || (nextEnv as any).default?.loadEnvConfig;
if (typeof loadEnvConfig === 'function') loadEnvConfig(process.cwd());

export async function backupLokasiTable(): Promise<{ file: string; count: number }> {
  const ds = await getDataSource();
  try {
    const rows = await ds.query(`
      SELECT
        l.id,
        l.nama,
        l.sub_kategori_id AS "subKategoriId",
        s.nama_sub_kategori AS "subKategori",
        k.id AS "kategoriId",
        k.nama_kategori AS "kategori",
        l.wilayah,
        ST_X(l.koordinat::geometry) AS lng,
        ST_Y(l.koordinat::geometry) AS lat,
        l.alamat,
        l.no_kontak AS "noKontak",
        l.jam_operasional AS "jamOperasional",
        l.foto_url AS "fotoUrl",
        l.deskripsi,
        l.detail_fasilitas AS "detailFasilitas",
        l.created_by AS "createdBy",
        l.created_at AS "createdAt",
        l.updated_at AS "updatedAt"
      FROM lokasi_layanans l
      LEFT JOIN sub_kategori s ON s.id = l.sub_kategori_id
      LEFT JOIN kategori k ON k.id = s.kategori_id
      ORDER BY l.id ASC
    `);

    const backupDir = path.join(process.cwd(), 'data', 'geojson', 'backup');
    mkdirSync(backupDir, { recursive: true });

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const payload = {
      exportedAt: new Date().toISOString(),
      table: 'lokasi_layanans',
      count: rows.length,
      rows,
    };

    const stampedFile = path.join(backupDir, `lokasi_layanans_${stamp}.json`);
    const latestFile = path.join(backupDir, 'lokasi_layanans_latest.json');
    const content = JSON.stringify(payload, null, 2);
    writeFileSync(stampedFile, content, 'utf8');
    writeFileSync(latestFile, content, 'utf8');

    return { file: stampedFile, count: rows.length };
  } finally {
    await ds.destroy();
  }
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('backup-db-lokasi.ts')) {
  backupLokasiTable()
    .then(({ file, count }) => {
      console.log(`Backup lokasi_layanans selesai: ${count} baris disimpan ke ${file}`);
    })
    .catch((err) => {
      console.error('Gagal membackup tabel lokasi_layanans:', err);
      process.exit(1);
    });
}

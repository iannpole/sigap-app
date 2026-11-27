import 'reflect-metadata';
import * as nextEnv from '@next/env';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { EntityManager } from 'typeorm';
import { getDataSource } from '../lib/data-source';
import { Kategori, SubKategori } from '../entities';
import type { DetailFasilitas } from '../lib/lokasi-input';
import { backupLokasiTable } from './backup-db-lokasi';

const loadEnvConfig =
  (nextEnv as any).loadEnvConfig || (nextEnv as any).default?.loadEnvConfig;
if (typeof loadEnvConfig === 'function') loadEnvConfig(process.cwd());

interface Source {
  file: string;
  kategori: string;
  namaField: string;
  subField: string;
}

const SOURCES: Source[] = [
  { file: 'kesehatan.geojson', kategori: 'Kesehatan', namaField: 'nama_faskes', subField: 'kategori' },
  { file: 'kepolisian.geojson', kategori: 'Keamanan', namaField: 'nama_kantor', subField: 'tingkat' },
  { file: 'damkar.geojson', kategori: 'Keselamatan', namaField: 'nama_pos', subField: 'kategori' },
  { file: 'umum.geojson', kategori: 'Hiburan', namaField: 'nama_taman', subField: 'kategori' },
];

const WILAYAH = ['Kota Bogor', 'Kabupaten Bogor'];
const BOGOR_BBOX = { minLng: 106.35, maxLng: 107.3, minLat: -7.0, maxLat: -6.2 };

interface EnrichedRecord {
  alamat: string | null;
  noKontak: string | null;
  jamOperasional: string | null;
  fotoUrl: string | null;
  deskripsi: string | null;
  detailFasilitas: DetailFasilitas | null;
  sources?: string[];
}

interface SkipStat {
  total: number;
  byReason: Record<string, number>;
  samples: string[];
}

const skipStats: Record<string, SkipStat> = {};
const warnLog: string[] = [];

function recordSkip(file: string, idx: number, reasonKey: string, detail: string) {
  const st = (skipStats[file] ??= { total: 0, byReason: {}, samples: [] });
  st.total++;
  st.byReason[reasonKey] = (st.byReason[reasonKey] ?? 0) + 1;
  if (st.samples.length < 5) {
    st.samples.push(`feature #${idx} (${reasonKey}): ${detail}`);
  }
}

interface Row {
  nama: string;
  sub: string;
  wilayah: string;
  lng: number;
  lat: number;
  alamat: string | null;
  noKontak: string | null;
  jamOperasional: string | null;
  fotoUrl: string | null;
  deskripsi: string | null;
  detailFasilitas: DetailFasilitas | null;
  osmKey: string | null;
}

function str(v: unknown, maxLen?: number): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  return maxLen ? trimmed.slice(0, maxLen).trim() : trimmed;
}

function makeNaturalKey(kategori: string, wilayah: string, nama: string): string {
  return `${kategori.toLowerCase()}|${wilayah.toLowerCase()}|${nama.toLowerCase().replace(/\s+/g, ' ').trim()}`;
}

function loadEnrichment(): Record<string, EnrichedRecord> {
  const p = path.join(process.cwd(), 'data', 'enrichment.json');
  if (!existsSync(p)) return {};
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8'));
    return parsed?.records && typeof parsed.records === 'object' ? parsed.records : {};
  } catch {
    return {};
  }
}

function parseFile(src: Source, enrichedMap: Record<string, EnrichedRecord>): Row[] {
  const full = path.join(process.cwd(), 'data', 'geojson', src.file);
  const json = JSON.parse(readFileSync(full, 'utf8'));
  const feats: any[] = Array.isArray(json?.features) ? json.features : [];
  const rows: Row[] = [];
  const seenKeys = new Set<string>();

  feats.forEach((f, i) => {
    if (f?.type !== 'Feature') {
      return recordSkip(src.file, i, 'bukan_feature_geojson', `type="${f?.type}"`);
    }
    const p = f.properties ?? {};
    const nama = str(p[src.namaField], 150);
    if (!nama) return recordSkip(src.file, i, 'nama_kosong', `${src.namaField} kosong`);

    const sub = str(p[src.subField], 50);
    if (!sub) return recordSkip(src.file, i, 'subkategori_kosong', `nama="${nama}"`);

    const wilayah = str(p.wilayah, 30);
    if (!wilayah || !WILAYAH.includes(wilayah)) {
      return recordSkip(src.file, i, 'wilayah_tidak_valid', `wilayah="${p.wilayah}" (nama: ${nama})`);
    }

    const g = f.geometry;
    const c = g?.coordinates;
    if (
      g?.type !== 'Point' ||
      !Array.isArray(c) ||
      c.length < 2 ||
      typeof c[0] !== 'number' ||
      typeof c[1] !== 'number' ||
      !Number.isFinite(c[0]) ||
      !Number.isFinite(c[1]) ||
      Math.abs(c[0]) > 180 ||
      Math.abs(c[1]) > 90
    ) {
      return recordSkip(src.file, i, 'koordinat_tidak_valid', `nama="${nama}"`);
    }

    const [lng, lat] = c as [number, number];
    if (
      lng < BOGOR_BBOX.minLng || lng > BOGOR_BBOX.maxLng ||
      lat < BOGOR_BBOX.minLat || lat > BOGOR_BBOX.maxLat
    ) {
      warnLog.push(`[${src.file}] feature #${i} "${nama}": koordinat [${lng}, ${lat}] di luar bbox Bogor`);
    }

    const osmType = str(p.osm_type);
    const osmId = typeof p.osm_id === 'number' && Number.isFinite(p.osm_id) ? p.osm_id : null;
    const osmKey = osmType && osmId !== null ? `${osmType}/${osmId}` : null;
    const dedupKey = osmKey
      ? `osm:${src.kategori}:${osmKey}`
      : `nat:${makeNaturalKey(src.kategori, wilayah, nama)}:${lng.toFixed(5)}:${lat.toFixed(5)}`;

    if (seenKeys.has(dedupKey)) {
      return recordSkip(src.file, i, 'duplikat_dalam_file', `${dedupKey} ("${nama}")`);
    }
    seenKeys.add(dedupKey);

    const enr = osmKey ? enrichedMap[`${src.kategori.toLowerCase()}:${osmKey}`] : undefined;

    rows.push({
      nama,
      sub,
      wilayah,
      lng,
      lat,
      alamat: str(enr?.alamat ?? p.alamat),
      noKontak: str(enr?.noKontak ?? p.no_kontak, 30),
      jamOperasional: str(enr?.jamOperasional ?? p.jam_operasional, 100),
      fotoUrl: str(enr?.fotoUrl, 255),
      deskripsi: str(enr?.deskripsi, 500),
      detailFasilitas: enr?.detailFasilitas ?? null,
      osmKey,
    });
  });
  return rows;
}

async function findOrCreateKategori(em: EntityManager, nama: string) {
  const repo = em.getRepository(Kategori);
  return (
    (await repo.findOneBy({ namaKategori: nama })) ??
    (await repo.save(repo.create({ namaKategori: nama })))
  );
}

async function findOrCreateSub(em: EntityManager, kategoriId: number, nama: string) {
  const repo = em.getRepository(SubKategori);
  return (
    (await repo.findOneBy({ kategoriId, namaSubKategori: nama })) ??
    (await repo.save(repo.create({ kategoriId, namaSubKategori: nama })))
  );
}

interface ExistingDbRow {
  id: number;
  subKategoriId: number;
  kategoriNama: string;
  nama: string;
  wilayah: string;
  lng: number;
  lat: number;
  alamat: string | null;
  noKontak: string | null;
  jamOperasional: string | null;
  fotoUrl: string | null;
  deskripsi: string | null;
  detailFasilitas: Record<string, unknown> | null;
  createdBy: number | null;
}

/**
 * Menggabungkan detail_fasilitas secara non-destruktif:
 * nilai manual yang sudah ada di DB (mis. kapasitas tempat tidur, layanan khusus RS PMI)
 * diprioritaskan dan TIDAK ditimpa oleh hasil enrichment otomatis.
 */
function mergeDetailFasilitas(
  existing: Record<string, unknown> | null,
  incoming: DetailFasilitas | null,
  osmKey: string | null
): Record<string, unknown> | null {
  const merged: Record<string, unknown> = {};
  if (incoming) {
    for (const [k, v] of Object.entries(incoming)) {
      if (v !== null && v !== undefined) merged[k] = v;
    }
  }
  if (existing) {
    for (const [k, v] of Object.entries(existing)) {
      if (v === null || v === undefined) continue;
      if (Array.isArray(v) && v.length === 0 && Array.isArray(merged[k]) && (merged[k] as unknown[]).length > 0) {
        continue;
      }
      merged[k] = v;
    }
  }
  if (osmKey) merged.sumberOsm = osmKey;
  return Object.keys(merged).length > 0 ? merged : null;
}

function stableJson(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  const obj = v as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`).join(',') + '}';
}

async function main() {
  const latestBackupPath = path.join(process.cwd(), 'data', 'geojson', 'backup', 'lokasi_layanans_latest.json');
  if (!existsSync(latestBackupPath)) {
    const b = await backupLokasiTable();
    console.log(`[backup] Backup awal lokasi_layanans dibuat (${b.count} baris): ${b.file}`);
  }

  const enrichedMap = loadEnrichment();
  const enrichedCount = Object.keys(enrichedMap).length;
  if (enrichedCount > 0) {
    console.log(`[enrichment] Memuat ${enrichedCount} entri enrichment dari data/enrichment.json`);
  }

  const parsed = SOURCES.map((s) => ({ src: s, rows: parseFile(s, enrichedMap) }));
  const ds = await getDataSource();

  const summary: Record<
    string,
    { subs: Record<string, number>; inserted: number; updated: number; unchanged: number }
  > = {};
  let removedStale = 0;

  await ds.transaction(async (em) => {
    const existingRaw: any[] = await em.query(`
      SELECT
        l.id,
        l.sub_kategori_id AS "subKategoriId",
        k.nama_kategori AS "kategoriNama",
        l.nama,
        l.wilayah,
        ST_X(l.koordinat::geometry) AS lng,
        ST_Y(l.koordinat::geometry) AS lat,
        l.alamat,
        l.no_kontak AS "noKontak",
        l.jam_operasional AS "jamOperasional",
        l.foto_url AS "fotoUrl",
        l.deskripsi,
        l.detail_fasilitas AS "detailFasilitas",
        l.created_by AS "createdBy"
      FROM lokasi_layanans l
      INNER JOIN sub_kategori s ON s.id = l.sub_kategori_id
      INNER JOIN kategori k ON k.id = s.kategori_id
      ORDER BY l.id ASC
    `);

    const existingRows: ExistingDbRow[] = existingRaw.map((r) => ({
      ...r,
      id: Number(r.id),
      subKategoriId: Number(r.subKategoriId),
      lng: Number(r.lng),
      lat: Number(r.lat),
    }));

    const byOsmKey = new Map<string, ExistingDbRow>();
    const byNaturalKey = new Map<string, ExistingDbRow[]>();

    for (const row of existingRows) {
      const osm = typeof row.detailFasilitas?.sumberOsm === 'string' ? row.detailFasilitas.sumberOsm : null;
      if (osm) {
        byOsmKey.set(`${row.kategoriNama.toLowerCase()}:${osm}`, row);
      }
      const nat = makeNaturalKey(row.kategoriNama, row.wilayah, row.nama);
      const bucket = byNaturalKey.get(nat) ?? [];
      bucket.push(row);
      byNaturalKey.set(nat, bucket);
    }

    const claimedIds = new Set<number>();

    for (const { src, rows } of parsed) {
      const kat = await findOrCreateKategori(em, src.kategori);
      const subIds = new Map<string, number>();
      const stat = (summary[src.kategori] = { subs: {}, inserted: 0, updated: 0, unchanged: 0 });

      for (const r of rows) {
        if (!subIds.has(r.sub)) {
          subIds.set(r.sub, (await findOrCreateSub(em, kat.id, r.sub)).id);
        }
        stat.subs[r.sub] = (stat.subs[r.sub] ?? 0) + 1;
      }

      for (const r of rows) {
        const subKategoriId = subIds.get(r.sub)!;
        let match: ExistingDbRow | undefined;

        if (r.osmKey) {
          const candidate = byOsmKey.get(`${src.kategori.toLowerCase()}:${r.osmKey}`);
          if (candidate && !claimedIds.has(candidate.id)) match = candidate;
        }
        if (!match) {
          const nat = makeNaturalKey(src.kategori, r.wilayah, r.nama);
          const list = byNaturalKey.get(nat);
          match = list?.find((item) => !claimedIds.has(item.id));
        }

        if (match) {
          claimedIds.add(match.id);
          // Pertahankan nilai manual/kaya yang sudah ada di DB; isi kolom yang masih null dari enrichment
          const nextAlamat = match.alamat ?? r.alamat ?? null;
          const nextKontak = match.noKontak ?? r.noKontak ?? null;
          const nextJam = match.jamOperasional ?? r.jamOperasional ?? null;
          const nextFoto = match.fotoUrl ?? r.fotoUrl ?? null;
          const nextDeskripsi = match.deskripsi ?? r.deskripsi ?? null;
          const nextDetail = mergeDetailFasilitas(match.detailFasilitas, r.detailFasilitas, r.osmKey);

          const sameCoord =
            Math.abs(match.lng - r.lng) < 1e-6 && Math.abs(match.lat - r.lat) < 1e-6;
          const isUnchanged =
            match.subKategoriId === subKategoriId &&
            match.nama === r.nama &&
            match.wilayah === r.wilayah &&
            sameCoord &&
            match.alamat === nextAlamat &&
            match.noKontak === nextKontak &&
            match.jamOperasional === nextJam &&
            match.fotoUrl === nextFoto &&
            match.deskripsi === nextDeskripsi &&
            stableJson(match.detailFasilitas) === stableJson(nextDetail);

          if (isUnchanged) {
            stat.unchanged++;
            continue;
          }

          await em.query(
            `
            UPDATE lokasi_layanans
            SET
              sub_kategori_id = $1,
              nama = $2,
              wilayah = $3,
              koordinat = ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography,
              alamat = $6,
              no_kontak = $7,
              jam_operasional = $8,
              foto_url = $9,
              deskripsi = $10,
              detail_fasilitas = $11::jsonb,
              updated_at = NOW()
            WHERE id = $12
            `,
            [
              subKategoriId,
              r.nama,
              r.wilayah,
              r.lng,
              r.lat,
              nextAlamat,
              nextKontak,
              nextJam,
              nextFoto,
              nextDeskripsi,
              nextDetail ? JSON.stringify(nextDetail) : null,
              match.id,
            ]
          );
          stat.updated++;
        } else {
          const detail = mergeDetailFasilitas(null, r.detailFasilitas, r.osmKey);
          await em.query(
            `
            INSERT INTO lokasi_layanans (
              sub_kategori_id, nama, wilayah, koordinat,
              alamat, no_kontak, jam_operasional, foto_url, deskripsi, detail_fasilitas
            )
            VALUES (
              $1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography,
              $6, $7, $8, $9, $10, $11::jsonb
            )
            `,
            [
              subKategoriId,
              r.nama,
              r.wilayah,
              r.lng,
              r.lat,
              r.alamat,
              r.noKontak,
              r.jamOperasional,
              r.fotoUrl,
              r.deskripsi,
              detail ? JSON.stringify(detail) : null,
            ]
          );
          stat.inserted++;
        }
      }
    }

    const staleSeedIds = existingRows
      .filter((r) => r.createdBy === null && !claimedIds.has(r.id))
      .map((r) => r.id);

    if (staleSeedIds.length > 0) {
      const delRes = await em.query(
        `DELETE FROM lokasi_layanans WHERE id = ANY($1::int[]) AND created_by IS NULL`,
        [staleSeedIds]
      );
      removedStale = Array.isArray(delRes) ? delRes[1] ?? staleSeedIds.length : staleSeedIds.length;
    }

    await em.query(`
      DELETE FROM sub_kategori s
      WHERE NOT EXISTS (
        SELECT 1 FROM lokasi_layanans l WHERE l.sub_kategori_id = s.id
      )
    `);
  });

  console.log('\n=== RINGKASAN SEED IDEMPOTENT ===');
  let totIns = 0, totUpd = 0, totUnc = 0;
  for (const [kat, s] of Object.entries(summary)) {
    totIns += s.inserted;
    totUpd += s.updated;
    totUnc += s.unchanged;
    const totKat = s.inserted + s.updated + s.unchanged;
    console.log(
      `${kat}: ${totKat} lokasi (${Object.keys(s.subs).length} sub-kategori | baru=${s.inserted}, diperbarui=${s.updated}, tetap=${s.unchanged})`
    );
    for (const [sub, n] of Object.entries(s.subs)) console.log(`   - ${sub}: ${n}`);
  }
  console.log(
    `Total aktif: ${totIns + totUpd + totUnc} | Baru: ${totIns} | Diperbarui: ${totUpd} | Tidak berubah: ${totUnc} | Seed usang dihapus: ${removedStale}`
  );

  const [{ k }] = await ds.query('SELECT COUNT(*)::int AS k FROM "kategori"');
  const [{ s }] = await ds.query('SELECT COUNT(*)::int AS s FROM "sub_kategori"');
  const [{ l }] = await ds.query('SELECT COUNT(*)::int AS l FROM "lokasi_layanans"');
  console.log(`DB saat ini: kategori=${k}, sub_kategori=${s}, lokasi_layanans=${l}`);

  const skippedFiles = Object.entries(skipStats);
  if (skippedFiles.length === 0) {
    console.log('\nStatistik dilewati saat parse GeoJSON: 0 fitur dilewati.');
  } else {
    console.log('\nStatistik dilewati saat parse GeoJSON:');
    for (const [file, st] of skippedFiles) {
      console.log(`  [${file}] total=${st.total}`, st.byReason);
      st.samples.forEach((sample) => console.log(`    contoh: ${sample}`));
    }
  }

  if (warnLog.length > 0) {
    console.log(`Warnings (${warnLog.length}):`);
    warnLog.slice(0, 10).forEach((m) => console.log('  ' + m));
  }

  await ds.destroy();
}

main().catch((err) => {
  console.error('Seed gagal (transaksi di-rollback):', err);
  process.exit(1);
});

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { DetailFasilitas } from '../lib/lokasi-input';

interface SourceSpec {
  key: 'kesehatan' | 'kepolisian' | 'damkar' | 'umum';
  file: string;
  kategori: 'Kesehatan' | 'Keamanan' | 'Keselamatan' | 'Hiburan';
  namaField: 'nama_faskes' | 'nama_kantor' | 'nama_pos' | 'nama_taman';
  subField: 'kategori' | 'tingkat';
}

const SPECS: SourceSpec[] = [
  { key: 'kesehatan', file: 'kesehatan.geojson', kategori: 'Kesehatan', namaField: 'nama_faskes', subField: 'kategori' },
  { key: 'kepolisian', file: 'kepolisian.geojson', kategori: 'Keamanan', namaField: 'nama_kantor', subField: 'tingkat' },
  { key: 'damkar', file: 'damkar.geojson', kategori: 'Keselamatan', namaField: 'nama_pos', subField: 'kategori' },
  { key: 'umum', file: 'umum.geojson', kategori: 'Hiburan', namaField: 'nama_taman', subField: 'kategori' },
];

const UA = 'SIGAP-Bogor-Enrich/1.0 (https://github.com/iannpole/sigap-app; ODbL compliant)';
const GEOJSON_DIR = path.join(process.cwd(), 'data', 'geojson');
const OVERPASS_CACHE_DIR = path.join(process.cwd(), '.cache', 'overpass');
const ENRICH_CACHE_DIR = path.join(process.cwd(), '.cache', 'enrich');
const OUTPUT_PATH = path.join(process.cwd(), 'data', 'enrichment.json');

const args = new Set(process.argv.slice(2));
const SKIP_NOMINATIM = args.has('--skip-nominatim');
const FORCE_REFRESH = args.has('--refresh');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function loadJsonCache<T>(file: string, fallback: T): T {
  const full = path.join(ENRICH_CACHE_DIR, file);
  if (!FORCE_REFRESH && existsSync(full)) {
    try {
      return JSON.parse(readFileSync(full, 'utf8')) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function saveJsonCache(file: string, data: unknown) {
  mkdirSync(ENRICH_CACHE_DIR, { recursive: true });
  writeFileSync(path.join(ENRICH_CACHE_DIR, file), JSON.stringify(data, null, 2), 'utf8');
}

function cleanText(v: string | null | undefined, maxLen?: number): string | null {
  if (!v) return null;
  const decoded = v
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!decoded) return null;
  return maxLen ? decoded.slice(0, maxLen).trim() : decoded;
}

function cleanPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(/[;|/,]/)[0]?.replace(/[^\d+\-()\s]/g, '').replace(/\s+/g, ' ').trim();
  if (!first) return null;
  const digits = first.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 15) return null;
  return first.slice(0, 30);
}

function normHospitalName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\brumah\s+sakit\s+umum\s+daerah\b/g, 'rsud')
    .replace(/\brumah\s+sakit\s+umum\b/g, 'rs')
    .replace(/\brumah\s+sakit\s+ibu\s*(dan|&)\s*anak\b/g, 'rsia')
    .replace(/\brumah\s+sakit\s+khusus\b/g, 'rsk')
    .replace(/\brumah\s+sakit\s+jiwa\b/g, 'rsj')
    .replace(/\brumah\s+sakit\s+paru\b/g, 'rsp')
    .replace(/\brumah\s+sakit\b/g, 'rs')
    .replace(/\brsu\b/g, 'rs')
    .replace(/\bdr\.?\s*/g, '')
    .replace(/\bh\.?\s*/g, '')
    .replace(/\bk\.?\s*h\.?\s*/g, '')
    .replace(/\bm\.?\s*/g, '')
    .replace(/\b(umum|daerah|hospital|hospitals|kota|kabupaten|bogor)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(s: string): Set<string> {
  return new Set(
    s
      .split(' ')
      .filter((t) => t.length >= 2 && !['rs', 'rsud', 'rsia', 'rsj', 'rsp', 'rsk', 'dan', 'di'].includes(t))
  );
}

interface SirsHospital {
  kode: string;
  nama: string;
  kab: string;
  alamat: string;
  TELEPON: string;
  pemilik: string;
  kelas: string;
  jenis: string;
}

async function fetchSirsBogor(): Promise<SirsHospital[]> {
  const cached = loadJsonCache<{ fetchedAt: string; data: SirsHospital[] } | null>('sirs_jabar.json', null);
  if (cached?.data) {
    console.log(`[sirs] Memakai cache lokal (${cached.data.length} RS di Bogor, diambil ${cached.fetchedAt})`);
    return cached.data;
  }

  console.log('[sirs] Mengambil direktori resmi RS Jawa Barat dari SIRS Kemenkes RI...');
  try {
    const res = await fetch('https://sirs.kemkes.go.id/fo/home/rekap_rs_all?id=32', {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { data?: SirsHospital[] };
    const bogor = (json.data ?? []).filter((r) => /bogor/i.test(r.kab ?? ''));
    saveJsonCache('sirs_jabar.json', {
      source: 'SIRS Online Kementerian Kesehatan RI (https://sirs.kemkes.go.id)',
      fetchedAt: new Date().toISOString(),
      data: bogor,
    });
    console.log(`  -> Berhasil memuat ${bogor.length} RS terdaftar di Kota & Kabupaten Bogor dari SIRS Kemenkes.`);
    return bogor;
  } catch (err) {
    console.warn(`  -> Gagal mengambil SIRS Kemenkes: ${(err as Error).message}`);
    return [];
  }
}

function matchSirsHospital(nama: string, wilayah: string, sirsList: SirsHospital[]): SirsHospital | null {
  if (/\bigd\b/i.test(nama)) return null;
  const targetNorm = normHospitalName(nama);
  const targetTokens = tokenSet(targetNorm);
  if (targetTokens.size === 0) return null;

  let best: SirsHospital | null = null;
  let bestScore = 0;

  for (const r of sirsList) {
    const rWilayah = /^kota\s+bogor$/i.test((r.kab ?? '').trim()) ? 'Kota Bogor' : 'Kabupaten Bogor';
    if (rWilayah !== wilayah) continue;

    const rNorm = normHospitalName(r.nama);
    if (rNorm === targetNorm && rNorm.length >= 3) return r;

    const rTokens = tokenSet(rNorm);
    if (rTokens.size === 0) continue;

    let overlap = 0;
    for (const t of targetTokens) {
      if (rTokens.has(t)) overlap++;
    }
    const minLen = Math.min(targetTokens.size, rTokens.size);
    const maxLen = Math.max(targetTokens.size, rTokens.size);
    const jaccard = overlap / (targetTokens.size + rTokens.size - overlap);
    const containment = overlap / minLen;

    // Cocok kuat jika semua token utama cocok atau Jaccard tinggi
    if ((containment === 1 && minLen >= 1 && maxLen <= minLen + 2) || jaccard >= 0.65) {
      const score = jaccard + containment * 0.5;
      if (score > bestScore) {
        bestScore = score;
        best = r;
      }
    }
  }
  return best;
}

interface WikiSummary {
  title: string;
  extract: string | null;
  thumbnail: string | null;
  url: string | null;
}

async function fetchWikiSummary(
  titleRaw: string,
  wikiCache: Record<string, WikiSummary | null>
): Promise<WikiSummary | null> {
  let lang = 'id';
  let title = titleRaw.trim();
  const colonIdx = title.indexOf(':');
  if (colonIdx === 2) {
    lang = title.slice(0, 2).toLowerCase();
    title = title.slice(3).trim();
  }
  const cacheKey = `${lang}:${title}`;
  if (cacheKey in wikiCache) return wikiCache[cacheKey];

  await sleep(250);
  try {
    const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      wikiCache[cacheKey] = null;
      return null;
    }
    const json = (await res.json()) as any;
    if (json?.type === 'disambiguation' || !json?.extract) {
      wikiCache[cacheKey] = null;
      return null;
    }
    const thumb = typeof json.thumbnail?.source === 'string' && json.thumbnail.source.startsWith('https://')
      ? json.thumbnail.source.slice(0, 255)
      : null;
    const summary: WikiSummary = {
      title: json.title ?? title,
      extract: cleanText(json.extract, 490),
      thumbnail: thumb,
      url: json.content_urls?.desktop?.page ?? null,
    };
    wikiCache[cacheKey] = summary;
    return summary;
  } catch {
    wikiCache[cacheKey] = null;
    return null;
  }
}

async function searchWikiExact(
  nama: string,
  wikiCache: Record<string, WikiSummary | null>
): Promise<WikiSummary | null> {
  const s = await fetchWikiSummary(nama, wikiCache);
  if (s && /bogor|cibinong|ciawi|sentul|puncak|cisarua|dramaga|cileungsi|parung/i.test(s.extract ?? '')) {
    return s;
  }
  return null;
}

interface WebsiteExtract {
  fetchedAt: string;
  ok: boolean;
  description: string | null;
  phone: string | null;
  openingHours: string | null;
}

function parseHtmlMetadata(html: string): { description: string | null; phone: string | null; openingHours: string | null } {
  let description: string | null = null;
  let phone: string | null = null;
  let openingHours: string | null = null;

  // 1) JSON-LD schema.org
  const ldMatches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const raw = JSON.parse(m[1].trim());
      const nodes = Array.isArray(raw) ? raw : raw?.['@graph'] ? raw['@graph'] : [raw];
      for (const n of nodes) {
        if (!n || typeof n !== 'object') continue;
        if (!phone && typeof n.telephone === 'string') phone = cleanPhone(n.telephone);
        if (!description && typeof n.description === 'string') description = cleanText(n.description, 480);
        if (!openingHours && typeof n.openingHours === 'string') openingHours = cleanText(n.openingHours, 100);
      }
    } catch {
      // Abaikan JSON-LD tidak valid
    }
  }

  // 2) Meta description / og:description
  if (!description) {
    const metaDesc =
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{25,600})["']/i) ??
      html.match(/<meta[^>]+content=["']([^"']{25,600})["'][^>]+name=["']description["']/i) ??
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{25,600})["']/i);
    if (metaDesc?.[1]) {
      const candidate = cleanText(metaDesc[1], 480);
      if (candidate && candidate.length >= 25 && !/wordpress|just another|coming soon|404|forbidden/i.test(candidate)) {
        description = candidate;
      }
    }
  }

  // 3) Tautan tel: atau nomor telepon area Bogor/Jabodetabek
  if (!phone) {
    const telMatch = html.match(/href=["']tel:([^"']+)["']/i);
    if (telMatch?.[1]) phone = cleanPhone(telMatch[1]);
  }
  if (!phone) {
    const plain = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, ' ');
    const phMatch = plain.match(/(?:\(0251\)|0251|\+62\s*251|\(021\)|021)[\s.-]?\d{3,4}[\s.-]?\d{3,4}/);
    if (phMatch?.[0]) phone = cleanPhone(phMatch[0]);
  }

  return { description, phone, openingHours };
}

async function fetchWebsiteMeta(
  urlRaw: string,
  webCache: Record<string, WebsiteExtract>
): Promise<WebsiteExtract> {
  const url = urlRaw.trim();
  if (url in webCache) return webCache[url];

  try {
    const parsedUrl = new URL(url);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      const fail: WebsiteExtract = { fetchedAt: new Date().toISOString(), ok: false, description: null, phone: null, openingHours: null };
      webCache[url] = fail;
      return fail;
    }

    const res = await fetch(url, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.5',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const fail: WebsiteExtract = { fetchedAt: new Date().toISOString(), ok: false, description: null, phone: null, openingHours: null };
      webCache[url] = fail;
      return fail;
    }

    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('text/html') && !ct.includes('application/xhtml')) {
      const fail: WebsiteExtract = { fetchedAt: new Date().toISOString(), ok: false, description: null, phone: null, openingHours: null };
      webCache[url] = fail;
      return fail;
    }

    const html = (await res.text()).slice(0, 250_000);
    const meta = parseHtmlMetadata(html);
    const out: WebsiteExtract = {
      fetchedAt: new Date().toISOString(),
      ok: true,
      ...meta,
    };
    webCache[url] = out;
    return out;
  } catch {
    const fail: WebsiteExtract = { fetchedAt: new Date().toISOString(), ok: false, description: null, phone: null, openingHours: null };
    webCache[url] = fail;
    return fail;
  }
}

interface NominatimCacheEntry {
  fetchedAt: string;
  alamat: string | null;
}

function formatNominatimAddress(addr: Record<string, string> | undefined, displayName: string | undefined): string | null {
  if (!addr) return cleanText(displayName, 300);

  const road = [addr.road, addr.house_number ? `No. ${addr.house_number}` : null].filter(Boolean).join(' ');
  const localArea = addr.neighbourhood || addr.hamlet || addr.quarter || null;
  const village = addr.village || addr.suburb || addr.city_district || null;
  const district =
    addr.city_district && addr.city_district !== village
      ? addr.city_district
      : addr.municipality && addr.municipality !== village
        ? addr.municipality
        : null;
  const region = addr.city || addr.county || addr.regency || null;
  const postcode = addr.postcode || null;

  const rawParts = [road, localArea, village, district, region, postcode].filter(Boolean) as string[];
  const deduped: string[] = [];
  for (const part of rawParts) {
    if (!deduped.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
      deduped.push(part);
    }
  }
  return deduped.length > 0 ? deduped.join(', ').slice(0, 300) : cleanText(displayName, 300);
}

async function reverseGeocodeNominatim(
  lat: number,
  lng: number,
  cacheKey: string,
  nomCache: Record<string, NominatimCacheEntry>
): Promise<string | null> {
  if (cacheKey in nomCache) return nomCache[cacheKey].alamat;

  // Hormati Nominatim Usage Policy: maksimal 1 request/detik
  await sleep(1100);
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&addressdetails=1&zoom=18&accept-language=id`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 429 || res.status >= 500) {
        await sleep(3000 * (attempt + 1));
        continue;
      }
      if (!res.ok) {
        nomCache[cacheKey] = { fetchedAt: new Date().toISOString(), alamat: null };
        return null;
      }
      const json = (await res.json()) as { address?: Record<string, string>; display_name?: string };
      const alamat = formatNominatimAddress(json.address, json.display_name);
      nomCache[cacheKey] = { fetchedAt: new Date().toISOString(), alamat };
      return alamat;
    } catch {
      await sleep(2000);
    }
  }
  return null;
}

export interface EnrichedRecord {
  alamat: string | null;
  noKontak: string | null;
  jamOperasional: string | null;
  fotoUrl: string | null;
  deskripsi: string | null;
  detailFasilitas: DetailFasilitas | null;
  sources: string[];
}

async function main() {
  mkdirSync(ENRICH_CACHE_DIR, { recursive: true });
  console.log('=== SIGAP BOGOR DATA ENRICHMENT (TAHAP 1 & TAHAP 2) ===');

  const sirsList = await fetchSirsBogor();
  const wikiCache = loadJsonCache<Record<string, WikiSummary | null>>('wikipedia.json', {});
  const webCache = loadJsonCache<Record<string, WebsiteExtract>>('websites.json', {});
  const nomCache = loadJsonCache<Record<string, NominatimCacheEntry>>('nominatim.json', {});

  const enrichedMap: Record<string, EnrichedRecord> = {};
  const stats = {
    total: 0,
    sirsMatched: 0,
    wikiMatched: 0,
    webMatched: 0,
    osmTagsUsed: 0,
    nominatimFilled: 0,
    finalAlamat: 0,
    finalKontak: 0,
    finalJam: 0,
    finalDeskripsi: 0,
    finalFoto: 0,
    finalDetail: 0,
  };

  let nomLiveCalls = 0;

  for (const spec of SPECS) {
    const geoPath = path.join(GEOJSON_DIR, spec.file);
    const geo = JSON.parse(readFileSync(geoPath, 'utf8'));
    const cachePath = path.join(OVERPASS_CACHE_DIR, `${spec.key}.json`);
    const rawTagsByOsm = new Map<string, Record<string, string>>();

    if (existsSync(cachePath)) {
      const ov = JSON.parse(readFileSync(cachePath, 'utf8'));
      for (const el of ov.response?.elements ?? []) {
        rawTagsByOsm.set(`${el.type}/${el.id}`, el.tags ?? {});
      }
    }

    console.log(`\nMemproses [${spec.file}] (${geo.features.length} fitur)...`);

    for (let i = 0; i < geo.features.length; i++) {
      const f = geo.features[i];
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates as [number, number];
      const nama: string = p[spec.namaField];
      const sub: string = p[spec.subField];
      const wilayah: string = p.wilayah;
      const osmKey = `${p.osm_type}/${p.osm_id}`;
      const mapKey = `${spec.kategori.toLowerCase()}:${osmKey}`;
      const tags = rawTagsByOsm.get(osmKey) ?? {};

      stats.total++;

      let alamat: string | null = cleanText(p.alamat, 300);
      let noKontak: string | null = cleanPhone(p.no_kontak);
      let jamOperasional: string | null = cleanText(p.jam_operasional, 100);
      let fotoUrl: string | null = null;
      let deskripsi: string | null = null;
      const detail: DetailFasilitas = {};
      const layananUtama = new Set<string>();
      const sources = new Set<string>(['OpenStreetMap (ODbL)']);

      // --- 1. Tag OSM tambahan yang sudah ada di cache Overpass ---
      if (tags.description) {
        deskripsi = cleanText(tags.description, 490);
        if (deskripsi) stats.osmTagsUsed++;
      }
      if (tags.emergency === 'yes') {
        layananUtama.add('IGD');
      }
      if (jamOperasional === '24 Jam' || tags.opening_hours === '24/7') {
        detail.statusOperasional = 'Tersedia 24 Jam';
      }

      // --- 2. SIRS Online Kementerian Kesehatan RI (khusus Rumah Sakit) ---
      if (spec.key === 'kesehatan' && /^Rumah Sakit/i.test(sub)) {
        const sirs = matchSirsHospital(nama, wilayah, sirsList);
        if (sirs) {
          stats.sirsMatched++;
          sources.add('SIRS Online Kemenkes RI');

          const sirsAlamat = cleanText(sirs.alamat, 300);
          if (sirsAlamat && (!alamat || sirsAlamat.length > alamat.length)) {
            alamat = sirsAlamat;
          }
          const sirsPhone = cleanPhone(sirs.TELEPON);
          if (sirsPhone && !noKontak) {
            noKontak = sirsPhone;
          }

          const kelasInfo = sirs.kelas && sirs.kelas !== '-' ? `Kelas ${sirs.kelas}` : null;
          const pemilikInfo = sirs.pemilik ? `dikelola oleh ${sirs.pemilik}` : null;
          const jenisLabel =
            sirs.jenis === 'RSIA'
              ? 'Rumah Sakit Ibu dan Anak'
              : sirs.jenis === 'RSJ'
                ? 'Rumah Sakit Jiwa'
                : sirs.jenis === 'RSP'
                  ? 'Rumah Sakit Paru'
                  : 'Rumah Sakit Umum';

          const parts = [
            `${sirs.nama} adalah ${jenisLabel}`,
            kelasInfo,
            `di ${wilayah}`,
            pemilikInfo ? `yang ${pemilikInfo}` : null,
          ].filter(Boolean);
          const sirsDesc = `${parts.join(' ')}. Terdaftar resmi di SIRS Kementerian Kesehatan RI (Kode RS: ${sirs.kode}).`;
          if (!deskripsi) deskripsi = sirsDesc.slice(0, 490);

          detail.catatanStatus = [
            `Terdaftar SIRS Kemenkes RI (Kode ${sirs.kode})`,
            kelasInfo,
            sirs.pemilik ? `Pemilik: ${sirs.pemilik}` : null,
          ]
            .filter(Boolean)
            .join(' · ')
            .slice(0, 200);
          detail.statusOperasional = detail.statusOperasional ?? 'Layanan RS Aktif';
          layananUtama.add('IGD 24 Jam');
          layananUtama.add('Rawat Jalan');
          layananUtama.add('Rawat Inap');
          if (sirs.jenis === 'RSIA') layananUtama.add('Kebidanan & Anak');
          if (sirs.jenis === 'RSJ') layananUtama.add('Kesehatan Jiwa');
          if (sirs.jenis === 'RSP') layananUtama.add('Poli Paru');
        }
      }

      // --- 3. Wikipedia Indonesia & Wikimedia Commons ---
      const wikiTag = tags.wikipedia;
      const shouldTryWiki =
        Boolean(wikiTag) ||
        /^Rumah Sakit/i.test(sub) ||
        sub === 'Kebun Raya / Hutan Kota' ||
        sub === 'Stadion' ||
        sub === 'Lapas / Rutan' ||
        sub === 'Polresta' ||
        sub === 'Polres' ||
        (sub === 'Tempat / Wahana Liburan' && nama.length >= 8) ||
        (sub === 'Taman Kota' && /^Taman\s+/i.test(nama));

      if (shouldTryWiki) {
        const wiki = wikiTag
          ? await fetchWikiSummary(wikiTag, wikiCache)
          : await searchWikiExact(nama, wikiCache);
        if (wiki) {
          stats.wikiMatched++;
          sources.add('Wikipedia / Wikimedia Commons');
          if (wiki.extract && (!deskripsi || wiki.extract.length > deskripsi.length)) {
            deskripsi = wiki.extract;
          }
          if (wiki.thumbnail && !fotoUrl) {
            fotoUrl = wiki.thumbnail;
          }
        }
      }

      // --- 4. Website Resmi dari Tag OSM `website` ---
      const website = tags.website ?? tags['contact:website'] ?? tags.url;
      if (website) {
        const web = await fetchWebsiteMeta(website, webCache);
        if (web.ok && (web.description || web.phone || web.openingHours)) {
          stats.webMatched++;
          sources.add(`Website Resmi (${new URL(website).hostname})`);
          if (!noKontak && web.phone) noKontak = web.phone;
          if (!jamOperasional && web.openingHours) jamOperasional = web.openingHours;
          if (!deskripsi && web.description) deskripsi = web.description;
        }
      }

      // --- 5. Tahap 1: Reverse Geocoding Nominatim untuk alamat kosong ---
      if (!alamat && !SKIP_NOMINATIM) {
        const wasCached = osmKey in nomCache;
        const nomAddr = await reverseGeocodeNominatim(lat, lng, osmKey, nomCache);
        if (!wasCached) {
          nomLiveCalls++;
          if (nomLiveCalls % 20 === 0) {
            saveJsonCache('nominatim.json', nomCache);
            console.log(`  [nominatim] progres: ${nomLiveCalls} alamat baru diambil (${i + 1}/${geo.features.length} di ${spec.file})...`);
          }
        }
        if (nomAddr) {
          alamat = nomAddr;
          stats.nominatimFilled++;
          sources.add('Nominatim OpenStreetMap (ODbL)');
        }
      }

      // --- 6. Informasi Darurat Standar Nasional & Pengelola Faktual ---
      if (spec.key === 'kesehatan' && /^Rumah Sakit/i.test(sub)) {
        detail.hotlineDarurat = '119';
      } else if (spec.key === 'kepolisian' && ['Polresta', 'Polres', 'Polsek'].includes(sub)) {
        detail.hotlineDarurat = '110';
        layananUtama.add('Layanan Kepolisian');
        layananUtama.add('Laporan Masyarakat');
      } else if (spec.key === 'damkar') {
        if (sub === 'BPBD / BNPB') {
          detail.hotlineDarurat = '112';
          layananUtama.add('Penanggulangan Bencana');
        } else {
          detail.hotlineDarurat = '113';
          layananUtama.add('Pemadaman Kebakaran');
          layananUtama.add('Evakuasi & Penyelamatan');
        }
      } else if (spec.key === 'kesehatan' && sub === 'Puskesmas') {
        layananUtama.add('Layanan Kesehatan Dasar');
        layananUtama.add('Rawat Jalan');
      } else if (spec.key === 'kesehatan' && sub === 'Apotek') {
        layananUtama.add('Pelayanan Obat');
      }

      if (!deskripsi && tags.operator) {
        deskripsi = `${sub} di ${wilayah} yang dikelola oleh ${cleanText(tags.operator, 120)}.`;
        stats.osmTagsUsed++;
      }

      if (layananUtama.size > 0) {
        detail.layananUtama = [...layananUtama].slice(0, 12);
      }

      const finalDetail = Object.keys(detail).length > 0 ? detail : null;

      // Sinkronkan alamat, no_kontak, jam_operasional ke GeoJSON agar tetap konsisten
      p.alamat = alamat;
      p.no_kontak = noKontak;
      p.jam_operasional = jamOperasional;

      enrichedMap[mapKey] = {
        alamat,
        noKontak,
        jamOperasional,
        fotoUrl,
        deskripsi,
        detailFasilitas: finalDetail,
        sources: [...sources],
      };

      if (alamat) stats.finalAlamat++;
      if (noKontak) stats.finalKontak++;
      if (jamOperasional) stats.finalJam++;
      if (deskripsi) stats.finalDeskripsi++;
      if (fotoUrl) stats.finalFoto++;
      if (finalDetail) stats.finalDetail++;
    }

    // Simpan GeoJSON yang telah diperkaya kolom alamat/kontak/jamnya
    writeFileSync(geoPath, JSON.stringify(geo, null, 2) + '\n', 'utf8');
  }

  // Simpan semua cache & output final deterministik
  saveJsonCache('wikipedia.json', wikiCache);
  saveJsonCache('websites.json', webCache);
  saveJsonCache('nominatim.json', nomCache);

  const outputPayload = {
    generatedAt: new Date().toISOString(),
    license: 'OpenStreetMap / Nominatim (ODbL 1.0), SIRS Kemenkes RI (Data Publik), Wikipedia / Wikimedia Commons (CC BY-SA)',
    stats,
    records: enrichedMap,
  };
  writeFileSync(OUTPUT_PATH, JSON.stringify(outputPayload, null, 2) + '\n', 'utf8');

  console.log('\n=== RINGKASAN ENRICHMENT TAHAP 1 & 2 ===');
  console.log(`Total fasilitas diproses : ${stats.total}`);
  console.log(`Cocok SIRS Kemenkes RI   : ${stats.sirsMatched} Rumah Sakit`);
  console.log(`Cocok Wikipedia/Wikimedia: ${stats.wikiMatched} lokasi`);
  console.log(`Cocok Website Resmi OSM  : ${stats.webMatched} lokasi`);
  console.log(`Alamat diisi Nominatim   : ${stats.nominatimFilled} lokasi (${nomLiveCalls} panggilan live)`);
  console.log('--- Cakupan Field Akhir ---');
  console.log(`Alamat terisi            : ${stats.finalAlamat}/${stats.total}`);
  console.log(`No. kontak terisi        : ${stats.finalKontak}/${stats.total}`);
  console.log(`Jam operasional terisi   : ${stats.finalJam}/${stats.total}`);
  console.log(`Deskripsi terisi         : ${stats.finalDeskripsi}/${stats.total}`);
  console.log(`Foto Wikimedia terisi    : ${stats.finalFoto}/${stats.total}`);
  console.log(`Detail fasilitas terisi  : ${stats.finalDetail}/${stats.total}`);
  console.log(`Output disimpan ke       : ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error('Enrichment gagal:', err);
  process.exit(1);
});

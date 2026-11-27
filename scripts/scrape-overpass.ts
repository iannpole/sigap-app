import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type LonLat = [number, number];
type Ring = LonLat[];

interface AdminPolygon {
  name: 'Kota Bogor' | 'Kabupaten Bogor';
  relationId: number;
  outers: Ring[];
  inners: Ring[];
  bbox: [number, number, number, number]; // [minLat, minLon, maxLat, maxLon]
}

interface OverpassGeomPt {
  lat: number;
  lon: number;
}

interface OverpassMember {
  type: 'node' | 'way' | 'relation';
  ref: number;
  role: string;
  lat?: number;
  lon?: number;
  geometry?: OverpassGeomPt[];
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: OverpassGeomPt;
  geometry?: OverpassGeomPt[];
  members?: OverpassMember[];
  tags?: Record<string, string>;
}

interface OverpassResponse {
  version?: number;
  generator?: string;
  osm3s?: {
    timestamp_osm_base?: string;
    copyright?: string;
  };
  elements: OverpassElement[];
}

interface CacheEnvelope {
  metadata: {
    queryKey: string;
    endpoint: string;
    fetchedAt: string;
    osmBaseTimestamp: string | null;
    copyright: string;
    license: string;
    bbox: [number, number, number, number] | null;
    query: string;
  };
  response: OverpassResponse;
}

const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const KOTA_BOGOR_REL = 14745927;
const KAB_BOGOR_REL = 14762112;
const USER_AGENT = 'SIGAP-Bogor-DataSync/1.0 (https://github.com/iannpole/sigap-app; ODbL compliant)';
const ODBL_LICENSE = 'Open Data Commons Open Database License (ODbL) v1.0 - https://opendatacommons.org/licenses/odbl/';
const OSM_ATTRIBUTION = '© OpenStreetMap contributors - https://www.openstreetmap.org/copyright';

const CACHE_DIR = path.join(process.cwd(), '.cache', 'overpass');
const GEOJSON_DIR = path.join(process.cwd(), 'data', 'geojson');
const BACKUP_DIR = path.join(GEOJSON_DIR, 'backup');

const args = new Set(process.argv.slice(2));
const FORCE_REFRESH = args.has('--refresh');
const DRY_RUN = args.has('--dry-run');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchOverpass(
  queryKey: string,
  query: string,
  bbox: [number, number, number, number] | null
): Promise<CacheEnvelope> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const cachePath = path.join(CACHE_DIR, `${queryKey}.json`);

  if (!FORCE_REFRESH && existsSync(cachePath)) {
    const cached = JSON.parse(readFileSync(cachePath, 'utf8')) as CacheEnvelope;
    if (cached?.response?.elements) {
      console.log(`[cache] Memakai cache lokal ${queryKey}.json (diambil: ${cached.metadata.fetchedAt} dari ${cached.metadata.endpoint})`);
      return cached;
    }
  }

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const endpoint of ENDPOINTS) {
      const waitMs = attempt === 0 ? 1200 : 3000 * Math.pow(2, attempt - 1);
      await sleep(waitMs);
      try {
        console.log(`[overpass] Mengambil "${queryKey}" dari ${endpoint} (percobaan ${attempt + 1})...`);
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': USER_AGENT,
            Accept: 'application/json',
          },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(90_000),
        });

        if (!res.ok) {
          lastErr = new Error(`HTTP ${res.status} dari ${endpoint}`);
          console.warn(`  -> Gagal (${res.status}), beralih ke mirror berikutnya...`);
          continue;
        }

        const text = await res.text();
        if (!text.trim().startsWith('{')) {
          lastErr = new Error(`Respons bukan JSON dari ${endpoint}: ${text.slice(0, 120)}`);
          console.warn(`  -> Respons non-JSON, beralih ke mirror berikutnya...`);
          continue;
        }

        const parsed = JSON.parse(text) as OverpassResponse;
        if (!Array.isArray(parsed.elements)) {
          throw new Error(` Array elements kosong/tidak valid dari ${endpoint}`);
        }

        const envelope: CacheEnvelope = {
          metadata: {
            queryKey,
            endpoint,
            fetchedAt: new Date().toISOString(),
            osmBaseTimestamp: parsed.osm3s?.timestamp_osm_base ?? null,
            copyright: parsed.osm3s?.copyright ?? OSM_ATTRIBUTION,
            license: ODBL_LICENSE,
            bbox,
            query,
          },
          response: parsed,
        };

        writeFileSync(cachePath, JSON.stringify(envelope, null, 2), 'utf8');
        console.log(`  -> Sukses: ${parsed.elements.length} elemen disimpan ke .cache/overpass/${queryKey}.json`);
        return envelope;
      } catch (err) {
        lastErr = err;
        console.warn(`  -> Error jaringan/timeout di ${endpoint}: ${(err as Error).message}`);
      }
    }
  }

  throw new Error(`Seluruh mirror Overpass gagal untuk "${queryKey}": ${(lastErr as Error)?.message ?? lastErr}`);
}

function samePt(a: LonLat, b: LonLat, eps = 1e-6): boolean {
  return Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;
}

/** Menyambungkan segmen-segmen way pada relation multipolygon menjadi ring tertutup. */
function stitchWaysToRings(ways: Ring[]): Ring[] {
  const pool = ways.filter((w) => w.length >= 2).map((w) => w.slice());
  const rings: Ring[] = [];

  while (pool.length > 0) {
    const current = pool.shift()!;
    let progressed = true;
    while (progressed && !samePt(current[0], current[current.length - 1])) {
      progressed = false;
      for (let i = 0; i < pool.length; i++) {
        const seg = pool[i];
        const head = current[0];
        const tail = current[current.length - 1];
        const sHead = seg[0];
        const sTail = seg[seg.length - 1];

        if (samePt(tail, sHead)) {
          current.push(...seg.slice(1));
        } else if (samePt(tail, sTail)) {
          current.push(...seg.slice().reverse().slice(1));
        } else if (samePt(head, sTail)) {
          current.unshift(...seg.slice(0, -1));
        } else if (samePt(head, sHead)) {
          current.unshift(...seg.slice().reverse().slice(0, -1));
        } else {
          continue;
        }
        pool.splice(i, 1);
        progressed = true;
        break;
      }
    }
    if (current.length >= 3) {
      if (!samePt(current[0], current[current.length - 1])) {
        current.push([current[0][0], current[0][1]]);
      }
      rings.push(current);
    }
  }
  return rings;
}

function pointInRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 0.0) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInMultiPolygon(lon: number, lat: number, outers: Ring[], inners: Ring[]): boolean {
  if (!outers.some((r) => pointInRing(lon, lat, r))) return false;
  if (inners.some((r) => pointInRing(lon, lat, r))) return false;
  return true;
}

function ringSignedAreaAndCentroid(ring: Ring): { area: number; cx: number; cy: number } {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[i + 1];
    const cross = x0 * y1 - x1 * y0;
    a += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  const area = a / 2;
  if (Math.abs(area) < 1e-14) {
    const sum = ring.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0]);
    return { area: 0, cx: sum[0] / ring.length, cy: sum[1] / ring.length };
  }
  return { area: Math.abs(area), cx: cx / (6 * area), cy: cy / (6 * area) };
}

/**
 * Menghitung representative point yang DIJAMIN berada di dalam poligon (bukan sekadar bbox center).
 * 1) Uji area-weighted centroid; jika di dalam poligon (dan di luar hole), gunakan langsung.
 * 2) Jika jatuh di luar (mis. gedung huruf L/U atau taman berlubang), cari titik tengah chord horizontal
 *    interior terlebar menggunakan scanline melintasi poligon.
 */
function interiorPointOfPolygon(outers: Ring[], inners: Ring[]): LonLat | null {
  if (outers.length === 0) return null;

  let mainOuter = outers[0];
  let bestInfo = ringSignedAreaAndCentroid(outers[0]);
  for (let i = 1; i < outers.length; i++) {
    const info = ringSignedAreaAndCentroid(outers[i]);
    if (info.area > bestInfo.area) {
      bestInfo = info;
      mainOuter = outers[i];
    }
  }

  if (pointInMultiPolygon(bestInfo.cx, bestInfo.cy, outers, inners)) {
    return [bestInfo.cx, bestInfo.cy];
  }

  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of mainOuter) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minY) || maxY <= minY) {
    return mainOuter[0] ?? null;
  }

  const allRings = [...outers, ...inners];
  const STEPS = 28;
  const midY = (minY + maxY) / 2;
  const spanY = maxY - minY;
  let bestPt: LonLat | null = null;
  let bestScore = -1;

  for (let s = 1; s < STEPS; s++) {
    const y = minY + (spanY * s) / STEPS;
    const xs: number[] = [];
    for (const ring of allRings) {
      for (let i = 0; i < ring.length - 1; i++) {
        const [x0, y0] = ring[i];
        const [x1, y1] = ring[i + 1];
        if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
          const t = (y - y0) / (y1 - y0);
          xs.push(x0 + t * (x1 - x0));
        }
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const width = xs[k + 1] - xs[k];
      const mx = (xs[k] + xs[k + 1]) / 2;
      if (width > 0 && pointInMultiPolygon(mx, y, outers, inners)) {
        // Bobotkan lebar segmen dengan kedekatan ke tengah vertikal agar jauh dari tepi atas/bawah
        const centrality = 1 - 0.35 * (Math.abs(y - midY) / (spanY / 2));
        const score = width * centrality;
        if (score > bestScore) {
          bestScore = score;
          bestPt = [mx, y];
        }
      }
    }
  }

  return bestPt ?? mainOuter[0] ?? null;
}

function polylineMidpoint(pts: Ring): LonLat | null {
  if (pts.length === 0) return null;
  if (pts.length === 1) return pts[0];
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dy = pts[i + 1][1] - pts[i][1];
    const len = Math.hypot(dx, dy);
    segLens.push(len);
    total += len;
  }
  if (total === 0) return pts[0];
  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    if (acc + segLens[i] >= half) {
      const t = (half - acc) / (segLens[i] || 1);
      return [
        pts[i][0] + t * (pts[i + 1][0] - pts[i][0]),
        pts[i][1] + t * (pts[i + 1][1] - pts[i][1]),
      ];
    }
    acc += segLens[i];
  }
  return pts[Math.floor(pts.length / 2)];
}

interface ExtractedGeometry {
  point: LonLat;
  outers: Ring[];
  inners: Ring[];
}

function extractRepresentativeGeometry(el: OverpassElement): ExtractedGeometry | null {
  if (el.type === 'node') {
    if (typeof el.lon === 'number' && typeof el.lat === 'number') {
      return { point: [el.lon, el.lat], outers: [], inners: [] };
    }
    return null;
  }

  if (el.type === 'way') {
    const pts: Ring = (el.geometry ?? [])
      .filter((g) => typeof g.lon === 'number' && typeof g.lat === 'number')
      .map((g) => [g.lon, g.lat]);
    if (pts.length === 0) {
      if (el.center) return { point: [el.center.lon, el.center.lat], outers: [], inners: [] };
      return null;
    }
    const isClosed = pts.length >= 4 && samePt(pts[0], pts[pts.length - 1]);
    if (isClosed) {
      const pt = interiorPointOfPolygon([pts], []);
      return pt ? { point: pt, outers: [pts], inners: [] } : null;
    }
    const mid = polylineMidpoint(pts);
    return mid ? { point: mid, outers: [], inners: [] } : null;
  }

  if (el.type === 'relation') {
    const members = el.members ?? [];
    const outerWays: Ring[] = [];
    const innerWays: Ring[] = [];
    const openWays: Ring[] = [];

    for (const m of members) {
      if (m.type === 'way' && Array.isArray(m.geometry) && m.geometry.length >= 2) {
        const w: Ring = m.geometry.map((g) => [g.lon, g.lat]);
        if (m.role === 'inner') innerWays.push(w);
        else if (m.role === 'outer' || m.role === '') outerWays.push(w);
        else openWays.push(w);
      }
    }

    const outers = stitchWaysToRings(outerWays);
    const inners = stitchWaysToRings(innerWays);
    if (outers.length > 0) {
      const pt = interiorPointOfPolygon(outers, inners);
      if (pt) return { point: pt, outers, inners };
    }

    const labelNode = members.find(
      (m) => m.type === 'node' && typeof m.lon === 'number' && typeof m.lat === 'number' && (m.role === 'label' || m.role === 'admin_centre')
    ) ?? members.find((m) => m.type === 'node' && typeof m.lon === 'number' && typeof m.lat === 'number');
    if (labelNode && typeof labelNode.lon === 'number' && typeof labelNode.lat === 'number') {
      return { point: [labelNode.lon, labelNode.lat], outers: [], inners: [] };
    }

    const anyWay = [...outerWays, ...openWays].sort((a, b) => b.length - a.length)[0];
    if (anyWay) {
      const mid = polylineMidpoint(anyWay);
      if (mid) return { point: mid, outers: [], inners: [] };
    }

    if (el.center) return { point: [el.center.lon, el.center.lat], outers: [], inners: [] };
  }

  return null;
}

function buildAdminPolygon(rel: OverpassElement, name: 'Kota Bogor' | 'Kabupaten Bogor'): AdminPolygon {
  const outerWays: Ring[] = [];
  const innerWays: Ring[] = [];
  for (const m of rel.members ?? []) {
    if (m.type === 'way' && Array.isArray(m.geometry) && m.geometry.length >= 2) {
      const w: Ring = m.geometry.map((g) => [g.lon, g.lat]);
      if (m.role === 'inner') innerWays.push(w);
      else if (m.role === 'outer' || m.role === '') outerWays.push(w);
    }
  }
  const outers = stitchWaysToRings(outerWays);
  const inners = stitchWaysToRings(innerWays);
  if (outers.length === 0) {
    throw new Error(`Gagal merakit poligon batas wilayah untuk ${name} (rel/${rel.id})`);
  }

  let minLat = Infinity, minLon = Infinity, maxLat = -Infinity, maxLon = -Infinity;
  for (const ring of outers) {
    for (const [lon, lat] of ring) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    }
  }

  return {
    name,
    relationId: rel.id,
    outers,
    inners,
    bbox: [
      Number(minLat.toFixed(6)),
      Number(minLon.toFixed(6)),
      Number(maxLat.toFixed(6)),
      Number(maxLon.toFixed(6)),
    ],
  };
}

function haversineMeters(a: LonLat, b: LonLat): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLon / 2);
  const h = s1 * s1 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function cleanStr(v: string | undefined, maxLen?: number): string | null {
  if (!v) return null;
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return maxLen ? s.slice(0, maxLen).trim() : s;
}

function extractAddress(tags: Record<string, string>): string | null {
  const full = cleanStr(tags['addr:full'], 300);
  if (full) return full;

  const streetPart = [
    cleanStr(tags['addr:street']),
    tags['addr:housenumber'] ? `No. ${tags['addr:housenumber'].trim()}` : null,
  ]
    .filter(Boolean)
    .join(' ');

  const parts = [
    streetPart || null,
    cleanStr(tags['addr:suburb'] ?? tags['addr:village'] ?? tags['addr:neighbourhood']),
    cleanStr(tags['addr:district'] ?? tags['addr:subdistrict']),
    cleanStr(tags['addr:city']),
    cleanStr(tags['addr:postcode']),
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(', ').slice(0, 300) : null;
}

function extractPhone(tags: Record<string, string>): string | null {
  const raw =
    tags['contact:phone'] ??
    tags['phone'] ??
    tags['contact:mobile'] ??
    tags['mobile'] ??
    tags['contact:whatsapp'] ??
    tags['emergency:phone'];
  if (!raw) return null;
  const primary = raw.split(/[;|/]/)[0]?.replace(/\s+/g, ' ').trim();
  if (!primary || primary.length < 3) return null;
  return primary.slice(0, 30);
}

function extractOpeningHours(tags: Record<string, string>): string | null {
  const raw = cleanStr(tags['opening_hours']);
  if (!raw) return null;
  if (raw === '24/7') return '24 Jam';
  return raw.slice(0, 100);
}

function extractName(tags: Record<string, string>): string | null {
  return cleanStr(tags['name:id'] ?? tags['name'] ?? tags['official_name'] ?? tags['alt_name'], 150);
}

function normNameForExactDedup(name: string): string {
  return name
    .toLowerCase()
    .replace(/[.,()'"/_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const GENERIC_ONLY_NAMES = new Set([
  'rumah sakit', 'rs', 'hospital', 'apotek', 'apotik', 'pharmacy', 'klinik', 'clinic', 'puskesmas',
  'polisi', 'pos polisi', 'kantor polisi', 'police', 'penjara',
  'damkar', 'pemadam kebakaran', 'pos damkar',
  'taman', 'park', 'garden', 'lapangan', 'gor', 'stadion', 'kolam renang', 'wisata', 'gazebo', 'pos',
]);

interface Candidate {
  osmType: 'node' | 'way' | 'relation';
  osmId: number;
  memberKeys: string[];
  nama: string;
  sub: string;
  wilayah: 'Kota Bogor' | 'Kabupaten Bogor';
  point: LonLat;
  outers: Ring[];
  inners: Ring[];
  alamat: string | null;
  noKontak: string | null;
  jamOperasional: string | null;
  tagCount: number;
}

interface CategorySpec {
  key: string;
  file: string;
  collectionName: string;
  namaField: 'nama_faskes' | 'nama_kantor' | 'nama_pos' | 'nama_taman';
  subField: 'kategori' | 'tingkat';
  buildQuery: (bboxStr: string) => string;
  classify: (tags: Record<string, string>, nama: string) => { sub: string } | { skipReason: string };
}

const SPECS: CategorySpec[] = [
  {
    key: 'kesehatan',
    file: 'kesehatan.geojson',
    collectionName: 'rs_bogor_lengkap',
    namaField: 'nama_faskes',
    subField: 'kategori',
    buildQuery: (bbox) => `[out:json][timeout:60][bbox:${bbox}];
(
  nwr["amenity"="hospital"];
  nwr["healthcare"="hospital"];
  nwr["amenity"="pharmacy"];
  nwr["healthcare"="pharmacy"];
  nwr["amenity"="clinic"];
  nwr["healthcare"="clinic"];
  nwr["healthcare"="centre"];
);
out geom;`,
    classify: (tags, nama) => {
      if (tags.amenity === 'veterinary' || tags.healthcare === 'veterinary') {
        return { skipReason: 'klinik_hewan_atau_estetika' };
      }
      if (/\b(hewan|veteriner|vet\b|pet\s*shop|skincare|skin\s*care|kecantikan|aesthetic|estetika|eyelash|salon|spa\b)\b/i.test(nama)) {
        return { skipReason: 'klinik_hewan_atau_estetika' };
      }
      const isPharm =
        tags.amenity === 'pharmacy' ||
        tags.healthcare === 'pharmacy' ||
        /^(apotek|apotik)\b/i.test(nama);
      if (isPharm) return { sub: 'Apotek' };

      const isHosp =
        tags.amenity === 'hospital' ||
        tags.healthcare === 'hospital' ||
        /\b(rumah\s*sakit|rsud|rsu\b|rsia\b|rsj\b|rsp\b|rs\s+[a-z])/i.test(nama);
      if (isHosp) {
        if (/\b(rsia|ibu\s*(dan|&)\s*anak|bersalin)\b/i.test(nama)) return { sub: 'Rumah Sakit Ibu dan Anak' };
        if (/\b(rsj|jiwa|marzoeki)\b/i.test(nama)) return { sub: 'Rumah Sakit Jiwa/Umum' };
        if (/\b(paru|rsp\b|goenawan)\b/i.test(nama)) return { sub: 'Rumah Sakit Paru' };
        if (/\b(salak|atang\s*sendjaja|tni|militer|kesdam|rsau)\b/i.test(nama)) return { sub: 'Rumah Sakit Militer' };
        if (/\b(bhayangkara|polri)\b/i.test(nama)) return { sub: 'Rumah Sakit Polri' };
        return { sub: 'Rumah Sakit Umum' };
      }

      if (/\b(puskesmas|pustu|poskesdes)\b/i.test(nama)) {
        return { sub: 'Puskesmas' };
      }
      return { sub: 'Klinik' };
    },
  },
  {
    key: 'kepolisian',
    file: 'kepolisian.geojson',
    collectionName: 'kantor_polisi_bogor',
    namaField: 'nama_kantor',
    subField: 'tingkat',
    buildQuery: (bbox) => `[out:json][timeout:60][bbox:${bbox}];
(
  nwr["amenity"="police"];
  nwr["police"];
  nwr["amenity"="prison"];
  nwr["office"="government"]["name"~"(Polres|Polresta|Polsek|Lapas|Rutan|Lembaga Pemasyarakatan|Rumah Tahanan|Bapas)",i];
  nwr["building"]["name"~"(Lapas|Rutan|Lembaga Pemasyarakatan|Rumah Tahanan)",i];
);
out geom;`,
    classify: (tags, nama) => {
      if (/\b(satpam|security\s*pos|pos\s*satpam|pos\s*keamanan\s*(rt|rw|cluster|perumahan))\b/i.test(nama)) {
        return { skipReason: 'pos_keamanan_privat_warga' };
      }
      if (
        tags.amenity === 'prison' ||
        /\b(lapas|rutan|lembaga\s*pemasyarakatan|rumah\s*tahanan|bapas)\b/i.test(nama)
      ) {
        return { sub: 'Lapas / Rutan' };
      }
      if (/\bpolresta\b/i.test(nama)) return { sub: 'Polresta' };
      if (/\bpolres\b/i.test(nama) && !/\bpolsek/i.test(nama)) return { sub: 'Polres' };
      if (/\bpolsek(ta)?\b/i.test(nama)) return { sub: 'Polsek' };
      if (/\b(brimob|pusdik|korps|mako|satpas|satlantas)\b/i.test(nama)) return { sub: 'Satuan / Mako Polri' };
      return { sub: 'Pos Polisi' };
    },
  },
  {
    key: 'damkar',
    file: 'damkar.geojson',
    collectionName: 'damkar_bogor',
    namaField: 'nama_pos',
    subField: 'kategori',
    buildQuery: (bbox) => `[out:json][timeout:60][bbox:${bbox}];
(
  nwr["amenity"="fire_station"];
  nwr["emergency"~"^(fire_station|disaster_response)$"];
  nwr["office"="government"]["government"~"^(disaster_response|civil_defence|emergency)$"];
  nwr["office"]["name"~"(BPBD|BNPB|Damkar|Pemadam|Penanggulangan Bencana)",i];
  nwr["amenity"]["name"~"(BPBD|BNPB|Damkar|Pemadam|Penanggulangan Bencana)",i];
  nwr["building"]["name"~"(BPBD|BNPB|Damkar|Pemadam Kebakaran|Penanggulangan Bencana)",i];
  nwr["landuse"="government"]["name"~"(BPBD|BNPB|Penanggulangan Bencana)",i];
);
out geom;`,
    classify: (tags, nama) => {
      if (/\b(hydrant|hidran|apar\b)\b/i.test(nama)) {
        return { skipReason: 'alat_hidran_bukan_pos' };
      }
      if (
        tags.emergency === 'disaster_response' ||
        tags.government === 'disaster_response' ||
        /\b(bpbd|bnpb|penanggulangan\s*bencana|pusdalops|ina\s*drtg)\b/i.test(nama)
      ) {
        return { sub: 'BPBD / BNPB' };
      }
      if (/\b(mako|markas|dinas)\b/i.test(nama)) return { sub: 'Markas Komando' };
      return { sub: 'Pos Sektor' };
    },
  },
  {
    key: 'umum',
    file: 'umum.geojson',
    collectionName: 'taman_kota_bogor',
    namaField: 'nama_taman',
    subField: 'kategori',
    buildQuery: (bbox) => `[out:json][timeout:60][bbox:${bbox}];
(
  nwr["leisure"~"^(park|garden|nature_reserve|water_park|stadium|sports_centre)$"];
  nwr["tourism"~"^(theme_park|zoo|aquarium|attraction)$"];
);
out geom;`,
    classify: (tags, nama) => {
      if (tags.access === 'private') return { skipReason: 'akses_privat' };
      if (tags.tourism === 'hotel' || tags.building === 'hotel' || tags.amenity === 'restaurant') {
        return { skipReason: 'akomodasi_atau_restoran_komersial' };
      }
      if (tags.historic === 'monument' || tags.historic === 'memorial' || /^(tugu|patung|gerbang)\b/i.test(nama)) {
        return { skipReason: 'monumen_atau_gerbang_bukan_fasilitas' };
      }

      if (
        tags.leisure === 'nature_reserve' ||
        /\b(kebun\s*raya|hutan\s*kota|cagar\s*alam|taman\s*nasional|tahura|arboretum|cifor)\b/i.test(nama)
      ) {
        return { sub: 'Kebun Raya / Hutan Kota' };
      }
      if (
        tags.tourism === 'theme_park' ||
        tags.leisure === 'water_park' ||
        tags.tourism === 'zoo' ||
        tags.tourism === 'aquarium' ||
        tags.tourism === 'attraction'
      ) {
        return { sub: 'Tempat / Wahana Liburan' };
      }
      if (tags.leisure === 'stadium' || /\bstadion\b/i.test(nama)) {
        return { sub: 'Stadion' };
      }
      if (tags.leisure === 'sports_centre') {
        if (/\bfutsal\b/i.test(nama)) return { sub: 'Indoor Futsal' };
        if (/\b(badminton|bulu\s*tangkis)\b/i.test(nama)) return { sub: 'GOR Bulutangkis' };
        if (/\bbasket\b/i.test(nama)) return { sub: 'Lapangan Basket' };
        return { sub: 'GOR / Sarana Olahraga' };
      }
      if (/\b(tematik|ekspresi|corat|kaulinan|kupu|lansia)\b/i.test(nama)) {
        return { sub: 'Taman Tematik' };
      }
      return { sub: 'Taman Kota' };
    },
  },
];

/**
 * Deduplikasi konservatif berbasis osm_type + osm_id:
 * 1) Identitas utama adalah `${osmType}/${osmId}` (menghapus duplikat union Overpass).
 * 2) Hanya menggabungkan `node` redundan ke dalam `way`/`relation` jika subkategori SAMA,
 *    nama ternormalisasi 100% IDENTIK, dan node berada di dalam poligon gedung atau <= 25 meter.
 *    Dua gedung berbeda (way vs way) atau dua fasilitas dengan nama berbeda TIDAK PERNAH dihapus.
 */
function deduplicateConservative(items: Candidate[]): { kept: Candidate[]; mergedRedundantChildren: number } {
  const byOsmKey = new Map<string, Candidate>();
  for (const item of items) {
    const key = `${item.osmType}/${item.osmId}`;
    if (!byOsmKey.has(key)) byOsmKey.set(key, item);
  }

  const unique = [...byOsmKey.values()];
  const relations = unique.filter((c) => c.osmType === 'relation');
  const ways = unique.filter((c) => c.osmType === 'way');
  const nodes = unique.filter((c) => c.osmType === 'node');

  let mergedRedundantChildren = 0;

  const mergeAttrs = (target: Candidate, src: Candidate) => {
    if (!target.alamat && src.alamat) target.alamat = src.alamat;
    if (!target.noKontak && src.noKontak) target.noKontak = src.noKontak;
    if (!target.jamOperasional && src.jamOperasional) target.jamOperasional = src.jamOperasional;
  };

  // 1) Jika sebuah `way` merupakan member langsung dari `relation` multipoligon bernama & bersubkategori sama
  const survivingWays: Candidate[] = [];
  for (const w of ways) {
    const wKey = `way/${w.osmId}`;
    const wNorm = normNameForExactDedup(w.nama);
    const parentRel = relations.find(
      (r) =>
        r.sub === w.sub &&
        r.wilayah === w.wilayah &&
        normNameForExactDedup(r.nama) === wNorm &&
        (r.memberKeys.includes(wKey) || haversineMeters(w.point, r.point) <= 25)
    );
    if (parentRel) {
      mergeAttrs(parentRel, w);
      mergedRedundantChildren++;
    } else {
      survivingWays.push(w);
    }
  }

  // 2) Jika sebuah `node` berada di dalam poligon gedung (`way`/`relation`) atau <= 25m dengan nama & subkategori 100% identik
  const areas = [...relations, ...survivingWays];
  const survivingNodes: Candidate[] = [];

  for (const n of nodes) {
    const nNorm = normNameForExactDedup(n.nama);
    const parentArea = areas.find((a) => {
      if (a.sub !== n.sub || a.wilayah !== n.wilayah) return false;
      if (normNameForExactDedup(a.nama) !== nNorm) return false;
      const insideBuilding =
        a.outers.length > 0 && pointInMultiPolygon(n.point[0], n.point[1], a.outers, a.inners);
      if (insideBuilding) return true;
      return haversineMeters(n.point, a.point) <= 25;
    });

    if (parentArea) {
      mergeAttrs(parentArea, n);
      mergedRedundantChildren++;
    } else {
      survivingNodes.push(n);
    }
  }

  const kept = [...areas, ...survivingNodes].sort((a, b) =>
    a.wilayah.localeCompare(b.wilayah) || a.sub.localeCompare(b.sub) || a.nama.localeCompare(b.nama)
  );
  return { kept, mergedRedundantChildren };
}

function backupGeojsonFiles() {
  mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const spec of SPECS) {
    const src = path.join(GEOJSON_DIR, spec.file);
    const baseBackup = path.join(BACKUP_DIR, spec.file);
    if (existsSync(src) && !existsSync(baseBackup)) {
      copyFileSync(src, baseBackup);
      copyFileSync(src, path.join(BACKUP_DIR, `${spec.key}_${stamp}.geojson`));
    }
  }
  console.log(`[backup] Keempat file GeoJSON lama berhasil dicadangkan ke data/geojson/backup/`);
}

async function main() {
  console.log('=== SIGAP BOGOR OVERPASS API SCRAPER ===');

  // 1. Ambil geometri batas administratif Kota Bogor & Kabupaten Bogor
  const boundaryQuery = `[out:json][timeout:60];
rel(${KOTA_BOGOR_REL});
out geom;
rel(${KAB_BOGOR_REL});
out geom;`;

  const boundaryEnv = await fetchOverpass('boundaries_bogor', boundaryQuery, null);
  const kotaRel = boundaryEnv.response.elements.find((e) => e.type === 'relation' && e.id === KOTA_BOGOR_REL);
  const kabRel = boundaryEnv.response.elements.find((e) => e.type === 'relation' && e.id === KAB_BOGOR_REL);
  if (!kotaRel || !kabRel) {
    throw new Error('Relasi batas administratif Kota Bogor atau Kabupaten Bogor tidak ditemukan di respons Overpass.');
  }

  const kotaPoly = buildAdminPolygon(kotaRel, 'Kota Bogor');
  const kabPoly = buildAdminPolygon(kabRel, 'Kabupaten Bogor');

  // Hitung BBox gabungan secara dinamis langsung dari geometri batas administratif
  const combinedBbox: [number, number, number, number] = [
    Math.min(kotaPoly.bbox[0], kabPoly.bbox[0]),
    Math.min(kotaPoly.bbox[1], kabPoly.bbox[1]),
    Math.max(kotaPoly.bbox[2], kabPoly.bbox[2]),
    Math.max(kotaPoly.bbox[3], kabPoly.bbox[3]),
  ];
  const bboxStr = combinedBbox.join(',');
  console.log(`[wilayah] Poligon Kota Bogor: ${kotaPoly.outers.length} outer, ${kotaPoly.inners.length} inner | BBox: [${kotaPoly.bbox.join(', ')}]`);
  console.log(`[wilayah] Poligon Kab. Bogor: ${kabPoly.outers.length} outer, ${kabPoly.inners.length} inner | BBox: [${kabPoly.bbox.join(', ')}]`);
  console.log(`[wilayah] BBox Gabungan Dinamis: [${bboxStr}]`);

  const classifyWilayah = (lon: number, lat: number): 'Kota Bogor' | 'Kabupaten Bogor' | null => {
    if (pointInMultiPolygon(lon, lat, kotaPoly.outers, kotaPoly.inners)) return 'Kota Bogor';
    if (pointInMultiPolygon(lon, lat, kabPoly.outers, kabPoly.inners)) return 'Kabupaten Bogor';
    return null;
  };

  // Self-check verifikasi poligon wilayah sebelum memproses data
  const checkKebunRaya = classifyWilayah(106.7976, -6.5976);
  const checkCibinong = classifyWilayah(106.8301, -6.4785);
  const checkDepok = classifyWilayah(106.7985, -6.3951);
  if (checkKebunRaya !== 'Kota Bogor' || checkCibinong !== 'Kabupaten Bogor' || checkDepok !== null) {
    throw new Error(
      `Self-check poligon gagal! KebunRaya=${checkKebunRaya}, Cibinong=${checkCibinong}, Depok=${checkDepok}`
    );
  }
  console.log('[wilayah] Self-check Point-in-Polygon LULUS (Kota Bogor, Kab. Bogor, dan eksklusi luar wilayah terverifikasi).');

  if (!DRY_RUN) {
    backupGeojsonFiles();
  }

  const report: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    computedBbox: combinedBbox,
    license: ODBL_LICENSE,
    attribution: OSM_ATTRIBUTION,
    categories: {},
  };

  // 2. Proses ke-4 kategori layanan
  for (const spec of SPECS) {
    const env = await fetchOverpass(spec.key, spec.buildQuery(bboxStr), combinedBbox);
    const skipStats: Record<string, number> = {};
    const bumpSkip = (reason: string) => {
      skipStats[reason] = (skipStats[reason] ?? 0) + 1;
    };

    const candidates: Candidate[] = [];
    let interiorCentroidFallbackCount = 0;

    for (const el of env.response.elements) {
      const tags = el.tags ?? {};
      const nama = extractName(tags);
      if (!nama) {
        bumpSkip('tanpa_nama_di_osm');
        continue;
      }
      if (GENERIC_ONLY_NAMES.has(nama.toLowerCase())) {
        bumpSkip('nama_terlalu_generik_tanpa_identitas');
        continue;
      }

      const geom = extractRepresentativeGeometry(el);
      if (!geom) {
        bumpSkip('geometri_tidak_valid');
        continue;
      }

      const [lon, lat] = geom.point;
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
        bumpSkip('koordinat_bukan_angka');
        continue;
      }

      // Catat jika way/relation memakai representative point di dalam geometri
      if (el.type !== 'node' && geom.outers.length > 0) {
        interiorCentroidFallbackCount++;
      }

      const wilayah = classifyWilayah(lon, lat);
      if (!wilayah) {
        bumpSkip('di_luar_batas_administratif_bogor');
        continue;
      }

      const cls = spec.classify(tags, nama);
      if ('skipReason' in cls) {
        bumpSkip(cls.skipReason);
        continue;
      }

      candidates.push({
        osmType: el.type,
        osmId: el.id,
        memberKeys: (el.members ?? []).map((m) => `${m.type}/${m.ref}`),
        nama: nama.slice(0, 150),
        sub: cls.sub.slice(0, 50),
        wilayah,
        point: [Number(lon.toFixed(6)), Number(lat.toFixed(6))],
        outers: geom.outers,
        inners: geom.inners,
        alamat: extractAddress(tags),
        noKontak: extractPhone(tags),
        jamOperasional: extractOpeningHours(tags),
        tagCount: Object.keys(tags).length,
      });
    }

    const { kept, mergedRedundantChildren } = deduplicateConservative(candidates);
    if (mergedRedundantChildren > 0) {
      skipStats['duplikat_elemen_anak_dalam_geometri_induk'] = mergedRedundantChildren;
    }

    const subCounts: Record<string, number> = {};
    const wilCounts: Record<string, number> = { 'Kota Bogor': 0, 'Kabupaten Bogor': 0 };
    let withAlamat = 0, withKontak = 0, withJam = 0;

    const features = kept.map((c) => {
      subCounts[c.sub] = (subCounts[c.sub] ?? 0) + 1;
      wilCounts[c.wilayah] = (wilCounts[c.wilayah] ?? 0) + 1;
      if (c.alamat) withAlamat++;
      if (c.noKontak) withKontak++;
      if (c.jamOperasional) withJam++;

      return {
        type: 'Feature' as const,
        properties: {
          [spec.namaField]: c.nama,
          [spec.subField]: c.sub,
          wilayah: c.wilayah,
          alamat: c.alamat,
          no_kontak: c.noKontak,
          jam_operasional: c.jamOperasional,
          osm_type: c.osmType,
          osm_id: c.osmId,
        },
        geometry: {
          type: 'Point' as const,
          coordinates: c.point,
        },
      };
    });

    const geojson = {
      type: 'FeatureCollection',
      name: spec.collectionName,
      metadata: {
        source: 'OpenStreetMap via Overpass API',
        endpoint: env.metadata.endpoint,
        fetchedAt: env.metadata.fetchedAt,
        osmBaseTimestamp: env.metadata.osmBaseTimestamp,
        bbox: combinedBbox,
        license: ODBL_LICENSE,
        attribution: OSM_ATTRIBUTION,
      },
      crs: {
        type: 'name',
        properties: {
          name: 'urn:ogc:def:crs:OGC:1.3:CRS84',
        },
      },
      features,
    };

    if (!DRY_RUN) {
      const outPath = path.join(GEOJSON_DIR, spec.file);
      writeFileSync(outPath, JSON.stringify(geojson, null, 2) + '\n', 'utf8');
    }

    const totalSkipped = Object.values(skipStats).reduce((a, b) => a + b, 0);
    (report.categories as Record<string, unknown>)[spec.key] = {
      file: spec.file,
      rawElements: env.response.elements.length,
      keptFeatures: features.length,
      polygonInteriorPointsComputed: interiorCentroidFallbackCount,
      enrichment: { alamat: withAlamat, no_kontak: withKontak, jam_operasional: withJam },
      wilayahCounts: wilCounts,
      subcategoryCounts: subCounts,
      skippedTotal: totalSkipped,
      skipReasons: skipStats,
      cacheMetadata: {
        endpoint: env.metadata.endpoint,
        fetchedAt: env.metadata.fetchedAt,
        osmBaseTimestamp: env.metadata.osmBaseTimestamp,
      },
    };

    console.log(`\n--- [${spec.file}] ---`);
    console.log(`Elemen mentah Overpass : ${env.response.elements.length}`);
    console.log(`Fitur valid tersimpan  : ${features.length} (Kota Bogor: ${wilCounts['Kota Bogor']}, Kab. Bogor: ${wilCounts['Kabupaten Bogor']})`);
    console.log(`Poligon interior point : ${interiorCentroidFallbackCount} way/relation`);
    console.log(`Atribut opsional terisi: alamat=${withAlamat}, no_kontak=${withKontak}, jam_operasional=${withJam}`);
    console.log(`Subkategori            :`, subCounts);
    console.log(`Statistik dilewati (${totalSkipped}):`, skipStats);
  }

  const reportPath = path.join(CACHE_DIR, 'scrape-report.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(`\nLaporan lengkap statistik scraping disimpan ke ${reportPath}`);
}

main().catch((err) => {
  console.error('Scraping Overpass gagal:', err);
  process.exit(1);
});

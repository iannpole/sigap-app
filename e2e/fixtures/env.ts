import fs from 'node:fs';
import path from 'node:path';

export interface E2ETestEnv {
  DATABASE_URL: string;
  DIRECT_URL: string;
  JWT_SECRET: string;
  E2E_ADMIN_USERNAME: string;
  E2E_ADMIN_PASSWORD: string;
  PLAYWRIGHT_BASE_URL: string;
  BRAVE_EXECUTABLE_PATH: string;
}

export const ROOT_DIR = process.cwd();
export const TEST_ENV_FILE = path.resolve(ROOT_DIR, '.env.test.local');
export const DEV_ENV_FILE = path.resolve(ROOT_DIR, '.env.local');
export const ADMIN_STORAGE_STATE_PATH = path.resolve(ROOT_DIR, 'e2e/.auth/admin.json');

function parseEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, 'utf8');
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

let cachedEnv: E2ETestEnv | null = null;

export function loadTestEnv(): E2ETestEnv {
  if (cachedEnv) return cachedEnv;

  const fileVars = parseEnvFile(TEST_ENV_FILE);
  const pick = (key: string, fallback = ''): string =>
    process.env[key] || fileVars[key] || fallback;

  const env: E2ETestEnv = {
    DATABASE_URL: pick('DATABASE_URL'),
    DIRECT_URL: pick('DIRECT_URL', pick('DATABASE_URL')),
    JWT_SECRET: pick('JWT_SECRET'),
    E2E_ADMIN_USERNAME: pick('E2E_ADMIN_USERNAME'),
    E2E_ADMIN_PASSWORD: pick('E2E_ADMIN_PASSWORD'),
    PLAYWRIGHT_BASE_URL: pick('PLAYWRIGHT_BASE_URL', 'http://localhost:3100').replace(/\/$/, ''),
    BRAVE_EXECUTABLE_PATH: pick('BRAVE_EXECUTABLE_PATH', detectBravePath()),
  };

  cachedEnv = env;
  return env;
}

export function detectBravePath(): string {
  const candidates = [
    process.env.BRAVE_EXECUTABLE_PATH,
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    'C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
      : '',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/usr/bin/brave-browser',
    '/usr/bin/brave',
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return '';
}

function dbFingerprint(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    return `${u.hostname}:${u.port || '5432'}${u.pathname}`;
  } catch {
    return urlStr;
  }
}

/**
 * Guard keamanan: mencegah E2E test dijalankan terhadap database production atau .env.local yang sama.
 */
export function assertSafeTestDatabase(): E2ETestEnv {
  const testEnv = loadTestEnv();

  if (!testEnv.DATABASE_URL) {
    throw new Error(
      'E2E SAFETY GUARD: DATABASE_URL tidak ditemukan. Salin .env.test.example ke .env.test.local dan arahkan ke database testing terpisah.'
    );
  }

  if (!testEnv.JWT_SECRET) {
    throw new Error('E2E SAFETY GUARD: JWT_SECRET tidak ditemukan di .env.test.local.');
  }

  const devVars = parseEnvFile(DEV_ENV_FILE);
  if (
    devVars.DATABASE_URL &&
    dbFingerprint(devVars.DATABASE_URL) === dbFingerprint(testEnv.DATABASE_URL) &&
    process.env.ALLOW_SHARED_DB !== 'true'
  ) {
    throw new Error(
      'E2E SAFETY GUARD: DATABASE_URL pada .env.test.local SAMA dengan .env.local! Gunakan database testing terpisah untuk mencegah kerusakan data production/existing.'
    );
  }

  if (
    /supabase\.(co|com)/i.test(testEnv.DATABASE_URL) &&
    process.env.ALLOW_SUPABASE_TEST_DB !== 'true'
  ) {
    throw new Error(
      'E2E SAFETY GUARD: DATABASE_URL mengarah ke host Supabase. Set ALLOW_SUPABASE_TEST_DB=true hanya jika Anda yakin itu adalah project Supabase khusus testing.'
    );
  }

  return testEnv;
}

export function getBaseUrl(): string {
  return loadTestEnv().PLAYWRIGHT_BASE_URL;
}

export function getAdminCredentials(): { username: string; password: string } {
  const env = loadTestEnv();
  if (!env.E2E_ADMIN_USERNAME || !env.E2E_ADMIN_PASSWORD) {
    throw new Error(
      'E2E_ADMIN_USERNAME dan E2E_ADMIN_PASSWORD harus diisi di .env.test.local.'
    );
  }
  return {
    username: env.E2E_ADMIN_USERNAME,
    password: env.E2E_ADMIN_PASSWORD,
  };
}

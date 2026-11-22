import type { NextConfig } from 'next';

// TypeORM memuat driver lewat require dinamis, jadi pg tidak ter-trace otomatis oleh Vercel.
const PG = [
  './node_modules/pg/**/*',
  './node_modules/pg-pool/**/*',
  './node_modules/pg-protocol/**/*',
  './node_modules/pg-types/**/*',
  './node_modules/pgpass/**/*',
  './node_modules/pg-cloudflare/**/*',
  './node_modules/pg-int8/**/*',
  './node_modules/postgres-array/**/*',
  './node_modules/postgres-bytea/**/*',
  './node_modules/postgres-date/**/*',
  './node_modules/postgres-interval/**/*',
  './node_modules/split2/**/*',
  './node_modules/pg-connection-string/**/*',
];

const nextConfig: NextConfig = {
  serverExternalPackages: ['typeorm', 'pg'],
  outputFileTracingIncludes: {
    '/api/**': PG,
    '/admin/**': PG,
    '/layanan/**': PG,
  },
};

export default nextConfig;

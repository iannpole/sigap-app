import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['typeorm', 'pg'],
  experimental: {
    agentUpgrade: 'security',
  },
};

export default nextConfig;

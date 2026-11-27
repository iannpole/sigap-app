import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const host = process.env.HOSTNAME || 'localhost';
const port = process.env.PORT || '3100';
const useDev = process.env.PLAYWRIGHT_DEV_SERVER === '1';
const forceBuild = process.env.PLAYWRIGHT_BUILD === '1';
const nextCli = path.resolve(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
const buildIdPath = path.resolve(process.cwd(), '.next', 'BUILD_ID');

if (!useDev && (forceBuild || !fs.existsSync(buildIdPath))) {
  console.log('[playwright webServer] Building Next.js app before starting test server...');
  const build = spawnSync(process.execPath, [nextCli, 'build'], {
    stdio: 'inherit',
    env: process.env,
  });
  if (build.status !== 0) {
    process.exit(build.status ?? 1);
  }
}

const args = useDev
  ? [nextCli, 'dev', '--hostname', host, '--port', port]
  : [nextCli, 'start', '--hostname', host, '--port', port];

const child = spawn(process.execPath, args, {
  stdio: 'inherit',
  env: process.env,
});

const forwardSignal = (signal) => {
  if (!child.killed) child.kill(signal);
};
process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));

child.on('exit', (code) => {
  process.exit(code ?? 0);
});

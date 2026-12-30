import { execFileSync, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const persistDir = join(root, '.wrangler', 'e2e-state');
const env = {
  ...process.env,
  CI: 'true',
  PATH: `${join(root, 'node_modules/.bin')}${delimiter}${process.env.PATH ?? ''}`,
  WRANGLER_SEND_METRICS: 'false',
  WRANGLER_HIDE_BANNER: 'true',
};

// Start every Playwright run from a fresh local D1 + R2 state.
rmSync(persistDir, { recursive: true, force: true });

execFileSync(
  'wrangler',
  [
    'd1',
    'migrations',
    'apply',
    'andia-shared',
    '--local',
    '--config',
    'worker/wrangler.jsonc',
    '--persist-to',
    '.wrangler/e2e-state',
  ],
  { cwd: root, env, stdio: 'inherit' },
);

const child = spawn(
  'wrangler',
  [
    'dev',
    '--config',
    'worker/wrangler.jsonc',
    '--local',
    '--ip',
    '127.0.0.1',
    '--port',
    '8787',
    '--persist-to',
    '.wrangler/e2e-state',
    '--var',
    'CORS_ALLOW_ORIGIN:http://127.0.0.1:4173',
    '--var',
    'MEDIA_URL_SECRET:e2e-local-signing-secret-0123456789abcdef',
  ],
  { cwd: root, env, stdio: 'inherit' },
);

function shutdown(signal) {
  if (!child.killed) {
    child.kill(signal);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});

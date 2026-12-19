import { execFileSync } from 'node:child_process';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function repoRoot() {
  return fileURLToPath(new URL('..', import.meta.url));
}

export function deploy({
  wranglerArgs = [],
  env = process.env,
  run = execFileSync,
  root = repoRoot(),
} = {}) {
  const nextEnv = {
    ...env,
    PATH: `${join(root, 'node_modules/.bin')}${delimiter}${env.PATH ?? ''}`,
    WRANGLER_SEND_METRICS: env.WRANGLER_SEND_METRICS ?? 'false',
  };

  run('wrangler', ['deploy', '--config', 'worker/wrangler.jsonc', ...wranglerArgs], {
    cwd: root,
    env: nextEnv,
    stdio: 'inherit',
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    deploy({ wranglerArgs: process.argv.slice(2) });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

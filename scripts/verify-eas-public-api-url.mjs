import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);
const REQUIRED_ENVIRONMENTS = new Set(['preview', 'production']);
const REQUIRED_PROFILE_NAMES = new Set(['preview', 'production']);
const TRUTHY_VALUES = new Set(['1', 'true', 'yes']);

const isTruthy = (value) => TRUTHY_VALUES.has(String(value ?? '').toLowerCase());

const fail = (reason) => {
  console.error(
    [
      `EAS remote preview/release builds require EXPO_PUBLIC_ANDIA_API_URL: ${reason}`,
      'Local .env files are not uploaded to EAS Build workers.',
      'Set EXPO_PUBLIC_ANDIA_API_URL to your deployed Cloudflare Worker API, for example:',
      '  https://andia.<subdomain>.workers.dev/api',
      'Then set it remotely with:',
      '  eas env:set production --name EXPO_PUBLIC_ANDIA_API_URL --value https://<worker-host>/api --visibility plaintext --scope project',
    ].join('\n'),
  );
  process.exit(1);
};

const loadBuildProfiles = () => {
  const easConfigPath = path.join(process.cwd(), 'eas.json');
  const easConfigText = readFileSync(easConfigPath, 'utf8');
  const easConfig = JSON.parse(easConfigText);
  return easConfig.build ?? {};
};

const resolveProfile = (profiles, profileName, visited = new Set()) => {
  if (!profileName) return {};
  const profile = profiles[profileName];
  if (!profile || typeof profile !== 'object') return {};
  if (!profile.extends) return profile;
  if (visited.has(profileName)) {
    throw new Error(`Circular EAS profile inheritance detected for "${profileName}".`);
  }
  visited.add(profileName);
  const parentProfile = resolveProfile(profiles, profile.extends, visited);
  const { extends: _ignoredExtends, ...currentProfile } = profile;
  return { ...parentProfile, ...currentProfile };
};

const shouldEnforce = (profileName, profile) => {
  if (REQUIRED_PROFILE_NAMES.has(profileName)) return true;
  if (REQUIRED_ENVIRONMENTS.has(profile.environment)) return true;
  return profile.distribution === 'store';
};

const isEasBuild = () => isTruthy(process.env.EAS_BUILD) || Boolean(process.env.EAS_BUILD_RUNNER);

const main = () => {
  if (!isEasBuild()) {
    return;
  }

  const profileName = process.env.EAS_BUILD_PROFILE?.trim() ?? '';
  const profile = resolveProfile(loadBuildProfiles(), profileName);
  if (!shouldEnforce(profileName, profile)) {
    return;
  }

  const rawUrl = process.env.EXPO_PUBLIC_ANDIA_API_URL?.trim() ?? '';
  if (!rawUrl) {
    fail('value is missing or empty.');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    fail(`"${rawUrl}" is not a valid URL.`);
  }

  if (parsed.protocol !== 'https:') {
    fail(`"${rawUrl}" must use https://.`);
  }

  if (LOCALHOST_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
    fail(`"${rawUrl}" must not point to localhost.`);
  }

  if (!parsed.pathname.replace(/\/+$/, '').endsWith('/api')) {
    fail(`"${rawUrl}" must end with /api.`);
  }
};

main();

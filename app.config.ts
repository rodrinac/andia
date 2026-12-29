import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Google Maps for Android reads this at prebuild time and writes it to
 * AndroidManifest as com.google.android.geo.API_KEY. A missing key is fine:
 * the native project still generates, and map tiles stay blank.
 */
const missingKeyWarning = 'andiaGoogleMapsApiKeyWarned';

function readGoogleMapsApiKey(): string | undefined {
  const value = process.env.GOOGLE_MAPS_API_KEY?.trim();
  return value || undefined;
}

function warnMissingGoogleMapsApiKey(): void {
  const state = globalThis as typeof globalThis & Record<string, boolean | undefined>;
  if (state[missingKeyWarning]) return;
  state[missingKeyWarning] = true;
  console.warn(
    'GOOGLE_MAPS_API_KEY is unset. Android map tiles stay blank until you set it for local prebuild, CI, or EAS.',
  );
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const apiKey = readGoogleMapsApiKey();

  if (!apiKey) {
    warnMissingGoogleMapsApiKey();
  }

  return {
    ...config,
    name: config.name ?? 'andia',
    slug: config.slug ?? 'andia',
    ios: {
      ...config.ios,
      associatedDomains: Array.from(
        new Set([...(config.ios?.associatedDomains ?? []), 'applinks:andia.expo.app']),
      ),
    },
    android: {
      ...config.android,
      intentFilters: [
        ...(config.android?.intentFilters ?? []),
        {
          action: 'VIEW',
          autoVerify: true,
          data: [
            {
              scheme: 'https',
              host: 'andia.expo.app',
              pathPrefix: '/t/',
            },
          ],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
      ...(apiKey
        ? {
            config: {
              ...config.android?.config,
              googleMaps: {
                ...config.android?.config?.googleMaps,
                apiKey,
              },
            },
          }
        : {}),
    },
  };
};

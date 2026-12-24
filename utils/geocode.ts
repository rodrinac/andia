import type { Coordinates } from '@/types/trip';

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

export interface GeocodeOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  /** Hard stop so a slow lookup never blocks trip creation. */
  timeoutMs?: number;
}

/** Reads the first usable hit from a Nominatim JSON reply. */
export function parseGeocodeResponse(payload: unknown): Coordinates | undefined {
  if (!Array.isArray(payload)) return undefined;
  for (const hit of payload) {
    if (!hit || typeof hit !== 'object') continue;
    const latitude = Number((hit as { lat?: unknown }).lat);
    const longitude = Number((hit as { lon?: unknown }).lon);
    if (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180
    ) {
      return { latitude, longitude };
    }
  }
  return undefined;
}

/**
 * Free-text place lookup through OpenStreetMap Nominatim (no API key).
 * Never throws: a failed or empty lookup returns `undefined`.
 */
export async function geocodePlace(
  query: string,
  options: GeocodeOptions = {},
): Promise<Coordinates | undefined> {
  const text = query.trim();
  if (text.length < 2) return undefined;

  if (options.signal?.aborted) return undefined;

  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  const timer = setTimeout(onAbort, options.timeoutMs ?? 4000);
  options.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const params = new URLSearchParams({ q: text, format: 'json', limit: '1' });
    const response = await fetchImpl(`${NOMINATIM_URL}?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) return undefined;
    return parseGeocodeResponse(await response.json());
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

/** Looks up every destination that has no saved centre yet. */
export async function geocodeDestinations(
  destinations: readonly string[],
  existing: Record<string, Coordinates> = {},
  options: GeocodeOptions = {},
): Promise<Record<string, Coordinates>> {
  const centers: Record<string, Coordinates> = {};
  for (const destination of destinations) {
    if (existing[destination]) {
      centers[destination] = existing[destination];
      continue;
    }
    if (options.signal?.aborted) break;
    const found = await geocodePlace(destination, options);
    if (found) centers[destination] = found;
  }
  return centers;
}

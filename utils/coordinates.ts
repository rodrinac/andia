import type { Coordinates } from '@/types/trip';

const NUMBER = '[+-]?\\d+(?:\\.\\d+)?';
const PAIR = new RegExp(`^\\(?\\s*(${NUMBER})\\s*[,;\\s]\\s*(${NUMBER})\\s*\\)?$`);
const LABELED = new RegExp(
  `lat(?:itude)?\\s*[:=]?\\s*(${NUMBER})[\\s,;/]+(?:lng|lon(?:gitude)?)\\s*[:=]?\\s*(${NUMBER})`,
  'i',
);
const AT = new RegExp(`@(${NUMBER}),(${NUMBER})`);
const OSM_HASH = new RegExp(`#map=\\d+(?:\\.\\d+)?/(${NUMBER})/(${NUMBER})`, 'i');
const PLACE_DATA = new RegExp(`!3d(${NUMBER})!4d(${NUMBER})`, 'g');
const GEO = new RegExp(`^geo:(${NUMBER}),(${NUMBER})`, 'i');

const QUERY_KEYS = ['q', 'query', 'll', 'sll', 'center', 'destination', 'daddr'] as const;

function pair(latitudeRaw: string, longitudeRaw: string): Coordinates | null {
  const latitude = Number(latitudeRaw);
  const longitude = Number(longitudeRaw);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90) return null;
  if (longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

function formatAxis(value: number): string {
  const formatted = value
    .toFixed(6)
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');
  return formatted === '-0' ? '0' : formatted;
}

/** `41.89021, 12.492231` — stable enough to paste back into the location field. */
export function formatCoordinates(coordinate: Coordinates): string {
  return `${formatAxis(coordinate.latitude)}, ${formatAxis(coordinate.longitude)}`;
}

/** Drops a stored coordinate that is missing or out of range. */
export function normalizeCoordinates(
  value: Coordinates | null | undefined,
): Coordinates | undefined {
  if (!value) return undefined;
  return pair(String(value.latitude), String(value.longitude)) ?? undefined;
}

function parseLatLngText(input: string): Coordinates | null {
  const labeled = input.match(LABELED);
  if (labeled) return pair(labeled[1], labeled[2]);
  const simple = input.match(PAIR);
  if (simple) return pair(simple[1], simple[2]);
  return null;
}

function isOsmHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'openstreetmap.org' || host === 'www.openstreetmap.org';
}

function isMapHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'google.com' ||
    host.endsWith('.google.com') ||
    host === 'goo.gl' ||
    host === 'maps.app.goo.gl' ||
    host === 'maps.apple.com' ||
    isOsmHost(host)
  );
}

function parseMapUrl(raw: string): Coordinates | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (!isMapHost(url.hostname)) return null;

  if (isOsmHost(url.hostname)) {
    const mlat = url.searchParams.get('mlat');
    const mlon = url.searchParams.get('mlon');
    if (mlat !== null && mlon !== null) {
      const picked = pair(mlat, mlon);
      if (picked) return picked;
    }
    const hashMatch = url.hash.match(OSM_HASH);
    if (hashMatch) {
      return pair(hashMatch[1], hashMatch[2]);
    }
    return null;
  }

  PLACE_DATA.lastIndex = 0;
  const placePins = [...raw.matchAll(PLACE_DATA)];
  const placePin = placePins.at(-1);
  if (placePin) {
    const picked = pair(placePin[1], placePin[2]);
    if (picked) return picked;
  }

  const at = raw.match(AT);
  if (at) {
    const picked = pair(at[1], at[2]);
    if (picked) return picked;
  }

  for (const key of QUERY_KEYS) {
    const value = url.searchParams.get(key);
    if (!value) continue;
    const picked = parseLatLngText(value);
    if (picked) return picked;
  }
  return null;
}

function isShortMapLink(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (host === 'maps.app.goo.gl') return true;
  return host === 'goo.gl' && url.pathname.toLowerCase().startsWith('/maps');
}

/**
 * Reads a location from `lat, lng` text or a Google, Apple, or OpenStreetMap link.
 * Short `maps.app.goo.gl` links have no coordinates until {@link resolveCoordinates}.
 */
export function parseCoordinates(input: string): Coordinates | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const geo = trimmed.match(GEO);
  if (geo) return pair(geo[1], geo[2]);

  const urlMatch = trimmed.match(/https?:\/\/\S+/i);
  if (urlMatch) return parseMapUrl(urlMatch[0].replace(/[),.;]+$/, ''));

  if (/^(www\.|maps\.|google\.|openstreetmap\.)/i.test(trimmed)) {
    return parseMapUrl(`https://${trimmed.replace(/[),.;]+$/, '')}`);
  }

  return parseLatLngText(trimmed);
}

/**
 * Like {@link parseCoordinates}, and also follows a short Google Maps link
 * when the expanded URL contains a coordinate.
 */
export async function resolveCoordinates(input: string): Promise<Coordinates | null> {
  const direct = parseCoordinates(input);
  if (direct) return direct;

  const trimmed = input.trim();
  const url = trimmed.match(/https?:\/\/\S+/i)?.[0]?.replace(/[),.;]+$/, '') ?? trimmed;
  if (!isShortMapLink(url)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(url, { redirect: 'follow', signal: controller.signal });
    return parseCoordinates(response.url);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

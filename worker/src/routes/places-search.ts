import { applyCorsHeaders, jsonResponse, logError } from '../http.ts';
import { checkRateLimit, GENERAL_RATE_LIMIT_PERIOD_SECONDS } from '../rate-limit.ts';
import type { PlaceSearchResult, WorkerCache, WorkerDeps, WorkerRuntimeEnv } from '../types.ts';

const ALLOWED_QUERY_PARAMS = new Set(['q', 'city', 'limit']);
const DEFAULT_LIMIT = 5;
const MIN_LIMIT = 1;
const MAX_LIMIT = 8;
const DEFAULT_UPSTREAM_URL = 'https://nominatim.openstreetmap.org/search';
export const PLACES_CACHE_CONTROL = 'public, max-age=86400';

type NominatimAddress = {
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  state?: string;
  country?: string;
  road?: string;
  suburb?: string;
  neighbourhood?: string;
};

type NominatimItem = {
  place_id?: number | string;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  address?: NominatimAddress;
};

function getDefaultCache(deps?: WorkerDeps): WorkerCache | undefined {
  if (deps?.cache) return deps.cache;
  if (typeof caches !== 'undefined' && 'default' in caches) {
    return (caches as unknown as { default: WorkerCache }).default;
  }
  return undefined;
}

function normalizeNominatimItem(item: NominatimItem): PlaceSearchResult | null {
  const latitude = Number(item.lat);
  const longitude = Number(item.lon);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  const displayName = item.display_name?.trim() ?? '';
  const fallbackName = displayName.split(',')[0]?.trim() ?? '';
  const name = item.name?.trim() || fallbackName;
  if (!name) return null;

  const city =
    item.address?.city?.trim() ||
    item.address?.town?.trim() ||
    item.address?.village?.trim() ||
    item.address?.municipality?.trim() ||
    undefined;

  const subtitleParts = [
    item.address?.road,
    item.address?.neighbourhood || item.address?.suburb,
    city,
    item.address?.country,
  ]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part) && part !== name);

  const subtitle =
    subtitleParts.length > 0
      ? subtitleParts.join(', ')
      : displayName
          .split(',')
          .slice(1, 4)
          .map((part) => part.trim())
          .filter(Boolean)
          .join(', ');

  return {
    id: String(item.place_id ?? `${latitude.toFixed(5)},${longitude.toFixed(5)}`),
    name,
    subtitle,
    ...(city ? { city } : {}),
    coordinates: {
      latitude: Number(latitude.toFixed(6)),
      longitude: Number(longitude.toFixed(6)),
    },
  };
}

export async function handlePlacesSearch(
  request: Request,
  url: URL,
  env: WorkerRuntimeEnv,
  ctx: ExecutionContext,
  corsOrigin: string | null,
  deps?: WorkerDeps,
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse(
      { error: 'Method not allowed.' },
      { status: 405, corsOrigin, extraHeaders: { Allow: 'GET, OPTIONS' } },
    );
  }

  for (const key of url.searchParams.keys()) {
    if (!ALLOWED_QUERY_PARAMS.has(key)) {
      return jsonResponse(
        { error: `Unsupported query parameter: ${key}` },
        { status: 400, corsOrigin },
      );
    }
  }

  const query = url.searchParams.get('q')?.trim() ?? '';
  if (query.length < 2 || query.length > 120) {
    return jsonResponse(
      { error: 'Query parameter "q" must be between 2 and 120 characters.' },
      { status: 400, corsOrigin },
    );
  }

  const city = url.searchParams.get('city')?.trim() ?? '';
  if (city.length > 80) {
    return jsonResponse(
      { error: 'Query parameter "city" must be 80 characters or fewer.' },
      { status: 400, corsOrigin },
    );
  }

  const rawLimit = url.searchParams.get('limit');
  let limit = DEFAULT_LIMIT;
  if (rawLimit !== null && rawLimit.trim() !== '') {
    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < MIN_LIMIT || parsedLimit > MAX_LIMIT) {
      return jsonResponse(
        {
          error: `Query parameter "limit" must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}.`,
        },
        { status: 400, corsOrigin },
      );
    }
    limit = parsedLimit;
  }

  const combinedQuery =
    city && !query.toLowerCase().includes(city.toLowerCase()) ? `${query}, ${city}` : query;

  const cache = getDefaultCache(deps);
  const cacheKeyUrl = new URL(`${url.origin}/__cache/places-search`);
  cacheKeyUrl.searchParams.set('q', combinedQuery.toLowerCase());
  cacheKeyUrl.searchParams.set('limit', String(limit));
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      applyCorsHeaders(headers, corsOrigin);
      headers.set('X-Andia-Cache', 'HIT');
      return new Response(cached.body, {
        status: cached.status,
        headers,
      });
    }
  }

  const rateLimited = await checkRateLimit(request, env.RATE_LIMITER, {
    periodSeconds: GENERAL_RATE_LIMIT_PERIOD_SECONDS,
    failClosed: false,
    route: '/api/places/search',
    unavailableMessage: 'Place search is temporarily unavailable.',
    corsOrigin,
  });
  if (rateLimited) return rateLimited;

  const upstreamBase = deps?.placesUpstreamUrl ?? env.PLACES_UPSTREAM_URL ?? DEFAULT_UPSTREAM_URL;
  const upstreamUrl = new URL(upstreamBase);
  upstreamUrl.searchParams.set('format', 'jsonv2');
  upstreamUrl.searchParams.set('addressdetails', '1');
  upstreamUrl.searchParams.set('limit', String(limit));
  upstreamUrl.searchParams.set('q', combinedQuery);

  const fetchImpl = deps?.fetchImpl ?? fetch;
  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetchImpl(upstreamUrl.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': `AndiaTravelApp/${env.APP_VERSION || '1.0.0'} (https://github.com/rodrinac/andia)`,
        'Accept-Language': 'en',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(6000),
    });
  } catch (error) {
    logError({
      message: 'places upstream request failed',
      route: '/api/places/search',
      error: error instanceof Error ? error.message : String(error),
    });
    return jsonResponse(
      { error: 'Unable to reach place search service right now.' },
      { status: 502, corsOrigin },
    );
  }

  if (!upstreamResponse.ok) {
    logError({
      message: 'places upstream returned non-ok status',
      route: '/api/places/search',
      status: upstreamResponse.status,
    });
    return jsonResponse(
      { error: 'Place search service returned an error.' },
      { status: 502, corsOrigin },
    );
  }

  let rawItems: unknown;
  try {
    rawItems = await upstreamResponse.json();
  } catch {
    return jsonResponse(
      { error: 'Place search service returned invalid JSON.' },
      { status: 502, corsOrigin },
    );
  }

  if (!Array.isArray(rawItems)) {
    return jsonResponse(
      { error: 'Place search service returned an unexpected response.' },
      { status: 502, corsOrigin },
    );
  }

  const results = rawItems
    .map((item) => normalizeNominatimItem(item as NominatimItem))
    .filter((item): item is PlaceSearchResult => item !== null)
    .slice(0, limit);

  const response = jsonResponse(
    { results },
    {
      status: 200,
      corsOrigin,
      cacheControl: PLACES_CACHE_CONTROL,
      extraHeaders: { 'X-Andia-Cache': 'MISS' },
    },
  );

  if (cache) {
    const cacheCopy = new Response(JSON.stringify({ results }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': PLACES_CACHE_CONTROL,
      },
    });
    ctx.waitUntil(cache.put(cacheKey, cacheCopy));
  }

  return response;
}

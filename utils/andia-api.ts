export interface PlaceSearchResult {
  id: string;
  name: string;
  subtitle: string;
  city?: string;
  coordinates: {
    latitude: number;
    longitude: number;
  };
}

export interface PlaceTipsRequest {
  title: string;
  city: string;
  category: string;
  date?: string;
  notes?: string;
}

export interface PlaceTipsResponse {
  summary: string;
  bestTime: string;
  nearbyFood: string;
  transitTip: string;
  localEtiquette: string;
  cached?: boolean;
}

export type CaptionTone = 'warm' | 'playful' | 'editorial';

export interface AlbumStopInput {
  title: string;
  city: string;
  category?: string;
  date?: string;
  notes?: string;
}

export interface AlbumCaptionsRequest {
  tripTitle: string;
  destinations: string[];
  tone?: CaptionTone;
  stops: AlbumStopInput[];
}

export interface SlideCaption {
  stopTitle: string;
  caption: string;
}

export interface AlbumCaptionsResponse {
  albumTitle: string;
  journalBlurb: string;
  instagramCaption: string;
  hashtags: string[];
  slideCaptions: SlideCaption[];
}

export class AndiaApiError extends Error {
  status: number;
  retryAfter?: number;

  constructor(message: string, status: number, retryAfter?: number) {
    super(message);
    this.name = 'AndiaApiError';
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function readLocalTestApiUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const host = window.location?.hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') return null;
  const override = (window as Window & { __ANDIA_TEST_API_URL__?: unknown }).__ANDIA_TEST_API_URL__;
  if (typeof override !== 'string') return null;
  const trimmed = override.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function getAndiaApiBaseUrl(rawUrl?: string): string | null {
  const candidate = (
    rawUrl ??
    process.env.EXPO_PUBLIC_ANDIA_API_URL ??
    readLocalTestApiUrl() ??
    ''
  ).trim();
  if (!candidate) return null;
  return candidate.replace(/\/+$/, '');
}

export function isAndiaApiConfigured(rawUrl?: string): boolean {
  return getAndiaApiBaseUrl(rawUrl) !== null;
}

function buildFriendlyErrorMessage(status: number, fallback: string, retryAfter?: number): string {
  if (status === 429) {
    return retryAfter
      ? `Too many requests right now. Try again in ${retryAfter}s.`
      : 'Too many requests right now. Please wait a moment and try again.';
  }
  if (status === 503) {
    return 'This cloud feature is temporarily unavailable. Your local trip data is safe.';
  }
  if (status >= 500) {
    return 'The Andia cloud service hit a hiccup. Please try again shortly.';
  }
  return fallback;
}

function parseRetryAfter(headerValue: string | null, body: unknown): number | undefined {
  if (headerValue) {
    const parsed = Number(headerValue);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.ceil(parsed);
    }
  }
  if (body && typeof body === 'object' && 'parameters' in body) {
    const params = (body as { parameters?: unknown }).parameters;
    if (params && typeof params === 'object' && 'retry_after' in params) {
      const retry = Number((params as { retry_after?: unknown }).retry_after);
      if (Number.isFinite(retry) && retry > 0) {
        return Math.ceil(retry);
      }
    }
  }
  return undefined;
}

export async function requestJson<T>(
  path: string,
  init: RequestInit,
  options: { baseUrl?: string; fetchImpl?: typeof fetch } = {},
): Promise<T> {
  const baseUrl = getAndiaApiBaseUrl(options.baseUrl);
  if (!baseUrl) {
    throw new AndiaApiError('Andia cloud API is not configured.', 0);
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}${path}`, init);
  } catch {
    throw new AndiaApiError('You appear to be offline or the Andia API could not be reached.', 0);
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const serverError =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Request failed (${response.status}).`;
    const retryAfter = parseRetryAfter(response.headers.get('retry-after'), data);
    throw new AndiaApiError(
      buildFriendlyErrorMessage(response.status, serverError, retryAfter),
      response.status,
      retryAfter,
    );
  }

  return data as T;
}

function isValidPlaceSearchResult(value: unknown): value is PlaceSearchResult {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const coords = record.coordinates as Record<string, unknown> | undefined;
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.subtitle === 'string' &&
    Boolean(coords) &&
    typeof coords?.latitude === 'number' &&
    Number.isFinite(coords.latitude) &&
    typeof coords?.longitude === 'number' &&
    Number.isFinite(coords.longitude)
  );
}

export async function searchPlaces(
  query: string,
  options: {
    city?: string;
    limit?: number;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
  } = {},
): Promise<PlaceSearchResult[]> {
  const trimmedQuery = query.trim();
  if (trimmedQuery.length < 2) {
    throw new AndiaApiError('Type at least 2 characters to search.', 400);
  }

  const params = new URLSearchParams({ q: trimmedQuery });
  if (options.city?.trim()) {
    params.set('city', options.city.trim());
  }
  if (typeof options.limit === 'number') {
    params.set('limit', String(options.limit));
  }

  const payload = await requestJson<{ results?: unknown }>(
    `/places/search?${params.toString()}`,
    { method: 'GET', signal: options.signal },
    { baseUrl: options.baseUrl, fetchImpl: options.fetchImpl },
  );

  if (!Array.isArray(payload?.results)) {
    throw new AndiaApiError('Place search returned an unexpected response.', 502);
  }

  return payload.results.filter(isValidPlaceSearchResult);
}

export async function fetchPlaceTips(
  input: PlaceTipsRequest,
  options: { baseUrl?: string; fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<PlaceTipsResponse> {
  const payload = await requestJson<Partial<PlaceTipsResponse>>(
    '/ai/place-tips',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: options.signal,
    },
    { baseUrl: options.baseUrl, fetchImpl: options.fetchImpl },
  );

  if (
    typeof payload?.summary !== 'string' ||
    typeof payload?.bestTime !== 'string' ||
    typeof payload?.nearbyFood !== 'string' ||
    typeof payload?.transitTip !== 'string' ||
    typeof payload?.localEtiquette !== 'string'
  ) {
    throw new AndiaApiError('AI tips response was incomplete. Please try again.', 502);
  }

  return {
    summary: payload.summary,
    bestTime: payload.bestTime,
    nearbyFood: payload.nearbyFood,
    transitTip: payload.transitTip,
    localEtiquette: payload.localEtiquette,
    cached: Boolean(payload.cached),
  };
}

export async function generateAlbumCaptions(
  input: AlbumCaptionsRequest,
  options: { baseUrl?: string; fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<AlbumCaptionsResponse> {
  const payload = await requestJson<Partial<AlbumCaptionsResponse>>(
    '/ai/album-captions',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: options.signal,
    },
    { baseUrl: options.baseUrl, fetchImpl: options.fetchImpl },
  );

  if (
    typeof payload?.albumTitle !== 'string' ||
    typeof payload?.journalBlurb !== 'string' ||
    typeof payload?.instagramCaption !== 'string'
  ) {
    throw new AndiaApiError('AI captions response was incomplete. Please try again.', 502);
  }

  const hashtags = Array.isArray(payload.hashtags)
    ? payload.hashtags.filter(
        (tag): tag is string => typeof tag === 'string' && tag.trim().length > 0,
      )
    : [];

  const slideCaptions = Array.isArray(payload.slideCaptions)
    ? payload.slideCaptions.filter(
        (entry): entry is SlideCaption =>
          Boolean(entry) &&
          typeof entry.stopTitle === 'string' &&
          typeof entry.caption === 'string',
      )
    : [];

  return {
    albumTitle: payload.albumTitle,
    journalBlurb: payload.journalBlurb,
    instagramCaption: payload.instagramCaption,
    hashtags,
    slideCaptions,
  };
}

export function formatPlaceTipsForNotes(tips: PlaceTipsResponse): string {
  return [
    tips.summary.trim(),
    `Best time: ${tips.bestTime.trim()}`,
    `Nearby food: ${tips.nearbyFood.trim()}`,
    `Transit: ${tips.transitTip.trim()}`,
    `Local tip: ${tips.localEtiquette.trim()}`,
  ].join('\n\n');
}

export function formatAlbumInstagramCopy(captions: AlbumCaptionsResponse): string {
  const tagsLine = captions.hashtags
    .map((tag) => tag.trim())
    .filter(Boolean)
    .join(' ');
  return tagsLine
    ? `${captions.instagramCaption.trim()}\n\n${tagsLine}`
    : captions.instagramCaption.trim();
}

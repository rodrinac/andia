import type { SharedMediaUrlsResponse } from './shared-trip-api.ts';

export const SIGNED_URL_RENEWAL_BUFFER_MS = 60_000;

export type SignedMediaUrlEntry = {
  originalUrl: string | null;
  thumbUrl: string | null;
  expiresAtMs: number;
};

type FetchUrlsFn = (token: string, mediaIds: string[]) => Promise<SharedMediaUrlsResponse>;

/**
 * Caches Worker HMAC signed media URLs (10-min TTL) per trip/media ID,
 * automatically renews entries within 60 s of expiry, and deduplicates
 * concurrent lookups without ever logging tokens or URLs.
 */
export class SignedMediaUrlCache {
  private readonly entries = new Map<string, SignedMediaUrlEntry>();
  private readonly inflight = new Map<string, Promise<SignedMediaUrlEntry | null>>();
  private readonly now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? Date.now;
  }

  private cacheKey(tripId: string, mediaId: string): string {
    return `${tripId}:${mediaId}`;
  }

  getFresh(tripId: string, mediaId: string): SignedMediaUrlEntry | null {
    const cached = this.entries.get(this.cacheKey(tripId, mediaId));
    if (!cached) return null;
    if (cached.expiresAtMs - SIGNED_URL_RENEWAL_BUFFER_MS <= this.now()) {
      this.entries.delete(this.cacheKey(tripId, mediaId));
      return null;
    }
    return cached;
  }

  async resolve(
    tripId: string,
    mediaId: string,
    token: string,
    fetchUrls: FetchUrlsFn,
  ): Promise<SignedMediaUrlEntry | null> {
    const fresh = this.getFresh(tripId, mediaId);
    if (fresh) return fresh;

    const key = this.cacheKey(tripId, mediaId);
    const pending = this.inflight.get(key);
    if (pending) return pending;

    const request = fetchUrls(token, [mediaId])
      .then((res) => {
        const parsedExp = Date.parse(res.expiresAt);
        const expiresAtMs = Number.isFinite(parsedExp) ? parsedExp : this.now() + 9 * 60_000;
        const found = res.urls[mediaId];
        if (!found) return null;
        const entry: SignedMediaUrlEntry = {
          originalUrl: found.originalUrl ?? null,
          thumbUrl: found.thumbUrl ?? null,
          expiresAtMs,
        };
        this.entries.set(key, entry);
        return entry;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, request);
    return request;
  }

  invalidate(tripId: string, mediaId: string): void {
    this.entries.delete(this.cacheKey(tripId, mediaId));
  }

  clearTrip(tripId: string): void {
    const prefix = `${tripId}:`;
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
  }
}

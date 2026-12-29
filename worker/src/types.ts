export type PlaceSearchResult = {
  id: string;
  name: string;
  subtitle: string;
  city?: string;
  coordinates: {
    latitude: number;
    longitude: number;
  };
};

export type PlaceTipsRequest = {
  title: string;
  city: string;
  category: string;
  date?: string;
  notes?: string;
};

export type PlaceTipsResponse = {
  summary: string;
  bestTime: string;
  nearbyFood: string;
  transitTip: string;
  localEtiquette: string;
  cached?: boolean;
};

export type CaptionTone = 'warm' | 'playful' | 'editorial';

export type AlbumStopInput = {
  title: string;
  city: string;
  category?: string;
  date?: string;
  notes?: string;
};

export type AlbumCaptionsRequest = {
  tripTitle: string;
  destinations: string[];
  tone?: CaptionTone;
  stops: AlbumStopInput[];
};

export type SlideCaption = {
  stopTitle: string;
  caption: string;
};

export type AlbumCaptionsResponse = {
  albumTitle: string;
  journalBlurb: string;
  instagramCaption: string;
  hashtags: string[];
  slideCaptions: SlideCaption[];
};

export type SharedRole = 'owner' | 'editor' | 'viewer';

export type SharedEntityKind = 'trip' | 'place' | 'media';

export type SharedEntity = {
  kind: SharedEntityKind;
  id: string;
  rev: number;
  data: Record<string, unknown> | null;
  deleted: boolean;
  updatedBy: string | null;
  updatedAt: string;
};

export type SharedChangeInput = {
  kind: SharedEntityKind;
  id: string;
  data?: Record<string, unknown> | null;
  deleted?: boolean;
};

export type SharedTripCreateRequest = {
  author?: string;
  entities: Array<{
    kind: SharedEntityKind;
    id: string;
    data: Record<string, unknown>;
  }>;
};

export type SharedTripCreateResponse = {
  tripId: string;
  shareToken: string;
  ownerToken: string;
  rev: number;
};

export type SharedTripSnapshotResponse = {
  tripId: string;
  role: SharedRole;
  rev: number;
  mediaBytes: number;
  mediaQuotaBytes: number;
  hasActiveShareLink: boolean;
  entities: SharedEntity[];
};

export type SharedChangesResponse = {
  tripId: string;
  rev: number;
  since: number;
  nextSince: number;
  hasMore: boolean;
  mediaBytes: number;
  changes: SharedEntity[];
};

export type SharedMediaUrlsResponse = {
  expiresAt: string;
  urls: Record<string, { originalUrl: string | null; thumbUrl: string | null }>;
};

export type WorkerCache = {
  match: (request: Request | string) => Promise<Response | undefined>;
  put: (request: Request | string, response: Response) => Promise<void>;
};

export type WorkerDeps = {
  fetchImpl?: typeof fetch;
  cache?: WorkerCache;
  placesUpstreamUrl?: string;
  now?: () => number;
};

export type WorkerRuntimeEnv = Omit<
  Env,
  'APP_VERSION' | 'DB' | 'MEDIA_BUCKET' | 'UPLOAD_RATE_LIMITER'
> & {
  APP_VERSION: string;
  DB?: D1Database;
  MEDIA_BUCKET?: R2Bucket;
  UPLOAD_RATE_LIMITER?: RateLimit;
  MEDIA_URL_SECRET?: string;
  PLACES_UPSTREAM_URL?: string;
};

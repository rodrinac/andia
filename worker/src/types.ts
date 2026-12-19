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

export type WorkerCache = {
  match: (request: Request | string) => Promise<Response | undefined>;
  put: (request: Request | string, response: Response) => Promise<void>;
};

export type WorkerDeps = {
  fetchImpl?: typeof fetch;
  cache?: WorkerCache;
  placesUpstreamUrl?: string;
};

export type WorkerRuntimeEnv = Env & {
  PLACES_UPSTREAM_URL?: string;
};

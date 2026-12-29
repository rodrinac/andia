export interface MapCoordinate {
  latitude: number;
  longitude: number;
}

export interface MapRegion extends MapCoordinate {
  latitudeDelta: number;
  longitudeDelta: number;
}

export type TripMapPinStatus = 'planned' | 'visited' | 'skipped';

export interface PinAppearance {
  color: string;
  icon: string;
}

export interface TripMapPin {
  id: string;
  title: string;
  subtitle?: string;
  /** Category color from CATEGORY_CONFIG. */
  color: string;
  /** Material icon name from CATEGORY_CONFIG. */
  icon: string;
  status: TripMapPinStatus;
  coordinates?: MapCoordinate;
  /** True for the next stop. The marker grows and picks up a halo. */
  emphasized?: boolean;
}

export interface MappablePlace {
  id: string;
  title: string;
  city: string;
  category: string;
  startTime?: string;
  coordinates?: MapCoordinate;
  status?: TripMapPinStatus;
}

/** Built-in offline geocode shortcuts for Rome and Naples. */
const ROME: MapCoordinate = { latitude: 41.9028, longitude: 12.4964 };
const NAPLES: MapCoordinate = { latitude: 40.8518, longitude: 14.2681 };

const CITY_CENTER = {
  Rome: ROME,
  Naples: NAPLES,
} as const;

/** Neutral world framing used when neither destinations nor stops have coordinates yet. */
export const NEUTRAL_WORLD_REGION: MapRegion = {
  latitude: 20,
  longitude: 0,
  latitudeDelta: 120,
  longitudeDelta: 180,
};

type KnownCity = keyof typeof CITY_CENTER;

const CITY_ZOOM_DELTA = 0.09;
const PLACE_ZOOM_DELTA = 0.02;

function normalizePlaceName(value: string): string {
  return value.trim().toLowerCase().replaceAll('á', 'a').replaceAll('à', 'a');
}

function knownCitiesIn(value: string): KnownCity[] {
  const normalized = normalizePlaceName(value);
  const found: KnownCity[] = [];
  if (/(^|[^a-z])(rome|roma)([^a-z]|$)/.test(normalized)) found.push('Rome');
  if (/(^|[^a-z])(naples|napoli|napoles)([^a-z]|$)/.test(normalized)) found.push('Naples');
  return found;
}

/** Rome first, then Naples. Unknown text contributes nothing. */
export function knownCities(destinations: readonly string[]): KnownCity[] {
  const seen = new Set<KnownCity>();
  for (const destination of destinations) {
    for (const city of knownCitiesIn(destination)) seen.add(city);
  }
  const ordered: KnownCity[] = [];
  if (seen.has('Rome')) ordered.push('Rome');
  if (seen.has('Naples')) ordered.push('Naples');
  return ordered;
}

export type DestinationCenters = Readonly<Record<string, MapCoordinate>>;

export type ResolvedViewport = {
  region: MapRegion;
  hasLocation: boolean;
};

function lookupCenter(
  destination: string,
  centers?: DestinationCenters,
): MapCoordinate | undefined {
  if (!centers) return undefined;
  const exact = finiteCoordinate(centers[destination]);
  if (exact) return exact;
  const target = destination.trim().toLowerCase();
  if (!target) return undefined;
  for (const [key, value] of Object.entries(centers)) {
    if (key.trim().toLowerCase() === target) {
      return finiteCoordinate(value);
    }
  }
  return undefined;
}

/** Coordinates for one destination: built-in Rome/Naples shortcuts first, then saved lookups. */
function centersForDestination(destination: string, centers?: DestinationCenters): MapCoordinate[] {
  const known = knownCitiesIn(destination);
  if (known.length > 0) return known.map((city) => CITY_CENTER[city]);
  const saved = lookupCenter(destination, centers);
  return saved ? [saved] : [];
}

export function regionLabel(destinations: readonly string[]): string {
  const names = destinations.map((name) => name.trim()).filter(Boolean);
  if (names.length === 0) return 'Your trip';
  if (names.every((name) => knownCitiesIn(name).length > 0)) {
    const cities = knownCities(names);
    return cities.length === 1 ? cities[0] : 'Rome & Naples';
  }
  return names.length <= 2 ? names.join(' & ') : `${names[0]} & ${names.length - 1} more`;
}

function regionAround(center: MapCoordinate, delta: number): MapRegion {
  return {
    latitude: center.latitude,
    longitude: center.longitude,
    latitudeDelta: delta,
    longitudeDelta: delta,
  };
}

function regionCovering(points: readonly MapCoordinate[], minPad = 0.2): MapRegion {
  const lats = points.map((point) => point.latitude);
  const lngs = points.map((point) => point.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latSpan = maxLat - minLat;
  const lngSpan = maxLng - minLng;
  const latPad = Math.max(latSpan * 0.45, minPad);
  const lngPad = Math.max(lngSpan * 0.45, minPad);

  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: latSpan + latPad * 2,
    longitudeDelta: lngSpan + lngPad * 2,
  };
}

/**
 * Resolves the camera for the active trip:
 * 1. Located destination coordinates (built-in shortcuts or saved geocodes).
 * 2. Fallback stop coordinates when no destination has a coordinate.
 * 3. Neutral world view when nothing has coordinates yet.
 */
export function resolveDestinationsViewport(
  destinations: readonly string[],
  centers?: DestinationCenters,
  fallbackPoints: readonly (MapCoordinate | undefined)[] = [],
): ResolvedViewport {
  const points = destinations.flatMap((destination) => centersForDestination(destination, centers));
  if (points.length === 1) {
    return { region: regionAround(points[0], CITY_ZOOM_DELTA), hasLocation: true };
  }
  if (points.length > 1) {
    return { region: regionCovering(points), hasLocation: true };
  }

  const stopPoints = fallbackPoints.flatMap((point) => {
    const valid = finiteCoordinate(point);
    return valid ? [valid] : [];
  });
  if (stopPoints.length === 1) {
    return { region: regionAround(stopPoints[0], PLACE_ZOOM_DELTA), hasLocation: true };
  }
  if (stopPoints.length > 1) {
    return {
      region: regionCovering(stopPoints, PLACE_ZOOM_DELTA / 2),
      hasLocation: true,
    };
  }

  return { region: NEUTRAL_WORLD_REGION, hasLocation: false };
}

/**
 * Camera for the active trip. Falls back to coordinated stops when destinations
 * are unlocated, and otherwise returns the neutral world region.
 */
export function regionForDestinations(
  destinations: readonly string[],
  centers?: DestinationCenters,
  fallbackPoints: readonly (MapCoordinate | undefined)[] = [],
): MapRegion {
  return resolveDestinationsViewport(destinations, centers, fallbackPoints).region;
}

/** Web-mercator zoom that fits `latitudeDelta` / `longitudeDelta` on screen. */
export function zoomForRegion(region: MapRegion): number {
  const span = Math.max(region.latitudeDelta, region.longitudeDelta, 0.002);
  const zoom = Math.log2(360 / span);
  return Math.round(Math.min(16, Math.max(2, zoom)) * 10) / 10;
}

export function finiteCoordinate(value: MapCoordinate | undefined): MapCoordinate | undefined {
  if (!value) return undefined;
  if (!Number.isFinite(value.latitude) || !Number.isFinite(value.longitude)) return undefined;
  if (value.latitude < -90 || value.latitude > 90) return undefined;
  if (value.longitude < -180 || value.longitude > 180) return undefined;
  return { latitude: value.latitude, longitude: value.longitude };
}

/**
 * Camera for one stop. A saved coordinate is framed up close.
 * Otherwise the stop's city is framed, falling back to provided coordinates or the world view.
 */
export function regionForPlace(
  city: string,
  coordinate?: MapCoordinate,
  centers?: DestinationCenters,
  fallbackPoints: readonly (MapCoordinate | undefined)[] = [],
): MapRegion {
  const saved = finiteCoordinate(coordinate);
  if (saved) return regionAround(saved, PLACE_ZOOM_DELTA);
  return regionForDestinations([city], centers, fallbackPoints);
}

/**
 * Every place becomes a list row. Only a saved coordinate is plotted.
 * A stop without one stays on the timeline and in this list, with no pin.
 */
export function pinsFromPlaces(
  places: readonly MappablePlace[],
  appearanceFor: (category: string) => PinAppearance,
): TripMapPin[] {
  return places.map((place) => {
    const coordinates = finiteCoordinate(place.coordinates);
    const subtitle = [place.startTime, place.city].filter(Boolean).join(' · ');
    const appearance = appearanceFor(place.category);

    return {
      id: place.id,
      title: place.title,
      subtitle: subtitle || undefined,
      color: appearance.color,
      icon: appearance.icon || 'place',
      status: place.status ?? 'planned',
      coordinates,
    };
  });
}

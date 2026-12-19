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

const ROME: MapCoordinate = { latitude: 41.9028, longitude: 12.4964 };
const NAPLES: MapCoordinate = { latitude: 40.8518, longitude: 14.2681 };

const CITY_CENTER = {
  Rome: ROME,
  Naples: NAPLES,
} as const;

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

/** Centre for one destination: a built-in city first, then a saved lookup. */
function centerForDestination(
  destination: string,
  centers?: DestinationCenters,
): MapCoordinate | undefined {
  const known = knownCitiesIn(destination);
  if (known.length === 1) return CITY_CENTER[known[0]];
  return finiteCoordinate(centers?.[destination]);
}

export function regionLabel(destinations: readonly string[]): string {
  const names = destinations.map((name) => name.trim()).filter(Boolean);
  if (names.length === 0) return 'Rome & Naples';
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

function regionCovering(points: readonly MapCoordinate[]): MapRegion {
  const lats = points.map((point) => point.latitude);
  const lngs = points.map((point) => point.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latSpan = maxLat - minLat;
  const lngSpan = maxLng - minLng;
  const latPad = Math.max(latSpan * 0.45, 0.2);
  const lngPad = Math.max(lngSpan * 0.45, 0.2);

  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: latSpan + latPad * 2,
    longitudeDelta: lngSpan + lngPad * 2,
  };
}

/**
 * Camera for the active trip. A single known city frames that city.
 * Rome + Naples, or an unknown destination, frames both.
 */
export function regionForDestinations(
  destinations: readonly string[],
  centers?: DestinationCenters,
): MapRegion {
  const points = destinations.flatMap((destination) => {
    const center = centerForDestination(destination, centers);
    return center ? [center] : [];
  });
  if (points.length === 0) {
    // Nothing located yet: keep the original Rome + Naples framing.
    return regionCovering([ROME, NAPLES]);
  }
  if (points.length === 1) return regionAround(points[0], CITY_ZOOM_DELTA);
  return regionCovering(points);
}

/** Web-mercator zoom that fits `latitudeDelta` / `longitudeDelta` on screen. */
export function zoomForRegion(region: MapRegion): number {
  const span = Math.max(region.latitudeDelta, region.longitudeDelta, 0.002);
  const zoom = Math.log2(360 / span);
  return Math.round(Math.min(16, Math.max(4, zoom)) * 10) / 10;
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
 * Otherwise the stop's city is framed, and an unknown city falls back to both.
 */
export function regionForPlace(
  city: string,
  coordinate?: MapCoordinate,
  centers?: DestinationCenters,
): MapRegion {
  const saved = finiteCoordinate(coordinate);
  if (saved) return regionAround(saved, PLACE_ZOOM_DELTA);
  const matches = knownCitiesIn(city);
  if (matches.length === 1) return regionAround(CITY_CENTER[matches[0]], CITY_ZOOM_DELTA);
  return regionForDestinations([city], centers);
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

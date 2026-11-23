export interface MapCoordinate {
  latitude: number;
  longitude: number;
}

export interface MapRegion extends MapCoordinate {
  latitudeDelta: number;
  longitudeDelta: number;
}

export interface TripMapPin {
  id: string;
  title: string;
  subtitle?: string;
  color: string;
  coordinates?: MapCoordinate;
  /** True when the pin is a city-center stand-in, not a saved coordinate. */
  approximate?: boolean;
  emphasized?: boolean;
}

export interface MappablePlace {
  id: string;
  title: string;
  city: string;
  category: string;
  startTime?: string;
  coordinates?: MapCoordinate;
}

const ROME: MapCoordinate = { latitude: 41.9028, longitude: 12.4964 };
const NAPLES: MapCoordinate = { latitude: 40.8518, longitude: 14.2681 };

const CITY_CENTER = {
  Rome: ROME,
  Naples: NAPLES,
} as const;

type KnownCity = keyof typeof CITY_CENTER;

const CITY_ZOOM_DELTA = 0.09;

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

export function regionLabel(destinations: readonly string[]): string {
  const cities = knownCities(destinations);
  if (cities.length === 1) return cities[0];
  return 'Rome & Naples';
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
export function regionForDestinations(destinations: readonly string[]): MapRegion {
  const cities = knownCities(destinations);
  const centers = (cities.length > 0 ? cities : (['Rome', 'Naples'] as const)).map(
    (city) => CITY_CENTER[city],
  );
  if (centers.length === 1) return regionAround(centers[0], CITY_ZOOM_DELTA);
  return regionCovering(centers);
}

/** Web-mercator zoom that fits `latitudeDelta` / `longitudeDelta` on screen. */
export function zoomForRegion(region: MapRegion): number {
  const span = Math.max(region.latitudeDelta, region.longitudeDelta, 0.002);
  const zoom = Math.log2(360 / span);
  return Math.round(Math.min(16, Math.max(4, zoom)) * 10) / 10;
}

function finiteCoordinate(value: MapCoordinate | undefined): MapCoordinate | undefined {
  if (!value) return undefined;
  if (!Number.isFinite(value.latitude) || !Number.isFinite(value.longitude)) return undefined;
  return { latitude: value.latitude, longitude: value.longitude };
}

function roundCoordinate(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** Spreads stops that share a city so the pins don't stack on one pixel. */
function offsetAround(center: MapCoordinate, index: number): MapCoordinate {
  const ring = Math.floor(index / 8);
  const slot = index % 8;
  const radius = 0.0035 + ring * 0.0025;
  const angle = (Math.PI * 2 * slot) / 8;
  return {
    latitude: roundCoordinate(center.latitude + Math.sin(angle) * radius),
    longitude: roundCoordinate(center.longitude + Math.cos(angle) * radius * 1.3),
  };
}

/**
 * Every place becomes a list row. Saved coordinates are plotted as-is.
 * Rome/Naples stops without coordinates still get a pin near the city,
 * so the map shows something before a precise point is saved.
 */
export function pinsFromPlaces(
  places: readonly MappablePlace[],
  colorFor: (category: string) => string,
): TripMapPin[] {
  const cityUse = new Map<KnownCity, number>();

  return places.map((place) => {
    const saved = finiteCoordinate(place.coordinates);
    const matches = knownCitiesIn(place.city);
    const city = matches.length === 1 ? matches[0] : null;
    let coordinates = saved;
    let approximate = false;

    if (!coordinates && city) {
      const index = cityUse.get(city) ?? 0;
      cityUse.set(city, index + 1);
      coordinates = offsetAround(CITY_CENTER[city], index);
      approximate = true;
    }

    const where = approximate && city ? `Near ${city}` : place.city;
    const subtitle = [place.startTime, where].filter(Boolean).join(' · ');

    return {
      id: place.id,
      title: place.title,
      subtitle: subtitle || undefined,
      color: colorFor(place.category),
      coordinates,
      approximate,
    };
  });
}

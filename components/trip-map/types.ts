import type { MapRegion, TripMapPin } from '@/utils/map-viewport';

/**
 * Provider-agnostic map. Native uses expo-maps; web uses Leaflet.
 * `recenter` lives on the ref so screens can return to `region`
 * without knowing which SDK is underneath.
 */
export interface TripMapProps {
  pins: TripMapPin[];
  region: MapRegion;
  regionLabel: string;
  onPinPress?: (pin: TripMapPin) => void;
}

export interface TripMapHandle {
  recenter: () => void;
}

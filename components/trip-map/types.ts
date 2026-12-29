import type { ReactNode, Ref } from 'react';

import type { MapRegion, TripMapPin } from '@/utils/map-viewport';

/**
 * Provider-agnostic map. Native uses expo-maps; web uses Leaflet.
 * `recenter` and `focusRegion` live on the ref so screens can steer the
 * camera without knowing which SDK is underneath.
 */
export interface TripMapProps {
  pins: TripMapPin[];
  /** Initial / trip-level region for the map camera. */
  region: MapRegion;
  /** Target region used by the recenter action (defaults to `region`). */
  recenterRegion?: MapRegion;
  /** Accessibility label for the recenter button (defaults to "Recenter map"). */
  recenterLabel?: string;
  regionLabel: string;
  /** Optional hint shown when neither destinations nor stops have coordinates yet. */
  locationHint?: string;
  /** Optional floating card rendered inside the map pane overlay. */
  floatingCard?: ReactNode;
  /** Optional message shown in the Stops list when no pins are visible. */
  emptyMessage?: string;
  /** Optional callback to clear active filters from an empty Stops list. */
  onClearFilters?: () => void;
  onPinPress?: (pin: TripMapPin) => void;
  ref?: Ref<TripMapHandle>;
}

export interface TripMapHandle {
  recenter: () => void;
  focusRegion: (target: MapRegion) => void;
}

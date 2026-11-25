import type { Coordinates } from '@/types/trip';
import type { MapRegion } from '@/utils/map-viewport';

/** A single-pin map used to preview or pick a stop location. */
export interface PointMapProps {
  coordinate?: Coordinates;
  region: MapRegion;
  /** When true, tapping the map reports a new coordinate. */
  interactive?: boolean;
  onPick?: (coordinate: Coordinates) => void;
  testID?: string;
}

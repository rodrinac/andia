export type PlaceCategory = 'attraction' | 'hostel' | 'food' | 'transit' | 'photo-spot' | 'tip';

export type PlaceStatus = 'planned' | 'visited' | 'skipped';

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface PlacePin {
  id: string;
  tripId: string;
  title: string;
  city: string;
  coordinates?: Coordinates;
  category: PlaceCategory;
  date: string;
  startTime?: string;
  endTime?: string;
  sequenceOrder: number;
  status: PlaceStatus;
  notes?: string;
  tips?: string;
  reservationInfo?: string;
  externalLink?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface Trip {
  id: string;
  title: string;
  emoji?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  destinations: string[];
  /** Map centre per destination name, looked up when the trip is saved. */
  destinationCenters?: Record<string, Coordinates>;
  updatedAt?: string;
  updatedBy?: string;
}

export interface MediaItem {
  id: string;
  placePinId: string;
  type: 'photo' | 'video';
  uri: string;
  /** Locally cached thumbnail URI for remote shared photos before the full-res original is downloaded on demand. */
  thumbUri?: string;
  createdAt: string;
  caption?: string;
  sortOrder: number;
  isHighlight?: boolean;
  storyOrder?: number;
  /** True when the underlying media file is missing (e.g. an expired web `blob:` URI from an older build). */
  unavailable?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const CATEGORY_CONFIG: Record<
  PlaceCategory,
  { label: string; icon: string; color: string }
> = {
  attraction: { label: 'Attraction', icon: 'star', color: '#8839ef' },
  hostel: { label: 'Hotel / Hostel', icon: 'hotel', color: '#1e66f5' },
  food: { label: 'Food & Drink', icon: 'restaurant', color: '#fe640b' },
  transit: { label: 'Transit', icon: 'tram', color: '#179299' },
  'photo-spot': { label: 'Photo Spot', icon: 'photo-camera', color: '#ea76cb' },
  tip: { label: 'Tip / Note', icon: 'lightbulb', color: '#df8e1d' },
};

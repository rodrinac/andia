import type { PlacePin, Trip } from '@/types/trip';
import { moveStop, placeStop, type MoveDirection } from '@/utils/stop-order';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useReducer, useState } from 'react';

const STORAGE_KEY = 'andia_trip_data';

interface TripState {
  trips: Trip[];
  activeTripId: string | null;
  places: PlacePin[];
}

type Action =
  | { type: 'CREATE_TRIP'; trip: Trip }
  | { type: 'SET_ACTIVE_TRIP'; tripId: string }
  | { type: 'UPDATE_TRIP'; trip: Trip }
  | { type: 'CLEAR_ALL_DATA' }
  | { type: 'ADD_PLACE'; place: PlacePin }
  | { type: 'UPDATE_PLACE'; place: PlacePin }
  | { type: 'DELETE_PLACE'; id: string }
  | { type: 'MOVE_PLACE'; id: string; direction: MoveDirection }
  | { type: 'LOAD_DATA'; state: TripState };

const initialState: TripState = {
  trips: [],
  activeTripId: null,
  places: [],
};

function tripReducer(state: TripState, action: Action): TripState {
  switch (action.type) {
    case 'CREATE_TRIP':
      return {
        ...state,
        trips: [...state.trips, action.trip],
        activeTripId: action.trip.id,
      };
    case 'SET_ACTIVE_TRIP':
      return {
        ...state,
        activeTripId: state.trips.some((trip) => trip.id === action.tripId)
          ? action.tripId
          : state.activeTripId,
      };
    case 'UPDATE_TRIP':
      return {
        ...state,
        trips: state.trips.map((trip) => (trip.id === action.trip.id ? action.trip : trip)),
      };
    case 'CLEAR_ALL_DATA':
      return initialState;
    case 'ADD_PLACE':
      return { ...state, places: placeStop(state.places, action.place) };
    case 'UPDATE_PLACE': {
      const current = state.places.find((p) => p.id === action.place.id);
      // Updating a stop that no longer exists (deleted elsewhere) must not bring it back.
      if (!current) return state;
      // A new day or start time re-slots the stop; anything else keeps its place in the day.
      const reslot =
        current.date !== action.place.date || current.startTime !== action.place.startTime;
      return {
        ...state,
        places: reslot
          ? placeStop(state.places, action.place)
          : state.places.map((p) => (p.id === action.place.id ? action.place : p)),
      };
    }
    case 'MOVE_PLACE':
      return { ...state, places: moveStop(state.places, action.id, action.direction) };
    case 'DELETE_PLACE':
      return {
        ...state,
        places: state.places.filter((p) => p.id !== action.id),
      };
    case 'LOAD_DATA':
      return action.state;
    default:
      return state;
  }
}

function isTrip(value: unknown): value is Trip {
  if (!value || typeof value !== 'object') return false;
  const trip = value as Trip;
  return (
    typeof trip.id === 'string' &&
    typeof trip.title === 'string' &&
    typeof trip.startDate === 'string' &&
    typeof trip.endDate === 'string' &&
    Array.isArray(trip.destinations)
  );
}

/** Older builds saved titles as "<emoji> <place>"; the emoji now lives only in `trip.emoji`. */
function withoutEmojiPrefix(trip: Trip): Trip {
  if (!trip.emoji || !trip.title.startsWith(trip.emoji)) return trip;
  const title = trip.title.slice(trip.emoji.length).trim();
  return title ? { ...trip, title } : trip;
}

function normalizeLoadedState(raw: unknown): TripState | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as {
    trip?: unknown;
    trips?: unknown;
    activeTripId?: unknown;
    places?: unknown;
  };

  if (!Array.isArray(parsed.places)) return null;

  // Legacy shape migration: { trip, places }
  if (isTrip(parsed.trip)) {
    return {
      trips: [withoutEmojiPrefix(parsed.trip)],
      activeTripId: parsed.trip.id,
      places: parsed.places as PlacePin[],
    };
  }

  // Current shape: { trips, activeTripId, places }
  if (Array.isArray(parsed.trips) && parsed.trips.every(isTrip)) {
    const trips = parsed.trips.map(withoutEmojiPrefix);
    const activeTripId =
      typeof parsed.activeTripId === 'string' &&
      trips.some((trip) => trip.id === parsed.activeTripId)
        ? parsed.activeTripId
        : (trips[0]?.id ?? null);

    return {
      trips,
      activeTripId,
      places: parsed.places as PlacePin[],
    };
  }

  return null;
}

interface TripContextValue {
  state: TripState;
  dispatch: React.Dispatch<Action>;
  loaded: boolean;
}

const TripContext = createContext<TripContextValue>({
  state: initialState,
  dispatch: () => {},
  loaded: false,
});

export function TripProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(tripReducer, initialState);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let isMounted = true;

    AsyncStorage.getItem(STORAGE_KEY).then((data) => {
      if (data) {
        try {
          const parsed = JSON.parse(data);
          const normalized = normalizeLoadedState(parsed);
          if (normalized) {
            dispatch({ type: 'LOAD_DATA', state: normalized });
          }
        } catch {
          // ignore corrupted data
        }
      }

      if (isMounted) {
        setLoaded(true);
      }
    });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (loaded) {
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch((error) => {
        console.error('Failed to persist trip data:', error);
      });
    }
  }, [state, loaded]);

  return (
    <TripContext.Provider value={{ state, dispatch, loaded }}>{children}</TripContext.Provider>
  );
}

export function useTripStore() {
  return useContext(TripContext);
}

/** True once storage has loaded and the traveler has not created a trip yet. */
export function useIsOnboarding() {
  const { state, loaded } = useTripStore();
  return loaded && state.trips.length === 0;
}

export function generateId() {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
}

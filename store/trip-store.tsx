import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useReducer, useState } from 'react';

import {
  canAddMediaToPlace,
  CURRENT_SCHEMA_VERSION,
  getMediaForPlace,
  initialState,
  MAX_MEDIA_PER_PLACE,
  normalizeLoadedState,
  serializeTripState,
  STORAGE_KEY,
  tripReducer,
  type PersistedTripData,
  type TripAction,
  type TripState,
} from './trip-state';

export {
  canAddMediaToPlace,
  CURRENT_SCHEMA_VERSION,
  getMediaForPlace,
  MAX_MEDIA_PER_PLACE,
  normalizeLoadedState,
  serializeTripState,
  STORAGE_KEY,
  tripReducer,
  type PersistedTripData,
  type TripAction,
  type TripState,
};

interface TripContextValue {
  state: TripState;
  dispatch: React.Dispatch<TripAction>;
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
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(serializeTripState(state))).catch(
        (error) => {
          console.error('Failed to persist trip data:', error);
        },
      );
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

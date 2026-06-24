import type { PlacePin, Trip } from '@/types/trip';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useReducer, useState } from 'react';

const STORAGE_KEY = 'andia_trip_data';

const defaultTrip: Trip = {
  id: 'italy-2026',
  title: 'Italy April 2026',
  startDate: '2026-04-04',
  endDate: '2026-04-15',
  destinations: ['Rome', 'Naples'],
};

interface TripState {
  trip: Trip;
  places: PlacePin[];
}

type Action =
  | { type: 'SET_TRIP'; trip: Trip }
  | { type: 'ADD_PLACE'; place: PlacePin }
  | { type: 'UPDATE_PLACE'; place: PlacePin }
  | { type: 'DELETE_PLACE'; id: string }
  | { type: 'LOAD_DATA'; state: TripState };

const initialState: TripState = {
  trip: defaultTrip,
  places: [],
};

function tripReducer(state: TripState, action: Action): TripState {
  switch (action.type) {
    case 'SET_TRIP':
      return { ...state, trip: action.trip };
    case 'ADD_PLACE':
      return { ...state, places: [...state.places, action.place] };
    case 'UPDATE_PLACE':
      return {
        ...state,
        places: state.places.map((p) =>
          p.id === action.place.id ? action.place : p,
        ),
      };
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

interface TripContextValue {
  state: TripState;
  dispatch: React.Dispatch<Action>;
  loaded: boolean;
}

const TripContext = createContext<TripContextValue>({
  state: initialState,
  dispatch: () => { },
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
          if (parsed && typeof parsed === 'object' && parsed.trip && Array.isArray(parsed.places)) {
            dispatch({ type: 'LOAD_DATA', state: parsed as TripState });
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
    <TripContext.Provider value={{ state, dispatch, loaded }}>
      {children}
    </TripContext.Provider>
  );
}

export function useTripStore() {
  return useContext(TripContext);
}

export function generateId() {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
}

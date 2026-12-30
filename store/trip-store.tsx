import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';

import { mediaStorageAdapter, supportsDurableMedia } from '@/utils/media-file-system';
import { removeAllStoredMedia, removeStoredMediaFiles } from '@/utils/media-storage';
import type { MediaItem } from '@/types/trip';

import {
  canAddMediaToPlace,
  CURRENT_SCHEMA_VERSION,
  getMediaForPlace,
  getTripHighlightMedia,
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
  getTripHighlightMedia,
  MAX_MEDIA_PER_PLACE,
  normalizeLoadedState,
  serializeTripState,
  STORAGE_KEY,
  tripReducer,
  type PersistedTripData,
  type TripAction,
  type TripState,
};

export type LocalMutationListener = (
  prevState: TripState,
  nextState: TripState,
  actions: readonly TripAction[],
) => void;

const LOCAL_MUTATION_ACTIONS = new Set<TripAction['type']>([
  'UPDATE_TRIP',
  'ADD_PLACE',
  'UPDATE_PLACE',
  'MOVE_PLACE',
  'DELETE_PLACE',
  'ADD_MEDIA',
  'UPDATE_MEDIA',
  'REMOVE_MEDIA',
  'REORDER_MEDIA',
  'TOGGLE_MEDIA_HIGHLIGHT',
  'REORDER_STORY',
]);

interface TripContextValue {
  state: TripState;
  dispatch: React.Dispatch<TripAction>;
  loaded: boolean;
  subscribeLocalMutation: (listener: LocalMutationListener) => () => void;
}

const TripContext = createContext<TripContextValue>({
  state: initialState,
  dispatch: () => {},
  loaded: false,
  subscribeLocalMutation: () => () => {},
});

export function TripProvider({ children }: { children: React.ReactNode }) {
  const [state, rawDispatch] = useReducer(tripReducer, initialState);
  const [loaded, setLoaded] = useState(false);
  const previousMediaRef = useRef<MediaItem[] | null>(null);
  const prevStateRef = useRef<TripState>(initialState);
  const pendingActionsRef = useRef<TripAction[]>([]);
  const listenersRef = useRef<Set<LocalMutationListener>>(new Set());

  const dispatch = useCallback<React.Dispatch<TripAction>>((action) => {
    if (LOCAL_MUTATION_ACTIONS.has(action.type)) {
      pendingActionsRef.current.push(action);
    }
    rawDispatch(action);
  }, []);

  const subscribeLocalMutation = useCallback((listener: LocalMutationListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    AsyncStorage.getItem(STORAGE_KEY).then((data) => {
      if (data) {
        try {
          const parsed = JSON.parse(data);
          const normalized = normalizeLoadedState(parsed);
          if (normalized) {
            rawDispatch({ type: 'LOAD_DATA', state: normalized });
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
    if (!loaded) return;

    const prevState = prevStateRef.current;
    prevStateRef.current = state;

    const pending = pendingActionsRef.current;
    if (pending.length > 0) {
      pendingActionsRef.current = [];
      for (const listener of listenersRef.current) {
        listener(prevState, state, pending);
      }
    }

    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(serializeTripState(state))).catch((error) => {
      console.error('Failed to persist trip data:', error);
    });
  }, [state, loaded]);

  // Deleting a stop, a trip, or all data also removes the media files copied
  // into app storage, so removed photos and videos do not linger on disk.
  useEffect(() => {
    if (!loaded) return;

    const previousMedia = previousMediaRef.current;
    previousMediaRef.current = state.media;

    if (!previousMedia || !supportsDurableMedia) return;

    const currentUris = new Set<string>();
    for (const item of state.media) {
      currentUris.add(item.uri);
      if (item.thumbUri) currentUris.add(item.thumbUri);
    }
    const removedUris: string[] = [];
    for (const item of previousMedia) {
      if (!currentUris.has(item.uri)) removedUris.push(item.uri);
      if (item.thumbUri && !currentUris.has(item.thumbUri)) removedUris.push(item.thumbUri);
    }

    if (removedUris.length === 0) return;

    try {
      if (state.media.length === 0) {
        void removeAllStoredMedia(mediaStorageAdapter);
      } else {
        void removeStoredMediaFiles(mediaStorageAdapter, removedUris);
      }
    } catch {
      // Cleanup is best-effort and must never block the app.
    }
  }, [state.media, loaded]);

  const contextValue = useMemo(
    () => ({ state, dispatch, loaded, subscribeLocalMutation }),
    [state, dispatch, loaded, subscribeLocalMutation],
  );

  return <TripContext.Provider value={contextValue}>{children}</TripContext.Provider>;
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

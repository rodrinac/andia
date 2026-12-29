import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useReducer, useState } from 'react';

import {
  buildShareLink,
  findLocalTripIdBySharedTripId,
  getActiveBearerToken,
  initialSharingState,
  isTripShared,
  normalizeLoadedSharingState,
  SHARING_STORAGE_KEY,
  sharingReducer,
  type SharedTripLinkRecord,
  type SharingAction,
  type SharingState,
} from './sharing-state';

export {
  buildShareLink,
  findLocalTripIdBySharedTripId,
  getActiveBearerToken,
  isTripShared,
  SHARING_STORAGE_KEY,
  type SharedTripLinkRecord,
  type SharingAction,
  type SharingState,
};

type SharingContextValue = {
  state: SharingState;
  dispatch: React.Dispatch<SharingAction>;
  loaded: boolean;
};

const SharingContext = createContext<SharingContextValue>({
  state: initialSharingState,
  dispatch: () => {},
  loaded: false,
});

export function SharingProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(sharingReducer, initialSharingState);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let isMounted = true;

    AsyncStorage.getItem(SHARING_STORAGE_KEY)
      .then((raw) => {
        if (raw) {
          try {
            const parsed: unknown = JSON.parse(raw);
            const normalized = normalizeLoadedSharingState(parsed);
            if (normalized) {
              dispatch({ type: 'LOAD_SHARING', state: normalized });
            }
          } catch {
            // ignore corrupted sharing metadata
          }
        }
        if (isMounted) {
          setLoaded(true);
        }
      })
      .catch(() => {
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
    AsyncStorage.setItem(SHARING_STORAGE_KEY, JSON.stringify(state)).catch((error) => {
      console.error('Failed to persist sharing metadata:', error);
    });
  }, [state, loaded]);

  return (
    <SharingContext.Provider value={{ state, dispatch, loaded }}>
      {children}
    </SharingContext.Provider>
  );
}

export function useSharingStore() {
  return useContext(SharingContext);
}

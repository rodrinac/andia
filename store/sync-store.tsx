import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';

import { useOnlineStatus } from '@/hooks/use-online-status';
import { AndiaApiError, isAndiaApiConfigured } from '@/utils/andia-api';
import { fetchSharedTripChanges, pushSharedTripChanges } from '@/utils/shared-trip-api';
import {
  buildPushBatchFromPending,
  buildRemoteMergeAction,
  computeBackoffMs,
  diffTripStateForSync,
  MAX_PULL_PAGES_PER_CYCLE,
  SYNC_DEBOUNCE_MS,
  SYNC_POLL_INTERVAL_MS,
} from '@/utils/sync-engine';

import { getActiveBearerToken } from './sharing-state';
import { useSharingStore } from './sharing-store';
import { useTripStore } from './trip-store';

export type SyncVisualState =
  'idle' | 'synced' | 'syncing' | 'pending' | 'offline' | 'error' | 'revoked';

export type SyncStatusInfo = {
  state: SyncVisualState;
  pendingCount: number;
  lastSyncedAt: string | null;
  errorMessage: string | null;
  syncNow: () => void;
};

type SyncContextValue = {
  syncingByTrip: Record<string, boolean>;
  lastSyncedAtByTrip: Record<string, string>;
  errorByTrip: Record<string, string>;
  isOnline: boolean;
  syncNow: (localTripId?: string) => void;
};

const SyncContext = createContext<SyncContextValue>({
  syncingByTrip: {},
  lastSyncedAtByTrip: {},
  errorByTrip: {},
  isOnline: true,
  syncNow: () => {},
});

function readPollIntervalMs(): number {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const host = window.location?.hostname;
    if (host === '127.0.0.1' || host === 'localhost') {
      const override = (window as Window & { __ANDIA_TEST_POLL_MS__?: unknown })
        .__ANDIA_TEST_POLL_MS__;
      if (typeof override === 'number' && Number.isFinite(override) && override >= 200) {
        return override;
      }
    }
  }
  return SYNC_POLL_INTERVAL_MS;
}

function getInitialForeground(): boolean {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    return document.visibilityState !== 'hidden';
  }
  return AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
}

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const {
    state: tripState,
    dispatch: tripDispatch,
    loaded: tripLoaded,
    subscribeLocalMutation,
  } = useTripStore();
  const {
    state: sharingState,
    dispatch: sharingDispatch,
    loaded: sharingLoaded,
  } = useSharingStore();
  const isOnline = useOnlineStatus();

  const [isForeground, setIsForeground] = useState<boolean>(getInitialForeground);
  const [syncingByTrip, setSyncingByTrip] = useState<Record<string, boolean>>({});
  const [lastSyncedAtByTrip, setLastSyncedAtByTrip] = useState<Record<string, string>>({});
  const [errorByTrip, setErrorByTrip] = useState<Record<string, string>>({});

  const tripStateRef = useRef(tripState);
  const sharingStateRef = useRef(sharingState);
  const isOnlineRef = useRef(isOnline);
  const isForegroundRef = useRef(isForeground);
  const inFlightRef = useRef<Set<string>>(new Set());
  const failureCountRef = useRef<Record<string, number>>({});
  const debounceTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runSyncRef = useRef<(localTripId: string) => Promise<void>>(async () => {});

  useEffect(() => {
    tripStateRef.current = tripState;
    sharingStateRef.current = sharingState;
    isOnlineRef.current = isOnline;
    isForegroundRef.current = isForeground;
  }, [tripState, sharingState, isOnline, isForeground]);

  const activeTripId = tripState.activeTripId;
  const activeRecord = activeTripId ? sharingState.byLocalTripId[activeTripId] : undefined;
  const activePendingCount = activeRecord?.pendingChanges?.length ?? 0;
  const activeIsShared = Boolean(activeRecord);
  const activeIsRevoked = Boolean(activeRecord?.linkRevoked);
  const apiConfigured = isAndiaApiConfigured();

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const scheduleNextPoll = useCallback(
    (localTripId: string) => {
      clearPollTimer();
      if (!isAndiaApiConfigured() || !isOnlineRef.current || !isForegroundRef.current) {
        return;
      }
      if (tripStateRef.current.activeTripId !== localTripId) {
        return;
      }
      const record = sharingStateRef.current.byLocalTripId[localTripId];
      if (!record || record.linkRevoked || !getActiveBearerToken(record)) {
        return;
      }

      const failures = failureCountRef.current[localTripId] ?? 0;
      const delayMs = failures > 0 ? computeBackoffMs(failures) : readPollIntervalMs();
      pollTimerRef.current = setTimeout(() => {
        pollTimerRef.current = null;
        void runSyncRef.current(localTripId);
      }, delayMs);
    },
    [clearPollTimer],
  );

  const runSyncForTrip = useCallback(
    async (localTripId: string) => {
      if (!isAndiaApiConfigured() || !isOnlineRef.current) return;
      if (inFlightRef.current.has(localTripId)) return;

      const record = sharingStateRef.current.byLocalTripId[localTripId];
      if (!record || record.linkRevoked) return;

      const token = getActiveBearerToken(record);
      if (!token) return;

      inFlightRef.current.add(localTripId);
      setSyncingByTrip((prev) => (prev[localTripId] ? prev : { ...prev, [localTripId]: true }));

      try {
        let cursor = record.lastRev;
        let currentRecord = record;

        // 1) Push pending local mutations in order before pulling remote changes.
        const initialPending = [...(currentRecord.pendingChanges ?? [])];
        if (initialPending.length > 0) {
          const payloadChanges = buildPushBatchFromPending(
            currentRecord,
            tripStateRef.current,
            initialPending,
          );
          if (payloadChanges.length > 0) {
            const author = sharingStateRef.current.displayName.trim() || undefined;
            const pushResult = await pushSharedTripChanges(token, {
              ...(author ? { author } : {}),
              changes: payloadChanges,
            });
            sharingDispatch({
              type: 'ACK_SYNC_PUSH',
              localTripId,
              pushed: initialPending,
              rev: pushResult.rev,
              mediaBytes: pushResult.mediaBytes,
            });

            // Compute remaining pending keys so edits made during the request are never overwritten.
            const ackedSeqByKey = new Map<string, number>();
            for (const entry of initialPending) {
              ackedSeqByKey.set(`${entry.kind}:${entry.id}`, entry.localSeq);
            }
            const remainingPending = (
              sharingStateRef.current.byLocalTripId[localTripId]?.pendingChanges ?? []
            ).filter((entry) => {
              const ackedSeq = ackedSeqByKey.get(`${entry.kind}:${entry.id}`);
              return ackedSeq === undefined || entry.localSeq > ackedSeq;
            });

            const stampAction = buildRemoteMergeAction(
              localTripId,
              currentRecord.remoteTripEntityId,
              pushResult.entities,
              remainingPending,
            );
            if (stampAction) {
              tripDispatch(stampAction);
            }
            currentRecord = {
              ...currentRecord,
              pendingChanges: remainingPending,
              lastRev: Math.max(currentRecord.lastRev, pushResult.rev),
              mediaBytes: pushResult.mediaBytes,
            };
          } else {
            sharingDispatch({
              type: 'ACK_SYNC_PUSH',
              localTripId,
              pushed: initialPending,
              rev: cursor,
            });
          }
        }

        // 2) Pull remote changes starting from the client's persisted revision cursor.
        for (let page = 0; page < MAX_PULL_PAGES_PER_CYCLE; page += 1) {
          const pullResult = await fetchSharedTripChanges(token, { since: cursor });
          const latestPending =
            sharingStateRef.current.byLocalTripId[localTripId]?.pendingChanges ??
            currentRecord.pendingChanges ??
            [];
          const mergeAction = buildRemoteMergeAction(
            localTripId,
            currentRecord.remoteTripEntityId,
            pullResult.changes,
            latestPending,
          );
          if (mergeAction) {
            tripDispatch(mergeAction);
          }
          cursor = Math.max(cursor, pullResult.nextSince);
          sharingDispatch({
            type: 'UPDATE_SYNC_CURSOR',
            localTripId,
            rev: cursor,
            mediaBytes: pullResult.mediaBytes,
          });
          if (!pullResult.hasMore) break;
        }

        failureCountRef.current[localTripId] = 0;
        const syncedAt = new Date().toISOString();
        setLastSyncedAtByTrip((prev) => ({ ...prev, [localTripId]: syncedAt }));
        setErrorByTrip((prev) => {
          if (!(localTripId in prev)) return prev;
          const next = { ...prev };
          delete next[localTripId];
          return next;
        });
      } catch (err: unknown) {
        if (err instanceof AndiaApiError && err.status === 404) {
          failureCountRef.current[localTripId] = 0;
          sharingDispatch({ type: 'MARK_LINK_REVOKED', localTripId });
          setErrorByTrip((prev) => ({
            ...prev,
            [localTripId]: 'This share link is no longer active. Your local copy is safe.',
          }));
        } else {
          failureCountRef.current[localTripId] = (failureCountRef.current[localTripId] ?? 0) + 1;
          const message = err instanceof Error ? err.message : 'Unable to sync changes right now.';
          setErrorByTrip((prev) => ({ ...prev, [localTripId]: message }));
        }
      } finally {
        inFlightRef.current.delete(localTripId);
        setSyncingByTrip((prev) => {
          if (!prev[localTripId]) return prev;
          const next = { ...prev };
          delete next[localTripId];
          return next;
        });
        scheduleNextPoll(localTripId);
      }
    },
    [scheduleNextPoll, sharingDispatch, tripDispatch],
  );

  useEffect(() => {
    runSyncRef.current = runSyncForTrip;
  }, [runSyncForTrip]);

  const scheduleDebouncedSync = useCallback((localTripId: string) => {
    const existing = debounceTimersRef.current[localTripId];
    if (existing) {
      clearTimeout(existing);
    }
    debounceTimersRef.current[localTripId] = setTimeout(() => {
      delete debounceTimersRef.current[localTripId];
      void runSyncRef.current(localTripId);
    }, SYNC_DEBOUNCE_MS);
  }, []);

  // Subscribe to committed local user mutations and enqueue only shared-trip changes.
  useEffect(() => {
    return subscribeLocalMutation((prevState, nextState, actions) => {
      const sharedIds = new Set(Object.keys(sharingStateRef.current.byLocalTripId));
      if (sharedIds.size === 0) return;

      const diff = diffTripStateForSync(prevState, nextState, actions, sharedIds);
      for (const [localTripId, changes] of Object.entries(diff)) {
        if (changes.length === 0) continue;
        sharingDispatch({ type: 'ENQUEUE_SYNC_CHANGES', localTripId, changes });
        if (isAndiaApiConfigured() && isOnlineRef.current) {
          const record = sharingStateRef.current.byLocalTripId[localTripId];
          if (record && !record.linkRevoked) {
            scheduleDebouncedSync(localTripId);
          }
        }
      }
    });
  }, [scheduleDebouncedSync, sharingDispatch, subscribeLocalMutation]);

  // Track app foreground/visibility state so polling pauses in the background.
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const handleVisibility = () => {
        setIsForeground(document.visibilityState !== 'hidden');
      };
      const handleFocus = () => setIsForeground(true);
      document.addEventListener('visibilitychange', handleVisibility);
      window.addEventListener('focus', handleFocus);
      return () => {
        document.removeEventListener('visibilitychange', handleVisibility);
        window.removeEventListener('focus', handleFocus);
      };
    }

    const sub = AppState.addEventListener('change', (nextState) => {
      setIsForeground(nextState === 'active');
    });
    return () => {
      sub.remove();
    };
  }, []);

  // Trigger sync on hydration, trip switch, returning to foreground, or coming back online.
  useEffect(() => {
    if (!tripLoaded || !sharingLoaded || !apiConfigured) {
      clearPollTimer();
      return;
    }
    if (!activeTripId || !activeIsShared || activeIsRevoked || !isOnline || !isForeground) {
      clearPollTimer();
      return;
    }

    const triggerTimer = setTimeout(() => {
      void runSyncRef.current(activeTripId);
    }, 0);

    return () => {
      clearTimeout(triggerTimer);
      clearPollTimer();
    };
  }, [
    activeIsRevoked,
    activeIsShared,
    activeTripId,
    apiConfigured,
    clearPollTimer,
    isForeground,
    isOnline,
    sharingLoaded,
    tripLoaded,
  ]);

  // Flush queued edits that existed on disk when reconnecting (e.g. after offline reload).
  useEffect(() => {
    if (!tripLoaded || !sharingLoaded || !apiConfigured || !isOnline || !isForeground) return;
    if (!activeTripId || !activeIsShared || activeIsRevoked || activePendingCount === 0) return;
    scheduleDebouncedSync(activeTripId);
  }, [
    activeIsRevoked,
    activeIsShared,
    activePendingCount,
    activeTripId,
    apiConfigured,
    isForeground,
    isOnline,
    scheduleDebouncedSync,
    sharingLoaded,
    tripLoaded,
  ]);

  // Clear pending debounce timers on unmount.
  useEffect(() => {
    const timers = debounceTimersRef.current;
    return () => {
      clearPollTimer();
      for (const timer of Object.values(timers)) {
        clearTimeout(timer);
      }
    };
  }, [clearPollTimer]);

  const syncNow = useCallback((localTripId?: string) => {
    const targetId = localTripId ?? tripStateRef.current.activeTripId;
    if (!targetId) return;
    failureCountRef.current[targetId] = 0;
    void runSyncRef.current(targetId);
  }, []);

  const contextValue = useMemo<SyncContextValue>(
    () => ({
      syncingByTrip,
      lastSyncedAtByTrip,
      errorByTrip,
      isOnline,
      syncNow,
    }),
    [errorByTrip, isOnline, lastSyncedAtByTrip, syncNow, syncingByTrip],
  );

  return <SyncContext.Provider value={contextValue}>{children}</SyncContext.Provider>;
}

export function useSyncStatus(localTripId?: string | null): SyncStatusInfo {
  const { syncingByTrip, lastSyncedAtByTrip, errorByTrip, isOnline, syncNow } =
    useContext(SyncContext);
  const { state: sharingState } = useSharingStore();

  const record = localTripId ? sharingState.byLocalTripId[localTripId] : undefined;
  const pendingCount = record?.pendingChanges?.length ?? 0;
  const isSyncing = Boolean(localTripId && syncingByTrip[localTripId]);
  const errorMessage = localTripId ? (errorByTrip[localTripId] ?? null) : null;
  const lastSyncedAt = localTripId ? (lastSyncedAtByTrip[localTripId] ?? null) : null;

  let state: SyncVisualState = 'idle';
  if (record && isAndiaApiConfigured()) {
    if (record.linkRevoked) {
      state = 'revoked';
    } else if (!isOnline) {
      state = 'offline';
    } else if (isSyncing) {
      state = 'syncing';
    } else if (errorMessage) {
      state = 'error';
    } else if (pendingCount > 0) {
      state = 'pending';
    } else {
      state = 'synced';
    }
  }

  const triggerSync = useCallback(() => {
    if (localTripId) {
      syncNow(localTripId);
    }
  }, [localTripId, syncNow]);

  return {
    state,
    pendingCount,
    lastSyncedAt,
    errorMessage,
    syncNow: triggerSync,
  };
}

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
import { compressPhotoForSharing } from '@/utils/image-compress';
import { saveBytesToManagedMedia } from '@/utils/media-file-system';
import {
  buildRelativeMediaPath,
  isSharedMediaUri,
  sanitizePathSegment,
} from '@/utils/media-storage';
import { SignedMediaUrlCache } from '@/utils/shared-media-urls';
import {
  fetchSharedMediaUrls,
  fetchSharedTripChanges,
  pushSharedTripChanges,
  uploadSharedMedia,
} from '@/utils/shared-trip-api';
import {
  buildPushBatchFromPending,
  buildRemoteMergeAction,
  computeBackoffMs,
  diffTripStateForSync,
  findUnuploadedSharedPhotos,
  MAX_PULL_PAGES_PER_CYCLE,
  SYNC_DEBOUNCE_MS,
  SYNC_POLL_INTERVAL_MS,
} from '@/utils/sync-engine';

import { getActiveBearerToken, type PendingSyncChange } from './sharing-state';
import { useSharingStore } from './sharing-store';
import { useTripStore } from './trip-store';

export type SyncVisualState =
  'idle' | 'synced' | 'syncing' | 'pending' | 'offline' | 'error' | 'revoked';

export type MediaUploadState = {
  status: 'uploading' | 'error';
  error?: string;
  retryable?: boolean;
};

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
  mediaUploadById: Record<string, MediaUploadState>;
  placeMediaErrorById: Record<string, string>;
  isOnline: boolean;
  syncNow: (localTripId?: string) => void;
  retryMediaUpload: (localTripId: string, mediaId: string) => void;
  dismissPlaceMediaError: (placeId: string) => void;
  resolveSharedMediaFile: (
    localTripId: string,
    mediaId: string,
    variant: 'thumb' | 'original',
    itemHint?: { placePinId: string; uri?: string; thumbUri?: string },
  ) => Promise<string | null>;
};

const SyncContext = createContext<SyncContextValue>({
  syncingByTrip: {},
  lastSyncedAtByTrip: {},
  errorByTrip: {},
  mediaUploadById: {},
  placeMediaErrorById: {},
  isOnline: true,
  syncNow: () => {},
  retryMediaUpload: () => {},
  dismissPlaceMediaError: () => {},
  resolveSharedMediaFile: async () => null,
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
  const [mediaUploadById, setMediaUploadById] = useState<Record<string, MediaUploadState>>({});
  const [placeMediaErrorById, setPlaceMediaErrorById] = useState<Record<string, string>>({});

  const tripStateRef = useRef(tripState);
  const sharingStateRef = useRef(sharingState);
  const isOnlineRef = useRef(isOnline);
  const isForegroundRef = useRef(isForeground);
  const mediaUploadRef = useRef(mediaUploadById);
  const inFlightRef = useRef<Set<string>>(new Set());
  const inFlightDownloadsRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const urlCacheRef = useRef(new SignedMediaUrlCache());
  const failureCountRef = useRef<Record<string, number>>({});
  const debounceTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runSyncRef = useRef<(localTripId: string) => Promise<void>>(async () => {});

  useEffect(() => {
    tripStateRef.current = tripState;
    sharingStateRef.current = sharingState;
    isOnlineRef.current = isOnline;
    isForegroundRef.current = isForeground;
    mediaUploadRef.current = mediaUploadById;
  }, [tripState, sharingState, isOnline, isForeground, mediaUploadById]);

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
        const newlyUploadedIds = new Set<string>();
        const rejectedMediaIds = new Set<string>();
        let latestMediaBytes = currentRecord.mediaBytes;

        // 0) Upload any local available photos in background before publishing media metadata.
        const unuploadedPhotos = findUnuploadedSharedPhotos(currentRecord, tripStateRef.current);
        for (const item of unuploadedPhotos) {
          const uploadState = mediaUploadRef.current[item.id];
          if (uploadState?.status === 'error' && uploadState.retryable === false) {
            continue;
          }

          setMediaUploadById((prev) => ({
            ...prev,
            [item.id]: { status: 'uploading' },
          }));

          try {
            const compressed = await compressPhotoForSharing(item.uri);
            await uploadSharedMedia(token, {
              mediaId: item.id,
              variant: 'thumb',
              bytes: compressed.thumb,
              mime: compressed.mime,
              placeId: item.placePinId,
            });
            const origUpload = await uploadSharedMedia(token, {
              mediaId: item.id,
              variant: 'original',
              bytes: compressed.original,
              mime: compressed.mime,
              placeId: item.placePinId,
            });

            latestMediaBytes = origUpload.tripMediaBytes;
            newlyUploadedIds.add(item.id);
            sharingDispatch({
              type: 'MARK_MEDIA_UPLOADED',
              localTripId,
              mediaIds: [item.id],
              mediaBytes: origUpload.tripMediaBytes,
            });
            setMediaUploadById((prev) => {
              if (!(item.id in prev)) return prev;
              const next = { ...prev };
              delete next[item.id];
              return next;
            });
          } catch (err: unknown) {
            if (err instanceof AndiaApiError && err.status === 404) {
              throw err;
            }
            if (err instanceof AndiaApiError && err.status === 409) {
              // Server enforces the 4-photo-per-stop cap across concurrent collaborators.
              rejectedMediaIds.add(item.id);
              tripDispatch({ type: 'REMOVE_REJECTED_MEDIA', id: item.id });
              setMediaUploadById((prev) => {
                if (!(item.id in prev)) return prev;
                const next = { ...prev };
                delete next[item.id];
                return next;
              });
              setPlaceMediaErrorById((prev) => ({
                ...prev,
                [item.placePinId]: err.message,
              }));
              continue;
            }
            const nonRetryable =
              err instanceof AndiaApiError &&
              (err.status === 413 || err.status === 415 || err.status === 507);
            const message =
              err instanceof Error ? err.message : 'Unable to upload photo right now.';
            setMediaUploadById((prev) => ({
              ...prev,
              [item.id]: {
                status: 'error',
                error: message,
                retryable: !nonRetryable,
              },
            }));
          }
        }

        if (newlyUploadedIds.size > 0) {
          currentRecord = {
            ...currentRecord,
            uploadedMediaIds: [
              ...new Set([...(currentRecord.uploadedMediaIds ?? []), ...newlyUploadedIds]),
            ],
            ...(latestMediaBytes !== undefined ? { mediaBytes: latestMediaBytes } : {}),
          };
        }

        // 1) Push pending local mutations (only sending media metadata for uploaded or deleted items).
        const rawPending = [...(currentRecord.pendingChanges ?? [])];
        const uploadedSet = new Set(currentRecord.uploadedMediaIds ?? []);
        const pendingToPush: PendingSyncChange[] = [];
        const skippedRejected: PendingSyncChange[] = [];
        const mediaIdSet = new Set(tripStateRef.current.media.map((m) => m.id));

        for (const entry of rawPending) {
          if (entry.kind === 'media' && rejectedMediaIds.has(entry.id)) {
            skippedRejected.push(entry);
            continue;
          }
          if (
            entry.kind === 'media' &&
            !entry.deleted &&
            mediaIdSet.has(entry.id) &&
            !uploadedSet.has(entry.id)
          ) {
            const mediaItem = tripStateRef.current.media.find((m) => m.id === entry.id);
            if (mediaItem && !isSharedMediaUri(mediaItem.uri) && !mediaItem.unavailable) {
              continue;
            }
          }
          pendingToPush.push(entry);
        }

        if (skippedRejected.length > 0) {
          sharingDispatch({
            type: 'ACK_SYNC_PUSH',
            localTripId,
            pushed: skippedRejected,
            rev: cursor,
            mediaBytes: latestMediaBytes,
          });
        }

        if (pendingToPush.length > 0) {
          const payloadChanges = buildPushBatchFromPending(
            currentRecord,
            tripStateRef.current,
            pendingToPush,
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
              pushed: pendingToPush,
              rev: pushResult.rev,
              mediaBytes: pushResult.mediaBytes,
            });

            const ackedSeqByKey = new Map<string, number>();
            for (const entry of pendingToPush) {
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
              pushed: pendingToPush,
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
            if (mergeAction.mediaUpserts && mergeAction.mediaUpserts.length > 0) {
              sharingDispatch({
                type: 'MARK_MEDIA_UPLOADED',
                localTripId,
                mediaIds: mergeAction.mediaUpserts.map((item) => item.id),
                mediaBytes: pullResult.mediaBytes,
              });
            }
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

  const resolveSharedMediaFile = useCallback(
    async (
      localTripId: string,
      mediaId: string,
      variant: 'thumb' | 'original',
      itemHint?: { placePinId: string; uri?: string; thumbUri?: string },
    ): Promise<string | null> => {
      const item = tripStateRef.current.media.find((entry) => entry.id === mediaId) ?? itemHint;
      if (!item) return null;

      if (variant === 'thumb' && item.thumbUri && !isSharedMediaUri(item.thumbUri)) {
        return item.thumbUri;
      }
      if (variant === 'original' && item.uri && !isSharedMediaUri(item.uri)) {
        return item.uri;
      }

      const record = sharingStateRef.current.byLocalTripId[localTripId];
      const token = getActiveBearerToken(record);
      if (
        !record ||
        !token ||
        record.linkRevoked ||
        !isAndiaApiConfigured() ||
        !isOnlineRef.current
      ) {
        return null;
      }

      const downloadKey = `${localTripId}:${mediaId}:${variant}`;
      const existingPromise = inFlightDownloadsRef.current.get(downloadKey);
      if (existingPromise) return existingPromise;

      const task = (async () => {
        try {
          const signed = await urlCacheRef.current.resolve(
            record.sharedTripId,
            mediaId,
            token,
            (tok, ids) => fetchSharedMediaUrls(tok, ids),
          );
          if (!signed) return null;

          const targetUrl =
            variant === 'thumb'
              ? (signed.thumbUrl ?? signed.originalUrl)
              : (signed.originalUrl ?? signed.thumbUrl);
          if (!targetUrl) return null;

          let response = await fetch(targetUrl);
          if (response.status === 403) {
            // Renew signed URL once if it expired right before download.
            urlCacheRef.current.invalidate(record.sharedTripId, mediaId);
            const renewed = await urlCacheRef.current.resolve(
              record.sharedTripId,
              mediaId,
              token,
              (tok, ids) => fetchSharedMediaUrls(tok, ids),
            );
            const renewedUrl =
              variant === 'thumb'
                ? (renewed?.thumbUrl ?? renewed?.originalUrl)
                : (renewed?.originalUrl ?? renewed?.thumbUrl);
            if (!renewedUrl) return null;
            response = await fetch(renewedUrl);
          }

          if (!response.ok) return null;
          const bytes = new Uint8Array(await response.arrayBuffer());
          const mime = response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg';
          const suffix = variant === 'thumb' ? '_thumb.jpg' : '.jpg';
          const relativePath = buildRelativeMediaPath(
            localTripId,
            item.placePinId,
            `${sanitizePathSegment(mediaId, 'media')}${suffix}`,
          );
          const storedUri = await saveBytesToManagedMedia(bytes, relativePath, mime);

          tripDispatch({
            type: 'CACHE_SHARED_MEDIA',
            id: mediaId,
            ...(variant === 'thumb' ? { thumbUri: storedUri } : { uri: storedUri }),
          });
          return storedUri;
        } catch {
          return null;
        } finally {
          inFlightDownloadsRef.current.delete(downloadKey);
        }
      })();

      inFlightDownloadsRef.current.set(downloadKey, task);
      return task;
    },
    [tripDispatch],
  );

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

  const retryMediaUpload = useCallback((localTripId: string, mediaId: string) => {
    setMediaUploadById((prev) => {
      if (!(mediaId in prev)) return prev;
      const next = { ...prev };
      delete next[mediaId];
      return next;
    });
    void runSyncRef.current(localTripId);
  }, []);

  const dismissPlaceMediaError = useCallback((placeId: string) => {
    setPlaceMediaErrorById((prev) => {
      if (!(placeId in prev)) return prev;
      const next = { ...prev };
      delete next[placeId];
      return next;
    });
  }, []);

  const contextValue = useMemo<SyncContextValue>(
    () => ({
      syncingByTrip,
      lastSyncedAtByTrip,
      errorByTrip,
      mediaUploadById,
      placeMediaErrorById,
      isOnline,
      syncNow,
      retryMediaUpload,
      dismissPlaceMediaError,
      resolveSharedMediaFile,
    }),
    [
      dismissPlaceMediaError,
      errorByTrip,
      isOnline,
      lastSyncedAtByTrip,
      mediaUploadById,
      placeMediaErrorById,
      resolveSharedMediaFile,
      retryMediaUpload,
      syncNow,
      syncingByTrip,
    ],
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

export function useSyncActions() {
  const {
    mediaUploadById,
    placeMediaErrorById,
    retryMediaUpload,
    dismissPlaceMediaError,
    resolveSharedMediaFile,
  } = useContext(SyncContext);
  return {
    mediaUploadById,
    placeMediaErrorById,
    retryMediaUpload,
    dismissPlaceMediaError,
    resolveSharedMediaFile,
  };
}

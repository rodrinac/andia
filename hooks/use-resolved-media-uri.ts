import { useEffect, useState } from 'react';

import { loadManagedMediaBlob, resolveDisplayMediaUriSync } from '@/utils/media-file-system';
import { isIdbMediaUri } from '@/utils/media-storage';

export type ResolvedMediaUriStatus = 'ready' | 'loading' | 'unavailable';

export type ResolvedMediaUriResult = {
  uri: string | null;
  status: ResolvedMediaUriStatus;
};

type AsyncMediaState =
  | { sourceUri: string; status: 'ready'; objectUrl: string }
  | { sourceUri: string; status: 'unavailable' };

/**
 * Resolves a persisted `MediaItem.uri` into a displayable URI:
 * - On native, relative `media/...` paths resolve synchronously under `Paths.document`.
 * - On web, `idb://media/...` URIs load asynchronously from IndexedDB into an object URL
 *   that is revoked on unmount or URI change.
 */
export function useResolvedMediaUri(sourceUri: string, disabled = false): ResolvedMediaUriResult {
  const isAsyncIdb = !disabled && isIdbMediaUri(sourceUri);
  const [asyncState, setAsyncState] = useState<AsyncMediaState | null>(null);

  useEffect(() => {
    if (!isAsyncIdb) return;

    let cancelled = false;
    let createdObjectUrl: string | null = null;

    loadManagedMediaBlob(sourceUri)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          setAsyncState({ sourceUri, status: 'unavailable' });
          return;
        }
        createdObjectUrl = URL.createObjectURL(blob);
        setAsyncState({ sourceUri, status: 'ready', objectUrl: createdObjectUrl });
      })
      .catch(() => {
        if (!cancelled) {
          setAsyncState({ sourceUri, status: 'unavailable' });
        }
      });

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [isAsyncIdb, sourceUri]);

  if (disabled) {
    return { uri: null, status: 'unavailable' };
  }

  if (!isAsyncIdb) {
    const resolved = resolveDisplayMediaUriSync(sourceUri);
    return resolved ? { uri: resolved, status: 'ready' } : { uri: null, status: 'unavailable' };
  }

  if (!asyncState || asyncState.sourceUri !== sourceUri) {
    return { uri: null, status: 'loading' };
  }

  if (asyncState.status === 'ready') {
    return { uri: asyncState.objectUrl, status: 'ready' };
  }

  return { uri: null, status: 'unavailable' };
}

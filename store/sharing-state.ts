export const SHARING_STORAGE_KEY = 'andia_sharing_data';
export const SHARE_LINK_BASE_URL = 'https://andia.expo.app/t';
export const MAX_DISPLAY_NAME_LENGTH = 80;

export type SharedTripRole = 'owner' | 'editor' | 'viewer';

export type SyncEntityKind = 'trip' | 'place' | 'media';

export type PendingSyncChange = {
  kind: SyncEntityKind;
  id: string;
  deleted?: boolean;
  localSeq: number;
};

export type SharedTripLinkRecord = {
  localTripId: string;
  sharedTripId: string;
  remoteTripEntityId?: string;
  role: SharedTripRole;
  shareToken: string | null;
  ownerToken?: string;
  lastRev: number;
  mediaBytes?: number;
  sharedAt: string;
  pendingChanges?: PendingSyncChange[];
  nextLocalSeq?: number;
  linkRevoked?: boolean;
  uploadedMediaIds?: string[];
};

export type SharingState = {
  displayName: string;
  byLocalTripId: Record<string, SharedTripLinkRecord>;
};

export type SharingAction =
  | { type: 'LOAD_SHARING'; state: SharingState }
  | { type: 'SET_DISPLAY_NAME'; displayName: string }
  | { type: 'SET_TRIP_SHARING'; record: SharedTripLinkRecord }
  | { type: 'UPDATE_SHARE_TOKEN'; localTripId: string; shareToken: string }
  | { type: 'REVOKE_SHARE_LINK'; localTripId: string }
  | { type: 'REMOVE_TRIP_SHARING'; localTripId: string }
  | { type: 'CLEAR_ALL_SHARING' }
  | {
      type: 'ENQUEUE_SYNC_CHANGES';
      localTripId: string;
      changes: Array<{ kind: SyncEntityKind; id: string; deleted?: boolean }>;
    }
  | {
      type: 'ACK_SYNC_PUSH';
      localTripId: string;
      pushed: PendingSyncChange[];
      rev: number;
      mediaBytes?: number;
    }
  | {
      type: 'UPDATE_SYNC_CURSOR';
      localTripId: string;
      rev: number;
      mediaBytes?: number;
    }
  | { type: 'MARK_LINK_REVOKED'; localTripId: string }
  | {
      type: 'MARK_MEDIA_UPLOADED';
      localTripId: string;
      mediaIds: string[];
      mediaBytes?: number;
    }
  | {
      type: 'REMOVE_UPLOADED_MEDIA_ID';
      localTripId: string;
      mediaId: string;
      mediaBytes?: number;
    };

export const initialSharingState: SharingState = {
  displayName: '',
  byLocalTripId: {},
};

const VALID_ROLES = new Set<SharedTripRole>(['owner', 'editor', 'viewer']);
const VALID_KINDS = new Set<SyncEntityKind>(['trip', 'place', 'media']);

function isValidToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(value);
}

export function normalizeDisplayName(value: string): string {
  return value.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
}

function pendingKey(kind: SyncEntityKind, id: string): string {
  return `${kind}:${id}`;
}

export function sharingReducer(state: SharingState, action: SharingAction): SharingState {
  switch (action.type) {
    case 'LOAD_SHARING':
      return action.state;
    case 'SET_DISPLAY_NAME':
      return {
        ...state,
        displayName: normalizeDisplayName(action.displayName),
      };
    case 'SET_TRIP_SHARING':
      return {
        ...state,
        byLocalTripId: {
          ...state.byLocalTripId,
          [action.record.localTripId]: {
            ...action.record,
            linkRevoked: false,
          },
        },
      };
    case 'UPDATE_SHARE_TOKEN': {
      const existing = state.byLocalTripId[action.localTripId];
      if (!existing) return state;
      return {
        ...state,
        byLocalTripId: {
          ...state.byLocalTripId,
          [action.localTripId]: {
            ...existing,
            shareToken: action.shareToken,
            linkRevoked: false,
          },
        },
      };
    }
    case 'REVOKE_SHARE_LINK': {
      const existing = state.byLocalTripId[action.localTripId];
      if (!existing) return state;
      return {
        ...state,
        byLocalTripId: {
          ...state.byLocalTripId,
          [action.localTripId]: {
            ...existing,
            shareToken: null,
          },
        },
      };
    }
    case 'REMOVE_TRIP_SHARING': {
      if (!(action.localTripId in state.byLocalTripId)) return state;
      const next = { ...state.byLocalTripId };
      delete next[action.localTripId];
      return {
        ...state,
        byLocalTripId: next,
      };
    }
    case 'CLEAR_ALL_SHARING':
      return {
        ...state,
        byLocalTripId: {},
      };
    case 'ENQUEUE_SYNC_CHANGES': {
      const existing = state.byLocalTripId[action.localTripId];
      if (!existing || action.changes.length === 0) return state;

      let nextSeq = existing.nextLocalSeq ?? 1;
      const byKey = new Map<string, PendingSyncChange>();
      for (const item of existing.pendingChanges ?? []) {
        byKey.set(pendingKey(item.kind, item.id), item);
      }
      for (const change of action.changes) {
        const key = pendingKey(change.kind, change.id);
        byKey.set(key, {
          kind: change.kind,
          id: change.id,
          ...(change.deleted ? { deleted: true } : {}),
          localSeq: nextSeq,
        });
        nextSeq += 1;
      }

      return {
        ...state,
        byLocalTripId: {
          ...state.byLocalTripId,
          [action.localTripId]: {
            ...existing,
            pendingChanges: [...byKey.values()],
            nextLocalSeq: nextSeq,
          },
        },
      };
    }
    case 'ACK_SYNC_PUSH': {
      const existing = state.byLocalTripId[action.localTripId];
      if (!existing) return state;

      const ackedSeqByKey = new Map<string, number>();
      for (const item of action.pushed) {
        const key = pendingKey(item.kind, item.id);
        const prev = ackedSeqByKey.get(key) ?? -1;
        if (item.localSeq > prev) {
          ackedSeqByKey.set(key, item.localSeq);
        }
      }

      const remaining = (existing.pendingChanges ?? []).filter((entry) => {
        const ackedSeq = ackedSeqByKey.get(pendingKey(entry.kind, entry.id));
        return ackedSeq === undefined || entry.localSeq > ackedSeq;
      });

      return {
        ...state,
        byLocalTripId: {
          ...state.byLocalTripId,
          [action.localTripId]: {
            ...existing,
            pendingChanges: remaining,
            lastRev: Math.max(existing.lastRev, action.rev),
            ...(action.mediaBytes !== undefined ? { mediaBytes: action.mediaBytes } : {}),
            linkRevoked: false,
          },
        },
      };
    }
    case 'UPDATE_SYNC_CURSOR': {
      const existing = state.byLocalTripId[action.localTripId];
      if (!existing) return state;
      const nextRev = Math.max(existing.lastRev, action.rev);
      const nextMediaBytes = action.mediaBytes ?? existing.mediaBytes;
      if (
        nextRev === existing.lastRev &&
        nextMediaBytes === existing.mediaBytes &&
        !existing.linkRevoked
      ) {
        return state;
      }
      return {
        ...state,
        byLocalTripId: {
          ...state.byLocalTripId,
          [action.localTripId]: {
            ...existing,
            lastRev: nextRev,
            ...(nextMediaBytes !== undefined ? { mediaBytes: nextMediaBytes } : {}),
            linkRevoked: false,
          },
        },
      };
    }
    case 'MARK_LINK_REVOKED': {
      const existing = state.byLocalTripId[action.localTripId];
      if (!existing || existing.linkRevoked) return state;
      return {
        ...state,
        byLocalTripId: {
          ...state.byLocalTripId,
          [action.localTripId]: {
            ...existing,
            linkRevoked: true,
          },
        },
      };
    }
    case 'MARK_MEDIA_UPLOADED': {
      const existing = state.byLocalTripId[action.localTripId];
      if (!existing || action.mediaIds.length === 0) return state;
      const merged = new Set(existing.uploadedMediaIds ?? []);
      const prevSize = merged.size;
      for (const id of action.mediaIds) {
        if (id.trim().length > 0) merged.add(id);
      }
      const nextMediaBytes = action.mediaBytes ?? existing.mediaBytes;
      if (merged.size === prevSize && nextMediaBytes === existing.mediaBytes) {
        return state;
      }
      return {
        ...state,
        byLocalTripId: {
          ...state.byLocalTripId,
          [action.localTripId]: {
            ...existing,
            uploadedMediaIds: [...merged],
            ...(nextMediaBytes !== undefined ? { mediaBytes: nextMediaBytes } : {}),
          },
        },
      };
    }
    case 'REMOVE_UPLOADED_MEDIA_ID': {
      const existing = state.byLocalTripId[action.localTripId];
      if (!existing) return state;
      const filtered = (existing.uploadedMediaIds ?? []).filter((id) => id !== action.mediaId);
      const nextMediaBytes = action.mediaBytes ?? existing.mediaBytes;
      if (
        filtered.length === (existing.uploadedMediaIds?.length ?? 0) &&
        nextMediaBytes === existing.mediaBytes
      ) {
        return state;
      }
      return {
        ...state,
        byLocalTripId: {
          ...state.byLocalTripId,
          [action.localTripId]: {
            ...existing,
            uploadedMediaIds: filtered,
            ...(nextMediaBytes !== undefined ? { mediaBytes: nextMediaBytes } : {}),
          },
        },
      };
    }
    default:
      return state;
  }
}

function normalizePendingChanges(raw: unknown): PendingSyncChange[] {
  if (!Array.isArray(raw)) return [];
  const out: PendingSyncChange[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    if (typeof obj.kind !== 'string' || !VALID_KINDS.has(obj.kind as SyncEntityKind)) continue;
    if (typeof obj.id !== 'string' || obj.id.trim().length === 0) continue;
    if (
      typeof obj.localSeq !== 'number' ||
      !Number.isSafeInteger(obj.localSeq) ||
      obj.localSeq < 1
    ) {
      continue;
    }
    out.push({
      kind: obj.kind as SyncEntityKind,
      id: obj.id,
      ...(obj.deleted === true ? { deleted: true } : {}),
      localSeq: obj.localSeq,
    });
  }
  return out;
}

function normalizeRecord(key: string, raw: unknown): SharedTripLinkRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const localTripId = typeof record.localTripId === 'string' ? record.localTripId.trim() : '';
  const sharedTripId = typeof record.sharedTripId === 'string' ? record.sharedTripId.trim() : '';
  const role = record.role;
  const shareToken = record.shareToken;
  const ownerToken = record.ownerToken;
  const lastRev = record.lastRev;
  const sharedAt = typeof record.sharedAt === 'string' ? record.sharedAt : '';

  if (!localTripId || localTripId !== key || !sharedTripId || !sharedAt) return null;
  if (typeof role !== 'string' || !VALID_ROLES.has(role as SharedTripRole)) return null;
  if (shareToken !== null && !isValidToken(shareToken)) return null;
  if (ownerToken !== undefined && !isValidToken(ownerToken)) return null;
  if (typeof lastRev !== 'number' || !Number.isSafeInteger(lastRev) || lastRev < 0) return null;

  const remoteTripEntityId =
    typeof record.remoteTripEntityId === 'string' && record.remoteTripEntityId.trim().length > 0
      ? record.remoteTripEntityId.trim()
      : undefined;
  const mediaBytes =
    typeof record.mediaBytes === 'number' &&
    Number.isSafeInteger(record.mediaBytes) &&
    record.mediaBytes >= 0
      ? record.mediaBytes
      : undefined;
  const pendingChanges = normalizePendingChanges(record.pendingChanges);
  const maxPendingSeq = pendingChanges.reduce((max, entry) => Math.max(max, entry.localSeq), 0);
  const nextLocalSeq =
    typeof record.nextLocalSeq === 'number' &&
    Number.isSafeInteger(record.nextLocalSeq) &&
    record.nextLocalSeq > maxPendingSeq
      ? record.nextLocalSeq
      : maxPendingSeq + 1;
  const linkRevoked = record.linkRevoked === true;
  const uploadedMediaIds = Array.isArray(record.uploadedMediaIds)
    ? [
        ...new Set(
          record.uploadedMediaIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
          ),
        ),
      ]
    : [];

  return {
    localTripId,
    sharedTripId,
    ...(remoteTripEntityId !== undefined ? { remoteTripEntityId } : {}),
    role: role as SharedTripRole,
    shareToken,
    ...(ownerToken !== undefined ? { ownerToken } : {}),
    lastRev,
    ...(mediaBytes !== undefined ? { mediaBytes } : {}),
    sharedAt,
    ...(pendingChanges.length > 0 ? { pendingChanges } : {}),
    ...(nextLocalSeq > 1 ? { nextLocalSeq } : {}),
    ...(linkRevoked ? { linkRevoked: true } : {}),
    ...(uploadedMediaIds.length > 0 ? { uploadedMediaIds } : {}),
  };
}

export function normalizeLoadedSharingState(raw: unknown): SharingState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const parsed = raw as Record<string, unknown>;
  const displayName =
    typeof parsed.displayName === 'string' ? normalizeDisplayName(parsed.displayName) : '';
  const rawMap = parsed.byLocalTripId;
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
    return { displayName, byLocalTripId: {} };
  }

  const byLocalTripId: Record<string, SharedTripLinkRecord> = {};
  for (const [key, value] of Object.entries(rawMap as Record<string, unknown>)) {
    const normalized = normalizeRecord(key, value);
    if (normalized) {
      byLocalTripId[key] = normalized;
    }
  }

  return { displayName, byLocalTripId };
}

export function buildShareLink(shareToken: string): string {
  return `${SHARE_LINK_BASE_URL}/${encodeURIComponent(shareToken)}`;
}

export function findLocalTripIdBySharedTripId(
  state: SharingState,
  sharedTripId: string,
): string | null {
  for (const record of Object.values(state.byLocalTripId)) {
    if (record.sharedTripId === sharedTripId) {
      return record.localTripId;
    }
  }
  return null;
}

export function getActiveBearerToken(record: SharedTripLinkRecord | undefined): string | null {
  if (!record) return null;
  return record.ownerToken ?? record.shareToken ?? null;
}

export function isTripShared(state: SharingState, localTripId: string | null | undefined): boolean {
  if (!localTripId) return false;
  return Boolean(state.byLocalTripId[localTripId]);
}

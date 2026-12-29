export const SHARING_STORAGE_KEY = 'andia_sharing_data';
export const SHARE_LINK_BASE_URL = 'https://andia.expo.app/t';
export const MAX_DISPLAY_NAME_LENGTH = 80;

export type SharedTripRole = 'owner' | 'editor' | 'viewer';

export type SharedTripLinkRecord = {
  localTripId: string;
  sharedTripId: string;
  role: SharedTripRole;
  shareToken: string | null;
  ownerToken?: string;
  lastRev: number;
  sharedAt: string;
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
  | { type: 'CLEAR_ALL_SHARING' };

export const initialSharingState: SharingState = {
  displayName: '',
  byLocalTripId: {},
};

const VALID_ROLES = new Set<SharedTripRole>(['owner', 'editor', 'viewer']);

function isValidToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(value);
}

export function normalizeDisplayName(value: string): string {
  return value.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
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
          [action.record.localTripId]: action.record,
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
    default:
      return state;
  }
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

  return {
    localTripId,
    sharedTripId,
    role: role as SharedTripRole,
    shareToken,
    ...(ownerToken !== undefined ? { ownerToken } : {}),
    lastRev,
    sharedAt,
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

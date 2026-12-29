import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildShareLink,
  findLocalTripIdBySharedTripId,
  getActiveBearerToken,
  initialSharingState,
  isTripShared,
  normalizeLoadedSharingState,
  sharingReducer,
  type SharedTripLinkRecord,
} from './sharing-state.ts';

const OWNER_TOKEN = 'ownerToken1234567890AB';
const SHARE_TOKEN = 'shareToken1234567890CD';
const NEW_SHARE_TOKEN = 'newShareToken1234567EF';

function makeOwnerRecord(overrides: Partial<SharedTripLinkRecord> = {}): SharedTripLinkRecord {
  return {
    localTripId: 'trip-1',
    sharedTripId: 'trp_abc',
    role: 'owner',
    shareToken: SHARE_TOKEN,
    ownerToken: OWNER_TOKEN,
    lastRev: 1,
    sharedAt: '2026-12-29T21:00:00.000Z',
    ...overrides,
  };
}

describe('sharing-state', () => {
  it('manages display name and trip sharing records through sharingReducer', () => {
    let state = sharingReducer(initialSharingState, {
      type: 'SET_DISPLAY_NAME',
      displayName: '  Drigo  ',
    });
    assert.equal(state.displayName, 'Drigo');
    assert.equal(isTripShared(state, 'trip-1'), false);

    state = sharingReducer(state, {
      type: 'SET_TRIP_SHARING',
      record: makeOwnerRecord(),
    });
    assert.equal(isTripShared(state, 'trip-1'), true);
    assert.equal(findLocalTripIdBySharedTripId(state, 'trp_abc'), 'trip-1');
    assert.equal(getActiveBearerToken(state.byLocalTripId['trip-1']), OWNER_TOKEN);

    state = sharingReducer(state, {
      type: 'UPDATE_SHARE_TOKEN',
      localTripId: 'trip-1',
      shareToken: NEW_SHARE_TOKEN,
    });
    assert.equal(state.byLocalTripId['trip-1']?.shareToken, NEW_SHARE_TOKEN);

    state = sharingReducer(state, {
      type: 'REVOKE_SHARE_LINK',
      localTripId: 'trip-1',
    });
    assert.equal(state.byLocalTripId['trip-1']?.shareToken, null);
    assert.equal(getActiveBearerToken(state.byLocalTripId['trip-1']), OWNER_TOKEN);

    state = sharingReducer(state, {
      type: 'REMOVE_TRIP_SHARING',
      localTripId: 'trip-1',
    });
    assert.equal(isTripShared(state, 'trip-1'), false);
    assert.equal(findLocalTripIdBySharedTripId(state, 'trp_abc'), null);

    state = sharingReducer(state, {
      type: 'SET_TRIP_SHARING',
      record: makeOwnerRecord({ localTripId: 'trip-2', sharedTripId: 'trp_2' }),
    });
    state = sharingReducer(state, { type: 'CLEAR_ALL_SHARING' });
    assert.deepEqual(state.byLocalTripId, {});
    assert.equal(state.displayName, 'Drigo');
  });

  it('prefers ownerToken when present and returns shareToken for collaborators', () => {
    const editorRecord = makeOwnerRecord({ role: 'editor', ownerToken: undefined });
    assert.equal(getActiveBearerToken(editorRecord), SHARE_TOKEN);
    assert.equal(getActiveBearerToken({ ...editorRecord, shareToken: null }), null);
    assert.equal(getActiveBearerToken(undefined), null);
  });

  it('validates and strips corrupt entries in normalizeLoadedSharingState', () => {
    assert.equal(normalizeLoadedSharingState(null), null);
    assert.equal(normalizeLoadedSharingState('bad'), null);

    const normalized = normalizeLoadedSharingState({
      displayName: '  Ana  ',
      byLocalTripId: {
        'trip-1': makeOwnerRecord(),
        'bad-key': {
          localTripId: 'other',
          sharedTripId: 'trp_x',
          role: 'owner',
          shareToken: SHARE_TOKEN,
          lastRev: 1,
          sharedAt: 'now',
        },
        'bad-token': makeOwnerRecord({ localTripId: 'bad-token', shareToken: 'short' }),
        'bad-role': makeOwnerRecord({ localTripId: 'bad-role', role: 'admin' as 'owner' }),
      },
    });
    assert.ok(normalized);
    assert.equal(normalized.displayName, 'Ana');
    assert.deepEqual(Object.keys(normalized.byLocalTripId), ['trip-1']);
  });

  it('builds canonical share links', () => {
    assert.equal(buildShareLink(SHARE_TOKEN), `https://andia.expo.app/t/${SHARE_TOKEN}`);
  });
});

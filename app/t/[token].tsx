import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, Latte } from '@/constants/theme';
import { MAX_DISPLAY_NAME_LENGTH } from '@/store/sharing-state';
import { findLocalTripIdBySharedTripId, useSharingStore } from '@/store/sharing-store';
import { generateId, useTripStore } from '@/store/trip-store';
import { AndiaApiError, isAndiaApiConfigured } from '@/utils/andia-api';
import {
  fetchSharedTripSnapshot,
  isValidShareToken,
  parseSharedTripPreview,
  type SharedTripPreview,
} from '@/utils/shared-trip-api';
import { formatTripRange, isIsoDate } from '@/utils/trip-dates';

type LoadState = 'loading' | 'ready' | 'invalid' | 'unavailable' | 'error';

function normalizeRouteToken(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' ? value.trim() : '';
}

export default function JoinSharedTripScreen() {
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state: tripState, dispatch: tripDispatch, loaded: tripLoaded } = useTripStore();
  const {
    state: sharingState,
    dispatch: sharingDispatch,
    loaded: sharingLoaded,
  } = useSharingStore();

  const [capturedToken] = useState(() => normalizeRouteToken(params.token));
  const [status, setStatus] = useState<LoadState>(() => {
    if (!capturedToken || !isValidShareToken(capturedToken)) return 'invalid';
    if (!isAndiaApiConfigured()) return 'unavailable';
    return 'loading';
  });
  const [preview, setPreview] = useState<SharedTripPreview | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  // Immediately scrub the share token from the browser URL/history so it cannot
  // leak through navigation history or third-party Referer headers.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (!capturedToken) return;
    const encodedToken = encodeURIComponent(capturedToken);
    if (
      window.location.pathname.includes(capturedToken) ||
      window.location.pathname.includes(encodedToken)
    ) {
      window.history.replaceState(window.history.state, '', '/t/invite');
    }
  }, [capturedToken]);

  useEffect(() => {
    if (!capturedToken || !isValidShareToken(capturedToken) || !isAndiaApiConfigured()) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    fetchSharedTripSnapshot(capturedToken, { signal: controller.signal })
      .then((snapshot) => {
        if (!active) return;
        const parsed = parseSharedTripPreview(snapshot);
        if (!parsed) {
          setStatus('invalid');
          return;
        }
        setPreview(parsed);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted) return;
        if (err instanceof AndiaApiError && (err.status === 404 || err.status === 401)) {
          setStatus('invalid');
          return;
        }
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load this shared trip right now.',
        );
        setStatus('error');
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [capturedToken, retryCount]);

  const existingLocalTripId = preview
    ? findLocalTripIdBySharedTripId(sharingState, preview.tripId)
    : null;
  const alreadyJoined =
    existingLocalTripId !== null && tripState.trips.some((trip) => trip.id === existingLocalTripId);
  const existingRecord = existingLocalTripId
    ? sharingState.byLocalTripId[existingLocalTripId]
    : undefined;
  const displayName = nameDraft ?? sharingState.displayName;

  function handleRetry() {
    setErrorMessage(null);
    setStatus('loading');
    setRetryCount((count) => count + 1);
  }

  function handleGoHome() {
    if (router.canDismiss()) {
      router.dismissTo('/');
    } else {
      router.replace('/');
    }
  }

  function handleJoin() {
    if (!preview || !capturedToken) return;

    if (alreadyJoined && existingLocalTripId) {
      sharingDispatch({
        type: 'SET_TRIP_SHARING',
        record: {
          localTripId: existingLocalTripId,
          sharedTripId: preview.tripId,
          remoteTripEntityId: existingRecord?.remoteTripEntityId ?? preview.trip.id,
          role: existingRecord?.role === 'owner' ? 'owner' : preview.role,
          shareToken: capturedToken,
          ...(existingRecord?.ownerToken ? { ownerToken: existingRecord.ownerToken } : {}),
          lastRev: preview.rev,
          sharedAt: existingRecord?.sharedAt ?? new Date().toISOString(),
          uploadedMediaIds: [
            ...new Set([
              ...(existingRecord?.uploadedMediaIds ?? []),
              ...preview.media.map((item) => item.id),
            ]),
          ],
        },
      });
      tripDispatch({ type: 'SET_ACTIVE_TRIP', tripId: existingLocalTripId });
      handleGoHome();
      return;
    }

    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setNameError('Please enter your display name to join this trip.');
      return;
    }
    setNameError(null);

    const hasIdCollision = tripState.trips.some((trip) => trip.id === preview.trip.id);
    const localTripId = hasIdCollision ? generateId() : preview.trip.id;
    const finalTrip = hasIdCollision ? { ...preview.trip, id: localTripId } : preview.trip;
    const finalPlaces = hasIdCollision
      ? preview.places.map((place) => ({ ...place, tripId: localTripId }))
      : preview.places;
    const finalMedia = hasIdCollision
      ? preview.media.map((item) => ({
          ...item,
          uri: item.uri.replace(preview.trip.id, localTripId),
        }))
      : preview.media;

    sharingDispatch({ type: 'SET_DISPLAY_NAME', displayName: trimmedName });
    sharingDispatch({
      type: 'SET_TRIP_SHARING',
      record: {
        localTripId,
        sharedTripId: preview.tripId,
        remoteTripEntityId: preview.trip.id,
        role: preview.role,
        shareToken: capturedToken,
        lastRev: preview.rev,
        sharedAt: new Date().toISOString(),
        uploadedMediaIds: finalMedia.map((item) => item.id),
      },
    });
    tripDispatch({
      type: 'IMPORT_SHARED_TRIP',
      trip: finalTrip,
      places: finalPlaces,
      media: finalMedia,
    });
    handleGoHome();
  }

  const showLoading =
    status === 'loading' || (status === 'ready' && (!tripLoaded || !sharingLoaded));
  const formattedDates =
    preview && isIsoDate(preview.trip.startDate) && isIsoDate(preview.trip.endDate)
      ? formatTripRange(preview.trip.startDate, preview.trip.endDate)
      : preview
        ? `${preview.trip.startDate} – ${preview.trip.endDate}`
        : '';

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: Math.max(insets.top, 24) }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Head>
        <title>Join shared trip — Andia</title>
        <meta name="referrer" content="no-referrer" />
        <meta name="robots" content="noindex, nofollow" />
      </Head>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.brandRow}>
          <View style={styles.brandMark}>
            <Text style={styles.brandMarkText}>A</Text>
          </View>
          <Text style={styles.brandLabel}>Andia Shared Trip</Text>
        </View>

        {showLoading ? (
          <View testID="shared-link-loading" style={styles.card}>
            <ActivityIndicator size="large" color={Latte.mauve} />
            <Text style={styles.cardTitle}>Loading trip invite…</Text>
            <Text style={styles.cardBody}>Fetching the latest itinerary details securely.</Text>
          </View>
        ) : status === 'invalid' ? (
          <View testID="shared-link-invalid" style={styles.card}>
            <View style={[styles.iconBadge, styles.invalidBadge]}>
              <MaterialIcons name="link-off" size={28} color={Latte.red} />
            </View>
            <Text style={styles.cardTitle}>This link is no longer active</Text>
            <Text style={styles.cardBody}>
              The trip owner may have regenerated the link or stopped sharing this trip.
            </Text>
            <Pressable
              testID="shared-link-go-home"
              accessibilityRole="button"
              accessibilityLabel="Open Andia"
              onPress={handleGoHome}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryButtonText}>Open Andia</Text>
            </Pressable>
          </View>
        ) : status === 'unavailable' ? (
          <View testID="shared-link-unavailable" style={styles.card}>
            <View style={[styles.iconBadge, styles.warnBadge]}>
              <MaterialIcons name="cloud-off" size={28} color={Latte.peach} />
            </View>
            <Text style={styles.cardTitle}>Trip sharing is unavailable</Text>
            <Text style={styles.cardBody}>
              This build is not connected to the Andia sharing service.
            </Text>
            <Pressable
              testID="shared-link-go-home"
              accessibilityRole="button"
              accessibilityLabel="Open Andia"
              onPress={handleGoHome}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryButtonText}>Open Andia</Text>
            </Pressable>
          </View>
        ) : status === 'error' ? (
          <View testID="shared-link-error" style={styles.card}>
            <View style={[styles.iconBadge, styles.warnBadge]}>
              <MaterialIcons name="error-outline" size={28} color={Latte.red} />
            </View>
            <Text style={styles.cardTitle}>Could not load this invite</Text>
            <Text style={styles.cardBody}>
              {errorMessage ?? 'Check your connection and try again.'}
            </Text>
            <View style={styles.buttonStack}>
              <Pressable
                testID="shared-link-retry"
                accessibilityRole="button"
                accessibilityLabel="Try again"
                onPress={handleRetry}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.primaryButtonText}>Try again</Text>
              </Pressable>
              <Pressable
                testID="shared-link-go-home"
                accessibilityRole="button"
                accessibilityLabel="Open Andia"
                onPress={handleGoHome}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryButtonText}>Open Andia</Text>
              </Pressable>
            </View>
          </View>
        ) : preview ? (
          <View testID="shared-trip-preview" style={styles.card}>
            <View style={styles.previewHeader}>
              <Text style={styles.tripEmoji}>{preview.trip.emoji ?? '🧳'}</Text>
              <View style={styles.previewIdentity}>
                <Text testID="shared-preview-title" style={styles.tripTitle}>
                  {preview.trip.title}
                </Text>
                {preview.trip.destinations.length > 0 ? (
                  <Text style={styles.destinationsText}>
                    {preview.trip.destinations.join(' · ')}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.metaList}>
              <View style={styles.metaRow}>
                <MaterialIcons name="date-range" size={17} color={Latte.mauve} />
                <Text testID="shared-preview-dates" style={styles.metaText}>
                  {formattedDates}
                </Text>
              </View>
              <View style={styles.metaRow}>
                <MaterialIcons name="place" size={17} color={Latte.mauve} />
                <Text testID="shared-preview-counts" style={styles.metaText}>
                  {preview.stopCount} {preview.stopCount === 1 ? 'stop' : 'stops'} ·{' '}
                  {preview.photoCount} {preview.photoCount === 1 ? 'photo' : 'photos'}
                </Text>
              </View>
            </View>

            {alreadyJoined ? (
              <View testID="shared-already-joined" style={styles.alreadyJoinedBox}>
                <MaterialIcons name="check-circle-outline" size={18} color={Latte.green} />
                <Text style={styles.alreadyJoinedText}>This trip is already in your Andia.</Text>
              </View>
            ) : (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Your display name</Text>
                <TextInput
                  testID="collaborator-name-input"
                  value={displayName}
                  onChangeText={(text) => {
                    setNameDraft(text);
                    if (nameError) setNameError(null);
                  }}
                  placeholder="Enter your name"
                  placeholderTextColor={Latte.overlay0}
                  maxLength={MAX_DISPLAY_NAME_LENGTH}
                  autoCapitalize="words"
                  style={styles.input}
                />
                <Text style={styles.fieldHint}>
                  Saved on this device so collaborators know who added stops and photos.
                </Text>
                {nameError ? (
                  <Text testID="collaborator-name-error" style={styles.errorText}>
                    {nameError}
                  </Text>
                ) : null}
              </View>
            )}

            <View style={styles.buttonStack}>
              <Pressable
                testID="join-shared-trip-button"
                accessibilityRole="button"
                accessibilityLabel={alreadyJoined ? 'Open trip' : 'Join trip'}
                onPress={handleJoin}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                <MaterialIcons
                  name={alreadyJoined ? 'arrow-forward' : 'group-add'}
                  size={18}
                  color={Latte.white}
                />
                <Text style={styles.primaryButtonText}>
                  {alreadyJoined ? 'Open trip' : 'Join trip'}
                </Text>
              </Pressable>

              <Pressable
                testID="shared-link-cancel"
                accessibilityRole="button"
                accessibilityLabel="Back to Andia"
                onPress={handleGoHome}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryButtonText}>Back to Andia</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Latte.base,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingBottom: 32,
    gap: 18,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandMark: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Latte.surface0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMarkText: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    fontWeight: '700',
    color: Latte.text,
  },
  brandLabel: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    color: Latte.subtext0,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: Latte.mantle,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Latte.surface0,
    padding: 24,
    gap: 16,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  invalidBadge: {
    backgroundColor: `${Latte.red}1A`,
  },
  warnBadge: {
    backgroundColor: `${Latte.peach}1A`,
  },
  cardTitle: {
    fontFamily: Fonts.serif,
    fontSize: 22,
    fontWeight: '700',
    color: Latte.text,
    textAlign: 'center',
  },
  cardBody: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: Latte.subtext0,
    textAlign: 'center',
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  tripEmoji: {
    fontSize: 34,
  },
  previewIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tripTitle: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    fontWeight: '700',
    color: Latte.text,
  },
  destinationsText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Latte.subtext0,
  },
  metaList: {
    backgroundColor: Latte.base,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Latte.surface0,
    padding: 12,
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '500',
    color: Latte.text,
  },
  alreadyJoinedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: `${Latte.green}16`,
    borderColor: `${Latte.green}44`,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  alreadyJoinedText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '500',
    color: Latte.text,
  },
  field: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
    color: Latte.text,
  },
  input: {
    backgroundColor: Latte.base,
    borderWidth: 1,
    borderColor: Latte.surface1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontFamily: Fonts.sans,
    fontSize: 15,
    color: Latte.text,
  },
  fieldHint: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 16,
    color: Latte.subtext0,
  },
  errorText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
    color: Latte.red,
  },
  buttonStack: {
    gap: 8,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Latte.mauve,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  primaryButtonText: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '600',
    color: Latte.white,
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.surface0,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  secondaryButtonText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    color: Latte.text,
  },
  pressed: {
    opacity: 0.78,
  },
});

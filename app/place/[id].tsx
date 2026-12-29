import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CategoryBadge } from '@/components/category-badge';
import { PlaceAiTipsSection } from '@/components/place-ai-tips-section';
import { PlaceMediaSection } from '@/components/place-media-section';
import { PlaceStatusActions } from '@/components/place-status-actions';
import { PointMap } from '@/components/point-map/point-map';
import { Fonts, Latte } from '@/constants/theme';
import { getMediaForPlace, useTripStore } from '@/store/trip-store';
import { CATEGORY_CONFIG, type MediaItem, type PlaceStatus } from '@/types/trip';
import { confirmDestructive } from '@/utils/confirm';
import { formatCoordinates, normalizeCoordinates } from '@/utils/coordinates';
import { regionForPlace } from '@/utils/map-viewport';
import { findNextStop } from '@/utils/next-stop';
import { todayIsoDate } from '@/utils/trip-dates';

const isWeb = Platform.OS === 'web';

export default function PlaceDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, dispatch } = useTripStore();

  const place = state.places.find((p) => p.id === id);

  if (!place) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <View style={styles.centered}>
          <Text style={styles.emptyText}>Place not found</Text>
          <Pressable onPress={() => router.back()}>
            <Text style={styles.link}>Go back</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const categoryConfig = CATEGORY_CONFIG[place.category];
  const coordinates = normalizeCoordinates(place.coordinates);
  const d = new Date(place.date + 'T00:00:00');
  const dateLabel = d.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const currentPlace = place;
  const activeTrip = state.trips.find((trip) => trip.id === currentPlace.tripId);
  const placeMedia = getMediaForPlace(state.media, currentPlace.id);
  const isNext =
    findNextStop(
      state.places.filter((stop) => stop.tripId === currentPlace.tripId),
      todayIsoDate(),
    )?.id === currentPlace.id;

  function handleStatus(status: PlaceStatus) {
    dispatch({ type: 'UPDATE_PLACE', place: { ...currentPlace, status } });
  }

  function handleAddMedia(items: MediaItem[]) {
    for (const item of items) {
      dispatch({ type: 'ADD_MEDIA', media: item });
    }
  }

  function handleUpdateMedia(item: MediaItem) {
    dispatch({ type: 'UPDATE_MEDIA', media: item });
  }

  function handleRemoveMedia(id: string) {
    dispatch({ type: 'REMOVE_MEDIA', id });
  }

  function handleReorderMedia(orderedIds: string[]) {
    dispatch({ type: 'REORDER_MEDIA', placePinId: currentPlace.id, orderedIds });
  }

  function handleToggleMediaHighlight(id: string) {
    dispatch({ type: 'TOGGLE_MEDIA_HIGHLIGHT', id });
  }

  function handleDelete() {
    const placeId = place!.id;
    const placeTitle = place!.title;

    confirmDestructive(
      'Delete Stop',
      `Remove "${placeTitle}" from the timeline?`,
      () => {
        dispatch({ type: 'DELETE_PLACE', id: placeId });
        router.back();
      },
      'Delete',
    );
  }

  return (
    <View
      testID="place-screen"
      style={[styles.screen, isWeb && styles.screenWeb, { paddingTop: insets.top }]}
    >
      {/* Top bar */}
      <View style={[styles.topBar, isWeb && styles.topBarWeb]}>
        <Pressable
          testID="place-back-button"
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          hitSlop={12}
          style={styles.backBtn}
        >
          <MaterialIcons name="arrow-back" size={22} color={Latte.text} />
        </Pressable>
        <View style={styles.topBarActions}>
          <Pressable
            testID="edit-place-button"
            accessibilityRole="button"
            accessibilityLabel="Edit stop"
            onPress={() => router.push({ pathname: '/modal', params: { placeId: place.id } })}
            hitSlop={12}
          >
            <MaterialIcons name="edit" size={20} color={Latte.text} />
          </Pressable>
          <Pressable
            testID="delete-place-button"
            accessibilityRole="button"
            accessibilityLabel="Delete stop"
            onPress={handleDelete}
            hitSlop={12}
          >
            <MaterialIcons name="delete" size={20} color={Latte.red} />
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Category + Hero */}
        <View style={[styles.heroBanner, { backgroundColor: categoryConfig.color + '12' }]}>
          <MaterialIcons name={categoryConfig.icon as any} size={40} color={categoryConfig.color} />
        </View>

        <View style={styles.body}>
          <CategoryBadge category={place.category} size="md" />

          <Text testID="place-title" style={[styles.title, isWeb && styles.titleWeb]}>
            {place.title}
          </Text>

          {/* Date & time */}
          <View style={styles.infoRow}>
            <MaterialIcons name="event" size={16} color={Latte.overlay1} />
            <Text style={styles.infoText}>{dateLabel}</Text>
            {place.startTime && (
              <>
                <Text style={styles.infoDivider}>·</Text>
                <MaterialIcons name="schedule" size={16} color={Latte.overlay1} />
                <Text style={styles.infoText}>
                  {place.startTime}
                  {place.endTime ? ` – ${place.endTime}` : ''}
                </Text>
              </>
            )}
          </View>

          {/* City */}
          <View style={styles.infoRow}>
            <MaterialIcons name="place" size={16} color={Latte.overlay1} />
            <Text style={styles.infoText}>{place.city}</Text>
          </View>

          {coordinates ? (
            <View testID="place-location" style={styles.locationBlock}>
              <View style={styles.infoRow}>
                <MaterialIcons name="my-location" size={16} color={Latte.blue} />
                <Text testID="place-coordinates" style={styles.infoText}>
                  {formatCoordinates(coordinates)}
                </Text>
              </View>
              <View style={styles.locationMap}>
                <PointMap
                  testID="place-location-map"
                  coordinate={coordinates}
                  region={regionForPlace(place.city, coordinates, activeTrip?.destinationCenters)}
                />
              </View>
            </View>
          ) : null}

          {isNext ? (
            <View testID="next-stop-badge" style={styles.nextBadge}>
              <MaterialIcons name="near-me" size={14} color={Latte.mauve} />
              <Text style={styles.nextBadgeText}>Up next</Text>
            </View>
          ) : null}

          <PlaceStatusActions
            status={place.status}
            placeTitle={place.title}
            onChange={handleStatus}
          />

          {/* Sections */}
          {place.notes ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Notes</Text>
              <Text testID="place-notes" style={styles.sectionBody}>
                {place.notes}
              </Text>
            </View>
          ) : null}

          {place.reservationInfo ? (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <MaterialIcons name="confirmation-number" size={16} color={Latte.teal} />
                <Text style={[styles.sectionTitle, { color: Latte.teal }]}>
                  Ticket / Reservation
                </Text>
              </View>
              <Text style={styles.sectionBody}>{place.reservationInfo}</Text>
            </View>
          ) : null}

          {place.tips ? (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <MaterialIcons name="lightbulb" size={16} color={Latte.yellow} />
                <Text style={[styles.sectionTitle, { color: Latte.yellow }]}>Tips</Text>
              </View>
              <Text style={styles.sectionBody}>{place.tips}</Text>
            </View>
          ) : null}

          <PlaceAiTipsSection
            title={currentPlace.title}
            city={currentPlace.city}
            category={currentPlace.category}
            date={currentPlace.date}
            notes={currentPlace.notes}
            onSaveToTips={(formattedTips) => {
              const nextTips = currentPlace.tips
                ? `${currentPlace.tips}\n\n${formattedTips}`
                : formattedTips;
              dispatch({ type: 'UPDATE_PLACE', place: { ...currentPlace, tips: nextTips } });
            }}
          />

          <PlaceMediaSection
            key={currentPlace.id}
            tripId={currentPlace.tripId}
            placeId={currentPlace.id}
            media={placeMedia}
            onAddMedia={handleAddMedia}
            onUpdateMedia={handleUpdateMedia}
            onRemoveMedia={handleRemoveMedia}
            onReorderMedia={handleReorderMedia}
            onToggleHighlight={handleToggleMediaHighlight}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Latte.base,
  },
  screenWeb: {
    backgroundColor: 'transparent',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  emptyText: {
    fontSize: 16,
    color: Latte.overlay0,
  },
  link: {
    fontSize: 15,
    color: Latte.mauve,
    fontWeight: '600',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Latte.surface0,
    backgroundColor: Latte.mantle,
  },
  topBarWeb: {
    backgroundColor: 'rgba(230, 233, 239, 0.92)',
  },
  backBtn: {
    padding: 4,
  },
  topBarActions: {
    flexDirection: 'row',
    gap: 16,
  },
  content: {
    paddingBottom: 40,
  },
  heroBanner: {
    height: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 20,
    gap: 10,
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    color: Latte.text,
    fontFamily: Fonts.serif,
  },
  titleWeb: {
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  infoText: {
    fontSize: 14,
    color: Latte.subtext0,
  },
  infoDivider: {
    color: Latte.surface2,
    fontSize: 14,
    marginHorizontal: 2,
  },
  locationBlock: {
    gap: 8,
  },
  locationMap: {
    height: 200,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Latte.surface1,
    backgroundColor: Latte.mantle,
  },
  nextBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: Latte.mauve + '18',
  },
  nextBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: Latte.mauve,
  },
  section: {
    marginTop: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Latte.subtext1,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  sectionBody: {
    fontSize: 15,
    color: Latte.text,
    lineHeight: 22,
  },
});

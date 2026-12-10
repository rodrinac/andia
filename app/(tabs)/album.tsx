import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { MediaViewer } from '@/components/media-viewer';
import { Colors, Fonts, Latte, Layout } from '@/constants/theme';
import { getMediaForPlace, useTripStore } from '@/store/trip-store';
import { CATEGORY_CONFIG, type MediaItem, type PlaceCategory } from '@/types/trip';
import { buildTripAlbum, formatAlbumDayDate } from '@/utils/album';
import { moveMediaId } from '@/utils/media-gallery';

function chunkRows<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(items.slice(i, i + size));
  }
  return rows;
}

export default function AlbumScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isDesktop = width >= Layout.desktopBreakpoint;
  const theme = Colors.light;
  const { state, dispatch } = useTripStore();

  const [showTripSwitcher, setShowTripSwitcher] = useState(false);
  const [viewerTarget, setViewerTarget] = useState<{ placeId: string; mediaId: string } | null>(
    null,
  );

  const activeTrip = useMemo(
    () => state.trips.find((trip) => trip.id === state.activeTripId),
    [state.trips, state.activeTripId],
  );

  const activeTripPlacesCount = useMemo(
    () => state.places.filter((place) => place.tripId === state.activeTripId).length,
    [state.places, state.activeTripId],
  );

  const album = useMemo(
    () => buildTripAlbum(activeTrip, state.places, state.media),
    [activeTrip, state.places, state.media],
  );

  const viewerMedia = useMemo(
    () => (viewerTarget ? getMediaForPlace(state.media, viewerTarget.placeId) : []),
    [state.media, viewerTarget],
  );

  if (!activeTrip) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyTitle, { color: theme.text }]}>No active trip found</Text>
        </View>
      </View>
    );
  }

  const columns = isDesktop ? 4 : 2;
  const subtitleText =
    album.totalMedia === 0
      ? `${activeTrip.destinations.join(' · ')} · No memories yet`
      : `${album.totalMedia} ${album.totalMedia === 1 ? 'memory' : 'memories'} · ${
          album.totalPlacesWithMedia
        } ${album.totalPlacesWithMedia === 1 ? 'stop' : 'stops'}`;

  function handleSelectTrip(tripId: string) {
    dispatch({ type: 'SET_ACTIVE_TRIP', tripId });
    setShowTripSwitcher(false);
    setViewerTarget(null);
  }

  function handleMoveViewerMedia(id: string, step: -1 | 1) {
    if (!viewerTarget) return;
    const orderedIds = moveMediaId(
      viewerMedia.map((item) => item.id),
      id,
      step,
    );
    dispatch({ type: 'REORDER_MEDIA', placePinId: viewerTarget.placeId, orderedIds });
  }

  function handleUpdateViewerCaption(item: MediaItem, caption: string | undefined) {
    dispatch({ type: 'UPDATE_MEDIA', media: { ...item, caption } });
  }

  function handleRemoveViewerMedia(id: string) {
    dispatch({ type: 'REMOVE_MEDIA', id });
  }

  return (
    <View testID="album-screen" style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <View style={styles.headerOuter}>
        <View style={[styles.header, isDesktop && styles.headerDesktop]}>
          <View style={styles.headerIdentity}>
            <Text style={[styles.flag, isDesktop && styles.flagDesktop]}>
              {activeTrip.emoji ?? '🧳'}
            </Text>
            <View style={styles.headerText}>
              <Text
                testID="album-trip-title"
                style={[styles.tripTitle, isDesktop && styles.tripTitleDesktop]}
                numberOfLines={1}
              >
                {activeTrip.title}
              </Text>
              <Text testID="album-trip-meta" style={styles.tripMeta} numberOfLines={1}>
                {subtitleText}
              </Text>
            </View>
          </View>

          <Pressable
            testID="album-switch-trip"
            accessibilityRole="button"
            accessibilityLabel="Switch trip"
            style={({ pressed }) => [
              styles.iconCircle,
              { backgroundColor: showTripSwitcher ? theme.pillHover : theme.pill },
              pressed && styles.pressed,
            ]}
            onPress={() => setShowTripSwitcher((current) => !current)}
          >
            <MaterialIcons name="swap-horiz" size={19} color={theme.pillIcon} />
          </Pressable>
        </View>
      </View>

      {showTripSwitcher ? (
        <View style={styles.switcherOuter}>
          <View
            testID="album-trip-switcher"
            style={[
              styles.switcherPanel,
              isDesktop && styles.switcherPanelDesktop,
              { backgroundColor: theme.canvasMuted },
            ]}
          >
            <Text style={[styles.switcherTitle, { color: theme.sectionHeader }]}>Switch Trip</Text>
            <ScrollView
              style={styles.switcherList}
              contentContainerStyle={styles.switcherListContent}
            >
              {state.trips.map((trip) => {
                const selected = trip.id === activeTrip.id;
                return (
                  <Pressable
                    key={trip.id}
                    testID={`album-trip-option-${trip.id}`}
                    style={[styles.switcherTripRow, selected && { backgroundColor: theme.pill }]}
                    onPress={() => handleSelectTrip(trip.id)}
                  >
                    <Text style={styles.switcherTripEmoji}>{trip.emoji ?? '🧳'}</Text>
                    <Text
                      style={[
                        styles.switcherTripTitle,
                        selected && styles.switcherTripTitleSelected,
                      ]}
                      numberOfLines={1}
                    >
                      {trip.title}
                    </Text>
                    {selected ? <MaterialIcons name="check" size={18} color={Latte.green} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      ) : null}

      {album.totalMedia === 0 ? (
        <View style={styles.emptyOuter}>
          <View
            testID="album-empty-state"
            style={[
              styles.emptySurface,
              isDesktop && styles.emptySurfaceDesktop,
              { backgroundColor: theme.canvasMuted },
            ]}
          >
            <View style={[styles.iconWrap, { backgroundColor: theme.pill }]}>
              <MaterialIcons
                name="photo-library"
                size={28}
                color={theme.pillIcon}
                accessibilityLabel="Photo library icon"
              />
            </View>
            <View style={[styles.emptyCopy, isDesktop && styles.emptyCopyDesktop]}>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>No memories yet</Text>
              <Text
                style={[
                  styles.emptyHint,
                  isDesktop && styles.emptyHintDesktop,
                  { color: theme.muted },
                ]}
              >
                {activeTripPlacesCount === 0
                  ? 'Add stops to your trip timeline, then attach photos or videos to each place.'
                  : 'Add photos or videos at your stops in the Timeline—they will appear here grouped by day and place.'}
              </Text>
            </View>
            <Pressable
              testID="album-go-timeline"
              accessibilityRole="button"
              accessibilityLabel="Go to Timeline"
              onPress={() => router.push('/')}
              style={({ pressed }) => [
                styles.emptyAction,
                { backgroundColor: theme.pillActive },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.emptyActionText, { color: theme.pillActiveText }]}>
                Go to Timeline
              </Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <ScrollView
          testID="album-scroll"
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            isDesktop && styles.scrollContentDesktop,
            { paddingBottom: isDesktop ? 40 : 32 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
            {album.days.map((day) => (
              <View key={day.date} testID={`album-day-${day.dayNumber}`} style={styles.daySection}>
                <View testID={`album-day-header-${day.dayNumber}`} style={styles.dayHeader}>
                  <View style={styles.dayTitleGroup}>
                    <Text style={[styles.dayLabel, { color: theme.sectionHeader }]}>
                      Day {day.dayNumber}
                    </Text>
                    <Text style={[styles.daySep, { color: theme.sectionHeader }]}>·</Text>
                    <Text style={[styles.dayDate, { color: theme.sectionHeader }]}>
                      {formatAlbumDayDate(day.date)}
                    </Text>
                  </View>
                  <Text style={[styles.dayCount, { color: theme.sectionHeader }]}>
                    {day.mediaCount} {day.mediaCount === 1 ? 'item' : 'items'}
                  </Text>
                </View>

                <View style={styles.placesList}>
                  {day.places.map(({ place, media }) => {
                    const category =
                      CATEGORY_CONFIG[place.category as PlaceCategory] ??
                      CATEGORY_CONFIG.attraction;
                    const placeMeta = [place.startTime, place.city].filter(Boolean).join(' · ');
                    const rows = chunkRows(media, columns);

                    return (
                      <View
                        key={place.id}
                        testID={`album-place-${place.id}`}
                        style={[
                          styles.placeCard,
                          { backgroundColor: theme.card, borderColor: theme.surface },
                        ]}
                      >
                        <Pressable
                          testID={`album-place-link-${place.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${place.title}`}
                          onPress={() => router.push(`/place/${place.id}`)}
                          style={({ pressed }) => [styles.placeHeader, pressed && styles.pressed]}
                        >
                          <View
                            style={[
                              styles.placeIconBadge,
                              { backgroundColor: `${category.color}18` },
                            ]}
                          >
                            <MaterialIcons
                              name={category.icon as keyof typeof MaterialIcons.glyphMap}
                              size={16}
                              color={category.color}
                            />
                          </View>
                          <View style={styles.placeHeaderText}>
                            <Text
                              testID="album-place-title"
                              style={[styles.placeTitle, { color: theme.text }]}
                              numberOfLines={1}
                            >
                              {place.title}
                            </Text>
                            {placeMeta ? (
                              <Text
                                style={[styles.placeMeta, { color: theme.muted }]}
                                numberOfLines={1}
                              >
                                {placeMeta}
                              </Text>
                            ) : null}
                          </View>
                          <View style={styles.placeTrailing}>
                            <Text style={[styles.placeCount, { color: theme.muted }]}>
                              {media.length}
                            </Text>
                            <MaterialIcons
                              name="chevron-right"
                              size={18}
                              color={theme.sectionHeader}
                            />
                          </View>
                        </Pressable>

                        <View style={styles.mediaGrid}>
                          {rows.map((row, rowIndex) => (
                            <View key={rowIndex} style={styles.mediaRow}>
                              {row.map((item, colIndex) => {
                                const itemIndex = rowIndex * columns + colIndex;
                                return (
                                  <Pressable
                                    key={item.id}
                                    testID={`album-media-item-${place.id}-${itemIndex}`}
                                    accessibilityRole="button"
                                    accessibilityLabel={
                                      item.caption
                                        ? `${item.type === 'video' ? 'Video' : 'Photo'}: ${item.caption}`
                                        : `Open ${item.type === 'video' ? 'video' : 'photo'} ${itemIndex + 1} from ${place.title}`
                                    }
                                    onPress={() =>
                                      setViewerTarget({ placeId: place.id, mediaId: item.id })
                                    }
                                    style={({ pressed }) => [
                                      styles.mediaCell,
                                      pressed && styles.pressed,
                                    ]}
                                  >
                                    <View style={styles.mediaFrame}>
                                      {item.type === 'video' ? (
                                        <View
                                          testID={`album-video-tile-${place.id}-${itemIndex}`}
                                          style={styles.videoTile}
                                        >
                                          <MaterialIcons
                                            name="play-circle-outline"
                                            size={32}
                                            color={Latte.white}
                                          />
                                          <View
                                            testID={`album-video-badge-${place.id}-${itemIndex}`}
                                            style={styles.videoBadge}
                                          >
                                            <MaterialIcons
                                              name="videocam"
                                              size={11}
                                              color={Latte.white}
                                            />
                                            <Text style={styles.videoBadgeText}>Video</Text>
                                          </View>
                                        </View>
                                      ) : (
                                        <Image
                                          testID={`album-photo-image-${place.id}-${itemIndex}`}
                                          source={{ uri: item.uri }}
                                          style={styles.photoImage}
                                          contentFit="cover"
                                          accessibilityLabel={
                                            item.caption || `${place.title} photo ${itemIndex + 1}`
                                          }
                                        />
                                      )}
                                    </View>
                                    {item.caption ? (
                                      <Text
                                        testID={`album-media-caption-${place.id}-${itemIndex}`}
                                        style={[styles.caption, { color: theme.muted }]}
                                        numberOfLines={2}
                                      >
                                        {item.caption}
                                      </Text>
                                    ) : null}
                                  </Pressable>
                                );
                              })}
                              {Array.from({ length: columns - row.length }).map((_, spacerIdx) => (
                                <View key={`spacer-${spacerIdx}`} style={styles.mediaCellSpacer} />
                              ))}
                            </View>
                          ))}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      )}

      <MediaViewer
        visible={viewerTarget !== null && viewerMedia.length > 0}
        media={viewerMedia}
        activeId={viewerTarget?.mediaId ?? null}
        onChangeActive={(mediaId) =>
          setViewerTarget((current) => (current ? { ...current, mediaId } : null))
        }
        onClose={() => setViewerTarget(null)}
        onUpdateCaption={handleUpdateViewerCaption}
        onMove={handleMoveViewerMedia}
        onRemove={handleRemoveViewerMedia}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  pressed: {
    opacity: 0.72,
  },
  headerOuter: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  header: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    paddingBottom: 10,
    gap: 10,
  },
  headerDesktop: {
    maxWidth: Layout.maxContentWidth,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 14,
  },
  headerIdentity: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  flag: {
    fontSize: 26,
  },
  flagDesktop: {
    fontSize: 30,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  tripTitle: {
    fontSize: 21,
    fontWeight: '700',
    color: Latte.text,
    fontFamily: Fonts.serif,
    letterSpacing: -0.2,
  },
  tripTitleDesktop: {
    fontSize: 25,
  },
  tripMeta: {
    fontSize: 13,
    color: Latte.subtext0,
    marginTop: 1,
    fontFamily: Fonts.sans,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switcherOuter: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  switcherPanel: {
    width: '100%',
    borderRadius: 16,
    padding: 12,
    gap: 6,
  },
  switcherPanelDesktop: {
    maxWidth: Layout.maxContentWidth - 24,
  },
  switcherTitle: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 6,
    paddingBottom: 2,
  },
  switcherList: {
    maxHeight: 200,
  },
  switcherListContent: {
    gap: 4,
  },
  switcherTripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  switcherTripEmoji: {
    fontSize: 18,
  },
  switcherTripTitle: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '500',
    color: Latte.text,
  },
  switcherTripTitleSelected: {
    fontWeight: '700',
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyOuter: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  emptySurface: {
    width: '100%',
    borderRadius: 18,
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 12,
  },
  emptySurfaceDesktop: {
    maxWidth: Layout.maxContentWidth - 24,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 26,
    paddingHorizontal: 28,
    gap: 18,
  },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCopy: {
    alignItems: 'center',
    gap: 4,
  },
  emptyCopyDesktop: {
    flex: 1,
    alignItems: 'flex-start',
  },
  emptyTitle: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: '600',
  },
  emptyHint: {
    maxWidth: 480,
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  emptyHintDesktop: {
    textAlign: 'left',
  },
  emptyAction: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
  },
  emptyActionText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '700',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  scrollContentDesktop: {
    paddingHorizontal: 28,
  },
  inner: {
    width: '100%',
    gap: 20,
  },
  innerDesktop: {
    maxWidth: Layout.maxContentWidth - 24,
  },
  daySection: {
    gap: 10,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    paddingBottom: 2,
    gap: 8,
  },
  dayTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  dayLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  daySep: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    opacity: 0.7,
  },
  dayDate: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '500',
  },
  dayCount: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '500',
  },
  placesList: {
    gap: 12,
  },
  placeCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  placeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  placeIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  placeTitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
  },
  placeMeta: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginTop: 1,
  },
  placeTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  placeCount: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
  },
  mediaGrid: {
    gap: 10,
  },
  mediaRow: {
    flexDirection: 'row',
    gap: 10,
  },
  mediaCell: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  mediaCellSpacer: {
    flex: 1,
    minWidth: 0,
  },
  mediaFrame: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: Latte.mantle,
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  videoTile: {
    flex: 1,
    backgroundColor: Latte.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBadge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(17, 17, 27, 0.72)',
  },
  videoBadgeText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    color: Latte.white,
  },
  caption: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 16,
  },
});

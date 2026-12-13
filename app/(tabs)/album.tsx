import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { MediaViewer } from '@/components/media-viewer';
import { Colors, Fonts, Latte, Layout } from '@/constants/theme';
import { getMediaForPlace, useTripStore } from '@/store/trip-store';
import { CATEGORY_CONFIG, type MediaItem, type PlaceCategory } from '@/types/trip';
import { buildTripAlbum, buildTripHighlights, formatAlbumDayDate } from '@/utils/album';
import { exportAndShareTripPackage } from '@/utils/export-share';
import { moveMediaId } from '@/utils/media-gallery';

function chunkRows<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(items.slice(i, i + size));
  }
  return rows;
}

type ViewerTarget =
  { mode: 'all'; placeId: string; mediaId: string } | { mode: 'story'; mediaId: string };

function MediaThumb({
  item,
  placeTitle,
  photoTestId,
  videoTileTestId,
  videoBadgeTestId,
  index,
}: {
  item: MediaItem;
  placeTitle: string;
  photoTestId: string;
  videoTileTestId: string;
  videoBadgeTestId: string;
  index: number;
}) {
  if (item.type === 'video') {
    return (
      <View testID={videoTileTestId} style={styles.videoTile}>
        <MaterialIcons name="play-circle-outline" size={32} color={Latte.white} />
        <View testID={videoBadgeTestId} style={styles.videoBadge}>
          <MaterialIcons name="videocam" size={11} color={Latte.white} />
          <Text style={styles.videoBadgeText}>Video</Text>
        </View>
      </View>
    );
  }
  return (
    <Image
      testID={photoTestId}
      source={{ uri: item.uri }}
      style={styles.photoImage}
      contentFit="cover"
      accessibilityLabel={item.caption || `${placeTitle} photo ${index + 1}`}
    />
  );
}

export default function AlbumScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isDesktop = width >= Layout.desktopBreakpoint;
  const theme = Colors.light;
  const { state, dispatch } = useTripStore();

  const [showTripSwitcher, setShowTripSwitcher] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'highlights'>('all');
  const [viewerTarget, setViewerTarget] = useState<ViewerTarget | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportBanner, setExportBanner] = useState<{
    tone: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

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

  const highlights = useMemo(
    () => buildTripHighlights(activeTrip, state.places, state.media),
    [activeTrip, state.places, state.media],
  );

  const viewerMedia = useMemo(() => {
    if (!viewerTarget) return [];
    if (viewerTarget.mode === 'story') {
      return highlights.map((entry) => entry.media);
    }
    return getMediaForPlace(state.media, viewerTarget.placeId);
  }, [highlights, state.media, viewerTarget]);

  if (!activeTrip) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyTitle, { color: theme.text }]}>No active trip found</Text>
        </View>
      </View>
    );
  }

  const tripId = activeTrip.id;
  const columns = isDesktop ? 4 : 2;
  const storyColumns = isDesktop ? 3 : 2;
  const subtitleText =
    album.totalMedia === 0
      ? `${activeTrip.destinations.join(' · ')} · No memories yet`
      : filterMode === 'highlights'
        ? `${highlights.length} ${highlights.length === 1 ? 'highlight' : 'highlights'} · Story order`
        : `${album.totalMedia} ${album.totalMedia === 1 ? 'memory' : 'memories'} · ${
            album.totalPlacesWithMedia
          } ${album.totalPlacesWithMedia === 1 ? 'stop' : 'stops'}`;

  function handleSelectTrip(nextTripId: string) {
    dispatch({ type: 'SET_ACTIVE_TRIP', tripId: nextTripId });
    setShowTripSwitcher(false);
    setViewerTarget(null);
    setExportBanner(null);
  }

  async function handleExportPackage() {
    if (!activeTrip || exporting || album.totalMedia === 0) return;
    setExporting(true);
    setExportBanner(null);
    try {
      const result = await exportAndShareTripPackage({
        trip: activeTrip,
        places: state.places,
        media: state.media,
      });
      if (result.missingMediaCount > 0) {
        setExportBanner({
          tone: 'warning',
          message: `Exported ${result.zipFileName} (${result.exportedMediaCount} ${
            result.exportedMediaCount === 1 ? 'item' : 'items'
          }; ${result.missingMediaCount} missing recorded in manifest.json).`,
        });
      } else {
        setExportBanner({
          tone: 'success',
          message: `Exported ${result.zipFileName} (${result.exportedMediaCount} ${
            result.exportedMediaCount === 1 ? 'item' : 'items'
          } + manifest.json).`,
        });
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to export this trip package.';
      setExportBanner({ tone: 'error', message });
    } finally {
      setExporting(false);
    }
  }

  function handleToggleHighlight(id: string) {
    dispatch({ type: 'TOGGLE_MEDIA_HIGHLIGHT', id });
  }

  function handleMoveStoryItem(id: string, step: -1 | 1) {
    const orderedIds = moveMediaId(
      highlights.map((entry) => entry.media.id),
      id,
      step,
    );
    dispatch({ type: 'REORDER_STORY', tripId, orderedIds });
  }

  function handleMoveViewerMedia(id: string, step: -1 | 1) {
    if (!viewerTarget) return;
    if (viewerTarget.mode === 'story') {
      handleMoveStoryItem(id, step);
      return;
    }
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

          <View style={styles.headerActions}>
            {album.totalMedia > 0 ? (
              <Pressable
                testID="album-export-package"
                accessibilityRole="button"
                accessibilityLabel={
                  exporting ? 'Exporting album package' : 'Export album package (.zip)'
                }
                accessibilityState={{ disabled: exporting, busy: exporting }}
                disabled={exporting}
                onPress={handleExportPackage}
                style={({ pressed }) => [
                  styles.exportButton,
                  { backgroundColor: theme.pill },
                  exporting && styles.exportButtonDisabled,
                  pressed && !exporting && styles.pressed,
                ]}
              >
                <MaterialIcons
                  name={exporting ? 'hourglass-top' : 'ios-share'}
                  size={16}
                  color={theme.pillIcon}
                />
                <Text style={[styles.exportButtonText, { color: theme.pillText }]}>
                  {exporting ? 'Exporting…' : 'Export'}
                </Text>
              </Pressable>
            ) : null}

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
      </View>

      {exportBanner ? (
        <View style={styles.exportBannerOuter}>
          <View
            testID="album-export-banner"
            style={[
              styles.exportBanner,
              isDesktop && styles.exportBannerDesktop,
              {
                backgroundColor:
                  exportBanner.tone === 'error'
                    ? `${Latte.red}14`
                    : exportBanner.tone === 'warning'
                      ? `${Latte.yellow}18`
                      : `${Latte.green}16`,
                borderColor:
                  exportBanner.tone === 'error'
                    ? `${Latte.red}40`
                    : exportBanner.tone === 'warning'
                      ? `${Latte.yellow}48`
                      : `${Latte.green}40`,
              },
            ]}
          >
            <MaterialIcons
              name={
                exportBanner.tone === 'error'
                  ? 'error-outline'
                  : exportBanner.tone === 'warning'
                    ? 'warning-amber'
                    : 'folder-zip'
              }
              size={17}
              color={
                exportBanner.tone === 'error'
                  ? Latte.red
                  : exportBanner.tone === 'warning'
                    ? Latte.yellow
                    : Latte.green
              }
            />
            <Text
              testID="album-export-banner-text"
              style={[styles.exportBannerText, { color: theme.text }]}
            >
              {exportBanner.message}
            </Text>
            <Pressable
              testID="album-export-banner-dismiss"
              accessibilityRole="button"
              accessibilityLabel="Dismiss export notice"
              hitSlop={8}
              onPress={() => setExportBanner(null)}
            >
              <MaterialIcons name="close" size={16} color={theme.muted} />
            </Pressable>
          </View>
        </View>
      ) : null}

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

      {album.totalMedia > 0 ? (
        <View style={styles.filterBarOuter}>
          <View
            testID="album-filter-bar"
            style={[styles.filterBar, isDesktop && styles.filterBarDesktop]}
          >
            <Pressable
              testID="album-filter-all"
              accessibilityRole="button"
              accessibilityLabel={`All memories (${album.totalMedia})`}
              accessibilityState={{ selected: filterMode === 'all' }}
              onPress={() => setFilterMode('all')}
              style={({ pressed }) => [
                styles.filterPill,
                {
                  backgroundColor: filterMode === 'all' ? theme.pillActive : theme.pill,
                },
                pressed && styles.pressed,
              ]}
            >
              <MaterialIcons
                name="photo-library"
                size={15}
                color={filterMode === 'all' ? theme.pillActiveText : theme.pillIcon}
              />
              <Text
                style={[
                  styles.filterPillText,
                  { color: filterMode === 'all' ? theme.pillActiveText : theme.pillText },
                ]}
              >
                All ({album.totalMedia})
              </Text>
            </Pressable>

            <Pressable
              testID="album-filter-highlights"
              accessibilityRole="button"
              accessibilityLabel={`Highlights only (${highlights.length})`}
              accessibilityState={{ selected: filterMode === 'highlights' }}
              onPress={() => setFilterMode('highlights')}
              style={({ pressed }) => [
                styles.filterPill,
                {
                  backgroundColor: filterMode === 'highlights' ? theme.pillActive : theme.pill,
                },
                pressed && styles.pressed,
              ]}
            >
              <MaterialIcons
                name="star"
                size={15}
                color={filterMode === 'highlights' ? theme.pillActiveText : Latte.yellow}
              />
              <Text
                style={[
                  styles.filterPillText,
                  { color: filterMode === 'highlights' ? theme.pillActiveText : theme.pillText },
                ]}
              >
                Highlights ({highlights.length})
              </Text>
            </Pressable>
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
      ) : filterMode === 'highlights' ? (
        highlights.length === 0 ? (
          <View style={styles.emptyOuter}>
            <View
              testID="album-highlights-empty"
              style={[
                styles.emptySurface,
                isDesktop && styles.emptySurfaceDesktop,
                { backgroundColor: theme.canvasMuted },
              ]}
            >
              <View style={[styles.iconWrap, { backgroundColor: theme.pill }]}>
                <MaterialIcons
                  name="star-outline"
                  size={28}
                  color={Latte.yellow}
                  accessibilityLabel="Highlights star icon"
                />
              </View>
              <View style={[styles.emptyCopy, isDesktop && styles.emptyCopyDesktop]}>
                <Text style={[styles.emptyTitle, { color: theme.text }]}>No highlights yet</Text>
                <Text
                  style={[
                    styles.emptyHint,
                    isDesktop && styles.emptyHintDesktop,
                    { color: theme.muted },
                  ]}
                >
                  Tap the star on any photo or video at a stop or in All memories to curate your
                  story sequence.
                </Text>
              </View>
              <Pressable
                testID="album-highlights-browse-all"
                accessibilityRole="button"
                accessibilityLabel="Browse all memories"
                onPress={() => setFilterMode('all')}
                style={({ pressed }) => [
                  styles.emptyAction,
                  { backgroundColor: theme.pillActive },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.emptyActionText, { color: theme.pillActiveText }]}>
                  Browse all
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <ScrollView
            testID="album-story-list"
            style={styles.scrollView}
            contentContainerStyle={[
              styles.scrollContent,
              isDesktop && styles.scrollContentDesktop,
              { paddingBottom: isDesktop ? 40 : 32 },
            ]}
            showsVerticalScrollIndicator={false}
          >
            <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
              <View testID="album-story-header" style={styles.storyHeader}>
                <Text style={[styles.storyHeaderTitle, { color: theme.sectionHeader }]}>
                  Story sequence
                </Text>
                <Text style={[styles.storyHeaderHint, { color: theme.muted }]}>
                  Reorder highlights without changing your itinerary
                </Text>
              </View>

              <View style={styles.storyGrid}>
                {chunkRows(highlights, storyColumns).map((row, rowIndex) => (
                  <View key={rowIndex} style={styles.mediaRow}>
                    {row.map((entry, colIndex) => {
                      const storyIndex = rowIndex * storyColumns + colIndex;
                      const { media: item, place, dayNumber } = entry;
                      const category =
                        CATEGORY_CONFIG[place.category as PlaceCategory] ??
                        CATEGORY_CONFIG.attraction;
                      const isFirst = storyIndex === 0;
                      const isLast = storyIndex === highlights.length - 1;

                      return (
                        <View
                          key={item.id}
                          testID={`album-story-card-${storyIndex}`}
                          style={[
                            styles.storyCard,
                            { backgroundColor: theme.card, borderColor: theme.surface },
                          ]}
                        >
                          <View style={styles.storyFrameWrap}>
                            <Pressable
                              testID={`album-story-media-${storyIndex}`}
                              accessibilityRole="button"
                              accessibilityLabel={
                                item.caption
                                  ? `Highlight ${storyIndex + 1}: ${item.caption}`
                                  : `Open highlight ${storyIndex + 1} from ${place.title}`
                              }
                              onPress={() => setViewerTarget({ mode: 'story', mediaId: item.id })}
                              style={({ pressed }) => [
                                styles.storyMediaPress,
                                pressed && styles.pressed,
                              ]}
                            >
                              <View style={styles.mediaFrame}>
                                <MediaThumb
                                  item={item}
                                  placeTitle={place.title}
                                  photoTestId={`album-story-photo-${storyIndex}`}
                                  videoTileTestId={`album-story-video-${storyIndex}`}
                                  videoBadgeTestId={`album-story-video-badge-${storyIndex}`}
                                  index={storyIndex}
                                />
                              </View>
                            </Pressable>

                            <View
                              testID={`album-story-order-${storyIndex}`}
                              style={styles.storyOrderBadge}
                            >
                              <Text style={styles.storyOrderText}>#{storyIndex + 1}</Text>
                            </View>

                            <Pressable
                              testID={`album-story-highlight-${storyIndex}`}
                              accessibilityRole="button"
                              accessibilityLabel="Remove from highlights"
                              accessibilityState={{ selected: true }}
                              onPress={() => handleToggleHighlight(item.id)}
                              hitSlop={6}
                              style={({ pressed }) => [
                                styles.highlightBadgeButton,
                                styles.highlightBadgeButtonActive,
                                pressed && styles.pressed,
                              ]}
                            >
                              <MaterialIcons name="star" size={15} color={Latte.white} />
                            </Pressable>
                          </View>

                          <Pressable
                            testID={`album-story-place-${storyIndex}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Open ${place.title}`}
                            onPress={() => router.push(`/place/${place.id}`)}
                            style={({ pressed }) => [
                              styles.storyPlaceRow,
                              pressed && styles.pressed,
                            ]}
                          >
                            <View
                              style={[styles.storyPlaceDot, { backgroundColor: category.color }]}
                            />
                            <Text
                              style={[styles.storyPlaceText, { color: theme.text }]}
                              numberOfLines={1}
                            >
                              Day {dayNumber} · {place.title}
                            </Text>
                          </Pressable>

                          {item.caption ? (
                            <Text
                              testID={`album-story-caption-${storyIndex}`}
                              style={[styles.caption, { color: theme.muted }]}
                              numberOfLines={2}
                            >
                              {item.caption}
                            </Text>
                          ) : null}

                          <View style={styles.storyMoveRow}>
                            <Pressable
                              testID={`album-story-move-earlier-${storyIndex}`}
                              accessibilityRole="button"
                              accessibilityLabel={`Move highlight ${storyIndex + 1} earlier`}
                              accessibilityState={{ disabled: isFirst }}
                              disabled={isFirst}
                              onPress={() => handleMoveStoryItem(item.id, -1)}
                              style={({ pressed }) => [
                                styles.storyMoveButton,
                                { backgroundColor: theme.canvasMuted },
                                isFirst && styles.storyMoveButtonDisabled,
                                pressed && !isFirst && styles.pressed,
                              ]}
                            >
                              <MaterialIcons
                                name="arrow-back"
                                size={14}
                                color={isFirst ? Latte.overlay0 : theme.text}
                              />
                              <Text
                                style={[
                                  styles.storyMoveText,
                                  { color: isFirst ? Latte.overlay0 : theme.text },
                                ]}
                              >
                                Earlier
                              </Text>
                            </Pressable>
                            <Pressable
                              testID={`album-story-move-later-${storyIndex}`}
                              accessibilityRole="button"
                              accessibilityLabel={`Move highlight ${storyIndex + 1} later`}
                              accessibilityState={{ disabled: isLast }}
                              disabled={isLast}
                              onPress={() => handleMoveStoryItem(item.id, 1)}
                              style={({ pressed }) => [
                                styles.storyMoveButton,
                                { backgroundColor: theme.canvasMuted },
                                isLast && styles.storyMoveButtonDisabled,
                                pressed && !isLast && styles.pressed,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.storyMoveText,
                                  { color: isLast ? Latte.overlay0 : theme.text },
                                ]}
                              >
                                Later
                              </Text>
                              <MaterialIcons
                                name="arrow-forward"
                                size={14}
                                color={isLast ? Latte.overlay0 : theme.text}
                              />
                            </Pressable>
                          </View>
                        </View>
                      );
                    })}
                    {Array.from({ length: storyColumns - row.length }).map((_, spacerIdx) => (
                      <View key={`story-spacer-${spacerIdx}`} style={styles.mediaCellSpacer} />
                    ))}
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>
        )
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
                                  <View key={item.id} style={styles.mediaCell}>
                                    <Pressable
                                      testID={`album-media-item-${place.id}-${itemIndex}`}
                                      accessibilityRole="button"
                                      accessibilityLabel={
                                        item.caption
                                          ? `${item.type === 'video' ? 'Video' : 'Photo'}: ${item.caption}`
                                          : `Open ${item.type === 'video' ? 'video' : 'photo'} ${itemIndex + 1} from ${place.title}`
                                      }
                                      onPress={() =>
                                        setViewerTarget({
                                          mode: 'all',
                                          placeId: place.id,
                                          mediaId: item.id,
                                        })
                                      }
                                      style={({ pressed }) => [
                                        styles.mediaCellPress,
                                        pressed && styles.pressed,
                                      ]}
                                    >
                                      <View style={styles.mediaFrame}>
                                        <MediaThumb
                                          item={item}
                                          placeTitle={place.title}
                                          photoTestId={`album-photo-image-${place.id}-${itemIndex}`}
                                          videoTileTestId={`album-video-tile-${place.id}-${itemIndex}`}
                                          videoBadgeTestId={`album-video-badge-${place.id}-${itemIndex}`}
                                          index={itemIndex}
                                        />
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
                                    <Pressable
                                      testID={`album-media-highlight-${place.id}-${itemIndex}`}
                                      accessibilityRole="button"
                                      accessibilityLabel={
                                        item.isHighlight
                                          ? 'Remove from highlights'
                                          : 'Mark as highlight'
                                      }
                                      accessibilityState={{ selected: Boolean(item.isHighlight) }}
                                      onPress={() => handleToggleHighlight(item.id)}
                                      hitSlop={6}
                                      style={({ pressed }) => [
                                        styles.highlightBadgeButton,
                                        item.isHighlight && styles.highlightBadgeButtonActive,
                                        pressed && styles.pressed,
                                      ]}
                                    >
                                      <MaterialIcons
                                        name={item.isHighlight ? 'star' : 'star-border'}
                                        size={15}
                                        color={Latte.white}
                                      />
                                    </Pressable>
                                  </View>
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
        onToggleHighlight={handleToggleHighlight}
        moveContext={viewerTarget?.mode === 'story' ? 'story' : 'stop'}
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  exportButton: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    borderRadius: 18,
  },
  exportButtonDisabled: {
    opacity: 0.55,
  },
  exportButtonText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  exportBannerOuter: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  exportBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  exportBannerDesktop: {
    maxWidth: Layout.maxContentWidth - 24,
  },
  exportBannerText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  filterBarOuter: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  filterBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterBarDesktop: {
    maxWidth: Layout.maxContentWidth,
    paddingHorizontal: 12,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  filterPillText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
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
  },
  mediaCellPress: {
    gap: 6,
  },
  mediaCellSpacer: {
    flex: 1,
    minWidth: 0,
  },
  highlightBadgeButton: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(17, 17, 27, 0.52)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  highlightBadgeButtonActive: {
    backgroundColor: Latte.yellow,
  },
  storyHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 6,
    paddingTop: 4,
  },
  storyHeaderTitle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  storyHeaderHint: {
    fontFamily: Fonts.sans,
    fontSize: 12,
  },
  storyGrid: {
    gap: 12,
  },
  storyCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  storyFrameWrap: {
    position: 'relative',
  },
  storyMediaPress: {
    width: '100%',
  },
  storyOrderBadge: {
    position: 'absolute',
    top: 7,
    left: 7,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(17, 17, 27, 0.72)',
  },
  storyOrderText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    color: Latte.white,
  },
  storyPlaceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  storyPlaceDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  storyPlaceText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
  },
  storyMoveRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 'auto',
    paddingTop: 2,
  },
  storyMoveButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: 10,
  },
  storyMoveButtonDisabled: {
    opacity: 0.45,
  },
  storyMoveText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '600',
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

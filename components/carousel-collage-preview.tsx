import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ResolvedMediaImage } from '@/components/resolved-media-image';

import { Colors, Fonts, Latte } from '@/constants/theme';
import type { AlbumHighlightItem } from '@/utils/album';
import {
  buildEditorialCollageBands,
  buildGridCollageRows,
  type CollageLayoutKind,
  type InstagramCarouselGroup,
} from '@/utils/instagram-carousel';

interface CarouselCollagePreviewProps {
  group: InstagramCarouselGroup;
  layout: CollageLayoutKind;
  onSelectSlide: (mediaId: string) => void;
  onMoveSlide?: (mediaId: string, step: -1 | 1) => void;
}

function CollageTile({
  entry,
  groupId,
  slideIndex,
  showPlaceTag,
  fillParent = false,
  aspectRatio = 1,
  onPress,
}: {
  entry: AlbumHighlightItem;
  groupId: string;
  slideIndex: number;
  showPlaceTag: boolean;
  fillParent?: boolean;
  aspectRatio?: number;
  onPress: () => void;
}) {
  const { media, place } = entry;
  return (
    <Pressable
      testID={`carousel-tile-${groupId}-${slideIndex}`}
      accessibilityRole="button"
      accessibilityLabel={
        media.caption
          ? `Slide ${slideIndex + 1}: ${media.caption}`
          : `Slide ${slideIndex + 1} from ${place.title}`
      }
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        fillParent ? styles.tileFill : { aspectRatio },
        pressed && styles.pressed,
      ]}
    >
      {media.type === 'video' ? (
        <View style={styles.videoSurface}>
          <MaterialIcons name="play-circle-outline" size={28} color={Latte.white} />
          <View style={styles.videoTag}>
            <MaterialIcons name="videocam" size={10} color={Latte.white} />
            <Text style={styles.videoTagText}>Video</Text>
          </View>
        </View>
      ) : (
        <ResolvedMediaImage
          uri={media.uri}
          mediaItem={media}
          tripId={place.tripId}
          unavailable={media.unavailable}
          style={styles.tileImage}
          contentFit="cover"
          accessibilityLabel={media.caption || `${place.title} slide ${slideIndex + 1}`}
        />
      )}

      <View testID={`carousel-slide-badge-${groupId}-${slideIndex}`} style={styles.orderPill}>
        <Text style={styles.orderPillText}>#{slideIndex + 1}</Text>
      </View>

      {showPlaceTag ? (
        <View style={styles.placeScrim}>
          <Text style={styles.placeScrimText} numberOfLines={1}>
            {place.title}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function CarouselCollagePreview({
  group,
  layout,
  onSelectSlide,
  onMoveSlide,
}: CarouselCollagePreviewProps) {
  const theme = Colors.light;
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);

  if (group.items.length === 0) return null;

  const showPlaceTags = group.placeIds.length > 1;

  if (layout === 'carousel') {
    const foundIndex = selectedMediaId
      ? group.items.findIndex((entry) => entry.media.id === selectedMediaId)
      : 0;
    const activeIndex = foundIndex >= 0 ? foundIndex : 0;
    const activeEntry = group.items[activeIndex] ?? group.items[0]!;
    const isFirst = activeIndex === 0;
    const isLast = activeIndex === group.items.length - 1;

    const activeTitle = activeEntry.place.title;
    const stageA11yLabel = `Slide ${activeIndex + 1} of ${group.items.length}: ${activeTitle}`;
    const activeImageLabel = activeEntry.media.caption || `${activeTitle} #${activeIndex + 1}`;

    const goSlide = (step: -1 | 1) => {
      const target = group.items[activeIndex + step];
      if (target) setSelectedMediaId(target.media.id);
    };

    return (
      <View testID={`carousel-preview-carousel-${group.id}`} style={styles.carouselPreviewWrap}>
        <View style={styles.stageContainer}>
          <Pressable
            testID={`carousel-stage-media-${group.id}`}
            accessibilityRole="button"
            accessibilityLabel={stageA11yLabel}
            onPress={() => onSelectSlide(activeEntry.media.id)}
            style={({ pressed }) => [styles.stageFrame, pressed && styles.pressed]}
          >
            {activeEntry.media.type === 'video' ? (
              <View style={styles.videoSurface}>
                <MaterialIcons name="play-circle-outline" size={44} color={Latte.white} />
                <View style={styles.videoTag}>
                  <MaterialIcons name="videocam" size={11} color={Latte.white} />
                  <Text style={styles.videoTagText}>Video</Text>
                </View>
              </View>
            ) : (
              <ResolvedMediaImage
                uri={activeEntry.media.uri}
                mediaItem={activeEntry.media}
                tripId={activeEntry.place.tripId}
                unavailable={activeEntry.media.unavailable}
                style={styles.tileImage}
                contentFit="cover"
                accessibilityLabel={activeImageLabel}
              />
            )}
          </Pressable>

          <View testID={`carousel-stage-counter-${group.id}`} style={styles.stageCounter}>
            <Text style={styles.stageCounterText}>
              {activeIndex + 1} / {group.items.length}
            </Text>
          </View>

          {group.items.length > 1 ? (
            <>
              <Pressable
                testID={`carousel-stage-prev-${group.id}`}
                accessibilityRole="button"
                accessibilityLabel="Previous slide"
                accessibilityState={{ disabled: isFirst }}
                disabled={isFirst}
                onPress={() => goSlide(-1)}
                style={({ pressed }) => [
                  styles.stageArrow,
                  styles.stageArrowLeft,
                  isFirst && styles.stageArrowDisabled,
                  pressed && !isFirst && styles.pressed,
                ]}
              >
                <MaterialIcons name="chevron-left" size={20} color={Latte.white} />
              </Pressable>

              <Pressable
                testID={`carousel-stage-next-${group.id}`}
                accessibilityRole="button"
                accessibilityLabel="Next slide"
                accessibilityState={{ disabled: isLast }}
                disabled={isLast}
                onPress={() => goSlide(1)}
                style={({ pressed }) => [
                  styles.stageArrow,
                  styles.stageArrowRight,
                  isLast && styles.stageArrowDisabled,
                  pressed && !isLast && styles.pressed,
                ]}
              >
                <MaterialIcons name="chevron-right" size={20} color={Latte.white} />
              </Pressable>
            </>
          ) : null}
        </View>

        {group.items.length > 1 ? (
          <View style={styles.dotsRow}>
            {group.items.map((entry, idx) => {
              const active = idx === activeIndex;
              return (
                <Pressable
                  key={entry.media.id}
                  testID={`carousel-dot-${group.id}-${idx}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Go to slide ${idx + 1}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelectedMediaId(entry.media.id)}
                  hitSlop={6}
                  style={[
                    styles.dot,
                    { backgroundColor: active ? theme.pillActive : Latte.surface2 },
                    active && styles.dotActive,
                  ]}
                />
              );
            })}
          </View>
        ) : null}

        <View style={[styles.stageMetaBar, { backgroundColor: theme.canvasMuted }]}>
          <View style={styles.stageMetaTextWrap}>
            <Text style={[styles.stageMetaPlace, { color: theme.text }]} numberOfLines={1}>
              #{activeIndex + 1} · {activeEntry.place.title}
            </Text>
            {activeEntry.media.caption ? (
              <Text style={[styles.stageMetaCaption, { color: theme.muted }]} numberOfLines={1}>
                {activeEntry.media.caption}
              </Text>
            ) : null}
          </View>

          {onMoveSlide && group.items.length > 1 ? (
            <View style={styles.stageReorderActions}>
              <Pressable
                testID={`carousel-slide-move-earlier-${group.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Move slide ${activeIndex + 1} earlier`}
                accessibilityState={{ disabled: isFirst }}
                disabled={isFirst}
                onPress={() => onMoveSlide(activeEntry.media.id, -1)}
                style={({ pressed }) => [
                  styles.reorderIconBtn,
                  { backgroundColor: theme.card },
                  isFirst && styles.reorderIconBtnDisabled,
                  pressed && !isFirst && styles.pressed,
                ]}
              >
                <MaterialIcons
                  name="arrow-back"
                  size={15}
                  color={isFirst ? Latte.overlay0 : theme.text}
                />
              </Pressable>
              <Pressable
                testID={`carousel-slide-move-later-${group.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Move slide ${activeIndex + 1} later`}
                accessibilityState={{ disabled: isLast }}
                disabled={isLast}
                onPress={() => onMoveSlide(activeEntry.media.id, 1)}
                style={({ pressed }) => [
                  styles.reorderIconBtn,
                  { backgroundColor: theme.card },
                  isLast && styles.reorderIconBtnDisabled,
                  pressed && !isLast && styles.pressed,
                ]}
              >
                <MaterialIcons
                  name="arrow-forward"
                  size={15}
                  color={isLast ? Latte.overlay0 : theme.text}
                />
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  if (layout === 'grid') {
    const rows = buildGridCollageRows(group.items.length);
    return (
      <View testID={`carousel-preview-grid-${group.id}`} style={styles.collageBoard}>
        {rows.map((rowIndices) => (
          <View
            key={`grid-row-${rowIndices.map((idx) => group.items[idx]?.media.id ?? idx).join('-')}`}
            style={styles.collageRow}
          >
            {rowIndices.map((slideIdx) => {
              const entry = group.items[slideIdx];
              if (!entry) return null;
              return (
                <View key={entry.media.id} style={styles.collageCell}>
                  <CollageTile
                    entry={entry}
                    groupId={group.id}
                    slideIndex={slideIdx}
                    showPlaceTag={showPlaceTags}
                    aspectRatio={1}
                    onPress={() => onSelectSlide(entry.media.id)}
                  />
                </View>
              );
            })}
          </View>
        ))}
      </View>
    );
  }

  const bands = buildEditorialCollageBands(group.items.length);
  return (
    <View testID={`carousel-preview-editorial-${group.id}`} style={styles.collageBoard}>
      {bands.map((band) => {
        if (band.type === 'hero-split') {
          const heroEntry = group.items[band.hero];
          const sideTop = group.items[band.side[0]];
          const sideBottom = group.items[band.side[1]];
          if (!heroEntry || !sideTop || !sideBottom) return null;

          return (
            <View
              key={`band-hero-${heroEntry.media.id}-${sideTop.media.id}-${sideBottom.media.id}`}
              style={styles.heroSplitBand}
            >
              <View style={styles.heroSplitMain}>
                <CollageTile
                  entry={heroEntry}
                  groupId={group.id}
                  slideIndex={band.hero}
                  showPlaceTag={showPlaceTags}
                  fillParent
                  onPress={() => onSelectSlide(heroEntry.media.id)}
                />
              </View>
              <View style={styles.heroSplitSide}>
                <View style={styles.heroSplitSideCell}>
                  <CollageTile
                    entry={sideTop}
                    groupId={group.id}
                    slideIndex={band.side[0]}
                    showPlaceTag={showPlaceTags}
                    fillParent
                    onPress={() => onSelectSlide(sideTop.media.id)}
                  />
                </View>
                <View style={styles.heroSplitSideCell}>
                  <CollageTile
                    entry={sideBottom}
                    groupId={group.id}
                    slideIndex={band.side[1]}
                    showPlaceTag={showPlaceTags}
                    fillParent
                    onPress={() => onSelectSlide(sideBottom.media.id)}
                  />
                </View>
              </View>
            </View>
          );
        }

        const isSingle = band.indices.length === 1;
        return (
          <View
            key={`band-row-${band.indices.map((idx) => group.items[idx]?.media.id ?? idx).join('-')}`}
            style={styles.collageRow}
          >
            {band.indices.map((slideIdx) => {
              const entry = group.items[slideIdx];
              if (!entry) return null;
              return (
                <View key={entry.media.id} style={styles.collageCell}>
                  <CollageTile
                    entry={entry}
                    groupId={group.id}
                    slideIndex={slideIdx}
                    showPlaceTag={showPlaceTags}
                    aspectRatio={isSingle ? 4 / 3 : 1}
                    onPress={() => onSelectSlide(entry.media.id)}
                  />
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.78,
  },
  collageBoard: {
    gap: 6,
    borderRadius: 14,
    overflow: 'hidden',
  },
  collageRow: {
    flexDirection: 'row',
    gap: 6,
  },
  collageCell: {
    flex: 1,
    minWidth: 0,
  },
  heroSplitBand: {
    flexDirection: 'row',
    gap: 6,
    width: '100%',
    aspectRatio: 3 / 2,
  },
  heroSplitMain: {
    flex: 2,
    minWidth: 0,
  },
  heroSplitSide: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  heroSplitSideCell: {
    flex: 1,
    minHeight: 0,
  },
  tile: {
    width: '100%',
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: Latte.mantle,
    position: 'relative',
  },
  tileFill: {
    flex: 1,
  },
  tileImage: {
    width: '100%',
    height: '100%',
  },
  videoSurface: {
    flex: 1,
    backgroundColor: Latte.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoTag: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(17, 17, 27, 0.72)',
  },
  videoTagText: {
    fontFamily: Fonts.sans,
    fontSize: 10,
    fontWeight: '700',
    color: Latte.white,
  },
  orderPill: {
    position: 'absolute',
    top: 6,
    left: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(17, 17, 27, 0.72)',
  },
  orderPillText: {
    fontFamily: Fonts.sans,
    fontSize: 10,
    fontWeight: '700',
    color: Latte.white,
  },
  placeScrim: {
    position: 'absolute',
    left: 6,
    right: 6,
    bottom: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(17, 17, 27, 0.58)',
  },
  placeScrimText: {
    fontFamily: Fonts.sans,
    fontSize: 10,
    fontWeight: '600',
    color: Latte.white,
  },
  carouselPreviewWrap: {
    gap: 10,
    alignItems: 'center',
  },
  stageContainer: {
    width: '100%',
    maxWidth: 420,
    aspectRatio: 1,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: Latte.mantle,
    position: 'relative',
  },
  stageFrame: {
    width: '100%',
    height: '100%',
  },
  stageCounter: {
    position: 'absolute',
    top: 10,
    right: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(17, 17, 27, 0.74)',
  },
  stageCounterText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    color: Latte.white,
  },
  stageArrow: {
    position: 'absolute',
    top: '50%',
    marginTop: -17,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(17, 17, 27, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageArrowLeft: {
    left: 10,
  },
  stageArrowRight: {
    right: 10,
  },
  stageArrowDisabled: {
    opacity: 0.28,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  dotActive: {
    width: 16,
  },
  stageMetaBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  stageMetaTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  stageMetaPlace: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '700',
  },
  stageMetaCaption: {
    fontFamily: Fonts.sans,
    fontSize: 12,
  },
  stageReorderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reorderIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reorderIconBtnDisabled: {
    opacity: 0.4,
  },
});

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Latte } from '@/constants/theme';
import { useSharingStore } from '@/store/sharing-store';
import { useSyncActions } from '@/store/sync-store';
import { generateId, MAX_MEDIA_PER_PLACE } from '@/store/trip-store';
import type { MediaItem } from '@/types/trip';
import {
  buildMediaItemsFromAssets,
  buildPickerOptions,
  getLimitReachedMessage,
  getPartialLimitMessage,
  getPermissionDeniedFeedback,
  getPickerErrorMessage,
  remainingMediaSlots,
  type MediaFeedback,
  type MediaSource,
} from '@/utils/media-picker';
import { moveMediaId, sortMediaForGallery } from '@/utils/media-gallery';
import { mediaStorageAdapter, supportsDurableMedia } from '@/utils/media-file-system';
import { pickAndPersistReplacementMedia } from '@/utils/media-replace';
import {
  formatMediaStorageUsage,
  getPersistenceFailureMessage,
  persistMediaFiles,
  UNSUPPORTED_STORAGE_NOTE,
} from '@/utils/media-storage';

import { MediaViewer } from './media-viewer';
import { ResolvedMediaImage, UnavailableMediaPlaceholder } from './resolved-media-image';

interface PlaceMediaSectionProps {
  tripId: string;
  placeId: string;
  media: MediaItem[];
  onAddMedia: (items: MediaItem[]) => void;
  onUpdateMedia: (item: MediaItem) => void;
  onRemoveMedia: (id: string) => void;
  onReorderMedia: (orderedIds: string[]) => void;
  onToggleHighlight: (id: string) => void;
}

const isWeb = Platform.OS === 'web';

export function PlaceMediaSection({
  tripId,
  placeId,
  media,
  onAddMedia,
  onUpdateMedia,
  onRemoveMedia,
  onReorderMedia,
  onToggleHighlight,
}: PlaceMediaSectionProps) {
  const { state: sharingState } = useSharingStore();
  const { mediaUploadById, placeMediaErrorById, retryMediaUpload, dismissPlaceMediaError } =
    useSyncActions();
  const sharingRecord = sharingState.byLocalTripId[tripId];
  const isSharedTrip = Boolean(sharingRecord);
  const placeSyncError = placeMediaErrorById[placeId] ?? null;

  const [isPicking, setIsPicking] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<MediaFeedback | null>(null);
  const [failedMediaKeys, setFailedMediaKeys] = useState<Record<string, true>>({});
  const pickingLockRef = useRef(false);

  function markMediaUnavailable(item: MediaItem) {
    const key = `${item.id}:${item.uri}`;
    setFailedMediaKeys((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }

  async function handleReadd(item: MediaItem) {
    if (pickingLockRef.current) return;
    pickingLockRef.current = true;
    setIsPicking(true);
    setFeedback(null);

    try {
      const result = await pickAndPersistReplacementMedia({
        tripId,
        placePinId: placeId,
        item,
      });
      if (result.kind === 'replaced') {
        onUpdateMedia(result.item);
        if (result.failedToStore) {
          setFeedback({ tone: 'error', message: getPersistenceFailureMessage(1) });
        }
      } else if (result.kind === 'feedback') {
        setFeedback(result.feedback);
      }
    } finally {
      pickingLockRef.current = false;
      setIsPicking(false);
    }
  }

  const orderedMedia = sortMediaForGallery(media);
  const remaining = remainingMediaSlots(media.length, MAX_MEDIA_PER_PLACE);
  const isAtLimit = remaining === 0;
  const buttonsDisabled = isAtLimit || isPicking;

  async function handlePick(source: MediaSource) {
    if (pickingLockRef.current) return;

    const slotsLeft = remainingMediaSlots(media.length, MAX_MEDIA_PER_PLACE);
    if (slotsLeft === 0) {
      setFeedback({ tone: 'info', message: getLimitReachedMessage(MAX_MEDIA_PER_PLACE) });
      return;
    }

    pickingLockRef.current = true;
    setIsPicking(true);
    setFeedback(null);

    try {
      // On web, expo-image-picker permissions are always granted; skipping the
      // extra async tick keeps the file dialog bound to the user's click event.
      if (!isWeb) {
        const permission =
          source === 'camera'
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();

        const hasAccess =
          permission.granted ||
          ('accessPrivileges' in permission && permission.accessPrivileges === 'limited');

        if (!hasAccess) {
          setFeedback(getPermissionDeniedFeedback(source, permission.canAskAgain));
          return;
        }
      }

      const options = buildPickerOptions(source, slotsLeft);
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);

      if (result.canceled || !result.assets?.length) {
        return;
      }

      const { items, acceptedAssets, skippedDueToLimit } = buildMediaItemsFromAssets({
        placePinId: placeId,
        assets: result.assets,
        existingCount: media.length,
        createId: generateId,
        max: MAX_MEDIA_PER_PLACE,
      });

      let storedItems = items;
      let failedToStore = 0;

      if (supportsDurableMedia && items.length > 0) {
        try {
          const stored = await persistMediaFiles({
            adapter: mediaStorageAdapter,
            tripId,
            placePinId: placeId,
            entries: items.map((item, index) => ({
              item,
              asset: acceptedAssets[index] ?? { uri: item.uri },
            })),
          });
          storedItems = stored.items;
          failedToStore = stored.failedIds.length;
        } catch {
          // Storage unavailable (e.g. permission or disk issue): keep session URIs.
          failedToStore = items.length;
        }
      }

      const author = sharingState.displayName.trim();
      const stampedItems =
        isSharedTrip && author
          ? storedItems.map((item) =>
              item.type === 'photo' ? { ...item, updatedBy: author } : item,
            )
          : storedItems;

      if (stampedItems.length > 0) {
        onAddMedia(stampedItems);
      }

      if (failedToStore > 0) {
        setFeedback({ tone: 'error', message: getPersistenceFailureMessage(failedToStore) });
      } else if (skippedDueToLimit > 0) {
        setFeedback({
          tone: 'info',
          message:
            items.length > 0
              ? getPartialLimitMessage(items.length, skippedDueToLimit, MAX_MEDIA_PER_PLACE)
              : getLimitReachedMessage(MAX_MEDIA_PER_PLACE),
        });
      }
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: getPickerErrorMessage(source, error),
      });
    } finally {
      pickingLockRef.current = false;
      setIsPicking(false);
    }
  }

  function handleMove(id: string, step: -1 | 1) {
    onReorderMedia(
      moveMediaId(
        orderedMedia.map((item) => item.id),
        id,
        step,
      ),
    );
  }

  function handleCaption(item: MediaItem, caption: string | undefined) {
    onUpdateMedia({ ...item, caption });
  }

  function handleRemove(id: string) {
    onRemoveMedia(id);
  }

  function handleOpenSettings() {
    Linking.openSettings().catch(() => {
      setFeedback({
        tone: 'error',
        message: 'Could not open device settings. Update Andia permissions manually in Settings.',
      });
    });
  }

  return (
    <View testID="place-media-section" style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Photos & Videos</Text>
        <View style={styles.headerBadges}>
          {isSharedTrip ? (
            <View testID="shared-media-usage" style={styles.usageBadge}>
              <Text style={styles.usageBadgeText}>
                {formatMediaStorageUsage(sharingRecord?.mediaBytes ?? 0)}
              </Text>
            </View>
          ) : null}
          <View
            testID="media-count-badge"
            style={[styles.countBadge, isAtLimit && styles.countBadgeFull]}
          >
            <Text style={[styles.countBadgeText, isAtLimit && styles.countBadgeTextFull]}>
              {media.length} / {MAX_MEDIA_PER_PLACE}
            </Text>
          </View>
        </View>
      </View>

      {placeSyncError ? (
        <View
          testID="media-sync-error"
          accessibilityRole="alert"
          style={[styles.feedbackBanner, styles.feedbackError]}
        >
          <MaterialIcons
            name="error-outline"
            size={18}
            color={Latte.red}
            style={styles.feedbackIcon}
          />
          <View style={styles.feedbackBody}>
            <Text style={[styles.feedbackText, styles.feedbackTextError]}>{placeSyncError}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss sync error"
            onPress={() => dismissPlaceMediaError(placeId)}
            hitSlop={8}
            style={styles.dismissButton}
          >
            <MaterialIcons name="close" size={16} color={Latte.overlay1} />
          </Pressable>
        </View>
      ) : null}

      {feedback ? (
        <View
          testID="media-feedback"
          accessibilityRole="alert"
          style={[
            styles.feedbackBanner,
            feedback.tone === 'error' ? styles.feedbackError : styles.feedbackInfo,
          ]}
        >
          <MaterialIcons
            name={feedback.tone === 'error' ? 'error-outline' : 'info-outline'}
            size={18}
            color={feedback.tone === 'error' ? Latte.red : Latte.blue}
            style={styles.feedbackIcon}
          />
          <View style={styles.feedbackBody}>
            <Text
              style={[
                styles.feedbackText,
                feedback.tone === 'error' ? styles.feedbackTextError : styles.feedbackTextInfo,
              ]}
            >
              {feedback.message}
            </Text>
            {feedback.canOpenSettings && !isWeb ? (
              <Pressable
                testID="media-open-settings"
                accessibilityRole="button"
                accessibilityLabel="Open device settings"
                onPress={handleOpenSettings}
                style={styles.settingsButton}
              >
                <Text style={styles.settingsButtonText}>Open Settings</Text>
              </Pressable>
            ) : null}
          </View>
          <Pressable
            testID="media-feedback-dismiss"
            accessibilityRole="button"
            accessibilityLabel="Dismiss message"
            onPress={() => setFeedback(null)}
            hitSlop={8}
            style={styles.dismissButton}
          >
            <MaterialIcons name="close" size={16} color={Latte.overlay1} />
          </Pressable>
        </View>
      ) : null}

      <View style={[styles.card, media.length === 0 && styles.cardEmpty]}>
        {media.length === 0 ? (
          <View testID="media-empty-state" style={styles.emptyHeader}>
            <View style={styles.emptyIconWrap}>
              <MaterialIcons name="photo-camera" size={24} color={Latte.mauve} />
            </View>
            <Text style={styles.emptyTitle}>Capture this stop</Text>
            <Text style={styles.emptySubtitle}>
              Attach up to {MAX_MEDIA_PER_PLACE} photos or videos directly to this place.
            </Text>
          </View>
        ) : (
          <View testID="media-preview-list" style={styles.grid}>
            {[orderedMedia.slice(0, 2), orderedMedia.slice(2, 4)]
              .filter((row) => row.length > 0)
              .map((row, rowIndex) => (
                <View key={row.map((item) => item.id).join('-')} style={styles.gridRow}>
                  {row.map((item, colIndex) => {
                    const index = rowIndex * 2 + colIndex;
                    const isUnavailable =
                      Boolean(item.unavailable) ||
                      Boolean(failedMediaKeys[`${item.id}:${item.uri}`]);
                    const uploadState = mediaUploadById[item.id];
                    return (
                      <View key={item.id} style={styles.tile}>
                        {isUnavailable ? (
                          <UnavailableMediaPlaceholder
                            variant="tile"
                            onRemove={() => handleRemove(item.id)}
                            onReadd={() => void handleReadd(item)}
                          />
                        ) : (
                          <>
                            <Pressable
                              testID={`media-item-${index}`}
                              accessibilityRole="button"
                              accessibilityLabel={`Open ${item.type === 'video' ? 'video' : 'photo'} ${index + 1} of ${media.length}`}
                              onPress={() => setViewerId(item.id)}
                              style={({ pressed }) => [
                                styles.tilePress,
                                pressed && styles.actionButtonPressed,
                              ]}
                            >
                              {item.type === 'video' ? (
                                <View testID={`media-video-tile-${index}`} style={styles.videoTile}>
                                  <MaterialIcons
                                    name="play-circle-outline"
                                    size={34}
                                    color={Latte.white}
                                  />
                                  <View testID="media-video-badge" style={styles.videoBadge}>
                                    <MaterialIcons name="videocam" size={12} color={Latte.white} />
                                    <Text style={styles.videoBadgeText}>Video</Text>
                                  </View>
                                  {isSharedTrip ? (
                                    <View
                                      testID="video-local-only-badge"
                                      style={styles.localOnlyBadge}
                                    >
                                      <Text style={styles.localOnlyBadgeText}>
                                        Only on this device
                                      </Text>
                                    </View>
                                  ) : null}
                                </View>
                              ) : (
                                <ResolvedMediaImage
                                  uri={item.uri}
                                  mediaItem={item}
                                  tripId={tripId}
                                  style={styles.photoImage}
                                  contentFit="cover"
                                  accessibilityLabel={`Photo ${index + 1}`}
                                  onUnavailable={() => markMediaUnavailable(item)}
                                />
                              )}
                            </Pressable>
                            {item.type === 'photo' && isSharedTrip && item.updatedBy ? (
                              <View testID={`media-uploader-${index}`} style={styles.uploaderBadge}>
                                <Text style={styles.uploaderBadgeText} numberOfLines={1}>
                                  {item.updatedBy}
                                </Text>
                              </View>
                            ) : null}
                            {uploadState?.status === 'uploading' ? (
                              <View
                                testID={`media-upload-status-${index}`}
                                style={styles.uploadStatusOverlay}
                              >
                                <Text style={styles.uploadStatusText}>Uploading…</Text>
                              </View>
                            ) : uploadState?.status === 'error' ? (
                              <Pressable
                                testID={`media-upload-retry-${index}`}
                                accessibilityRole="button"
                                accessibilityLabel={`Retry uploading photo ${index + 1}`}
                                onPress={() => retryMediaUpload(tripId, item.id)}
                                style={styles.uploadRetryOverlay}
                              >
                                <MaterialIcons name="refresh" size={12} color={Latte.white} />
                                <Text style={styles.uploadStatusText}>Retry</Text>
                              </Pressable>
                            ) : null}
                            <Pressable
                              testID={`media-highlight-toggle-${index}`}
                              accessibilityRole="button"
                              accessibilityLabel={
                                item.isHighlight ? 'Remove from highlights' : 'Mark as highlight'
                              }
                              accessibilityState={{ selected: Boolean(item.isHighlight) }}
                              onPress={() => onToggleHighlight(item.id)}
                              hitSlop={6}
                              style={({ pressed }) => [
                                styles.highlightToggle,
                                item.isHighlight && styles.highlightToggleActive,
                                pressed && styles.actionButtonPressed,
                              ]}
                            >
                              <MaterialIcons
                                name={item.isHighlight ? 'star' : 'star-border'}
                                size={15}
                                color={Latte.white}
                              />
                            </Pressable>
                          </>
                        )}
                      </View>
                    );
                  })}
                  {row.length === 1 ? <View style={styles.tileSpacer} /> : null}
                </View>
              ))}
          </View>
        )}

        <View style={styles.actionsRow}>
          <Pressable
            testID="media-camera-button"
            accessibilityRole="button"
            accessibilityLabel={
              isAtLimit
                ? `Camera unavailable, ${MAX_MEDIA_PER_PLACE} item limit reached`
                : 'Add photo or video from camera'
            }
            accessibilityState={{ disabled: buttonsDisabled }}
            disabled={buttonsDisabled}
            onPress={() => handlePick('camera')}
            style={({ pressed }) => [
              styles.actionButton,
              styles.cameraButton,
              buttonsDisabled && styles.actionButtonDisabled,
              pressed && !buttonsDisabled && styles.actionButtonPressed,
            ]}
          >
            <MaterialIcons
              name="photo-camera"
              size={18}
              color={buttonsDisabled ? Latte.overlay0 : Latte.mauve}
            />
            <Text
              style={[
                styles.actionLabel,
                styles.cameraLabel,
                buttonsDisabled && styles.actionLabelDisabled,
              ]}
            >
              Camera
            </Text>
          </Pressable>

          <Pressable
            testID="media-gallery-button"
            accessibilityRole="button"
            accessibilityLabel={
              isAtLimit
                ? `Gallery unavailable, ${MAX_MEDIA_PER_PLACE} item limit reached`
                : 'Add photos or videos from gallery'
            }
            accessibilityState={{ disabled: buttonsDisabled }}
            disabled={buttonsDisabled}
            onPress={() => handlePick('gallery')}
            style={({ pressed }) => [
              styles.actionButton,
              styles.galleryButton,
              buttonsDisabled && styles.actionButtonDisabled,
              pressed && !buttonsDisabled && styles.actionButtonPressed,
            ]}
          >
            <MaterialIcons
              name="photo-library"
              size={18}
              color={buttonsDisabled ? Latte.overlay0 : Latte.text}
            />
            <Text style={[styles.actionLabel, buttonsDisabled && styles.actionLabelDisabled]}>
              Gallery
            </Text>
          </Pressable>
        </View>

        {isAtLimit ? (
          <View testID="media-limit-notice" style={styles.limitRow}>
            <MaterialIcons name="check-circle-outline" size={15} color={Latte.subtext0} />
            <Text style={styles.limitText}>{getLimitReachedMessage(MAX_MEDIA_PER_PLACE)}</Text>
          </View>
        ) : null}
      </View>

      <MediaViewer
        visible={viewerId !== null}
        media={orderedMedia}
        activeId={viewerId}
        tripId={tripId}
        isSharedTrip={isSharedTrip}
        onChangeActive={setViewerId}
        onClose={() => setViewerId(null)}
        onUpdateCaption={handleCaption}
        onMove={handleMove}
        onRemove={handleRemove}
        onReadd={(target) => void handleReadd(target)}
        onToggleHighlight={onToggleHighlight}
      />

      {!supportsDurableMedia ? (
        <Text testID="media-storage-note" style={styles.storageNote}>
          {UNSUPPORTED_STORAGE_NOTE}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: 20,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Latte.subtext1,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  headerBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  usageBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: Latte.mauve + '16',
  },
  usageBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: Latte.mauve,
  },
  localOnlyBadge: {
    position: 'absolute',
    left: 8,
    top: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(17, 17, 27, 0.72)',
  },
  localOnlyBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: Latte.white,
  },
  uploaderBadge: {
    position: 'absolute',
    left: 7,
    bottom: 7,
    maxWidth: '72%',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(17, 17, 27, 0.62)',
  },
  uploaderBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: Latte.white,
  },
  uploadStatusOverlay: {
    position: 'absolute',
    right: 7,
    bottom: 7,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(136, 57, 239, 0.85)',
  },
  uploadRetryOverlay: {
    position: 'absolute',
    right: 7,
    bottom: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(210, 15, 57, 0.9)',
  },
  uploadStatusText: {
    fontSize: 10,
    fontWeight: '700',
    color: Latte.white,
  },
  countBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: Latte.surface0,
  },
  countBadgeFull: {
    backgroundColor: Latte.peach + '20',
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: Latte.subtext1,
  },
  countBadgeTextFull: {
    color: Latte.peach,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  feedbackError: {
    backgroundColor: Latte.red + '10',
    borderColor: Latte.red + '38',
  },
  feedbackInfo: {
    backgroundColor: Latte.blue + '10',
    borderColor: Latte.blue + '38',
  },
  feedbackIcon: {
    marginTop: 1,
  },
  feedbackBody: {
    flex: 1,
    gap: 8,
  },
  feedbackText: {
    fontSize: 13,
    lineHeight: 18,
  },
  feedbackTextError: {
    color: Latte.red,
  },
  feedbackTextInfo: {
    color: Latte.text,
  },
  settingsButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: Latte.white,
    borderWidth: 1,
    borderColor: Latte.red + '55',
  },
  settingsButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: Latte.red,
  },
  dismissButton: {
    padding: 2,
  },
  card: {
    backgroundColor: Latte.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Latte.surface0,
    padding: 14,
    gap: 12,
  },
  cardEmpty: {
    borderColor: Latte.surface1,
    borderStyle: 'dashed',
    padding: 18,
    gap: 14,
  },
  emptyHeader: {
    alignItems: 'center',
    gap: 6,
  },
  emptyIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Latte.mauve + '14',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Latte.text,
  },
  emptySubtitle: {
    fontSize: 13,
    color: Latte.subtext0,
    textAlign: 'center',
    lineHeight: 18,
  },
  grid: {
    gap: 10,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  tile: {
    flex: 1,
    aspectRatio: 4 / 3,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: Latte.mantle,
    borderWidth: 1,
    borderColor: Latte.surface0,
  },
  tilePress: {
    flex: 1,
  },
  highlightToggle: {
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
  highlightToggleActive: {
    backgroundColor: Latte.yellow,
  },
  tileSpacer: {
    flex: 1,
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
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  videoBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Latte.white,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  cameraButton: {
    backgroundColor: Latte.mauve + '14',
    borderColor: Latte.mauve + '44',
  },
  galleryButton: {
    backgroundColor: Latte.base,
    borderColor: Latte.surface1,
  },
  actionButtonDisabled: {
    backgroundColor: Latte.mantle,
    borderColor: Latte.surface0,
    opacity: 0.65,
  },
  actionButtonPressed: {
    opacity: 0.75,
  },
  actionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: Latte.text,
  },
  cameraLabel: {
    color: Latte.mauve,
  },
  actionLabelDisabled: {
    color: Latte.overlay0,
  },
  limitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 2,
  },
  limitText: {
    flex: 1,
    fontSize: 12,
    color: Latte.subtext0,
    lineHeight: 17,
  },
  storageNote: {
    fontSize: 12,
    color: Latte.overlay0,
    lineHeight: 17,
  },
});

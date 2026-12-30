import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ResolvedMediaImage, UnavailableMediaPlaceholder } from '@/components/resolved-media-image';

import { Latte } from '@/constants/theme';
import type { MediaItem } from '@/types/trip';
import { confirmDestructive } from '@/utils/confirm';
import { MEDIA_CAPTION_MAX_LENGTH, normalizeCaption } from '@/utils/media-gallery';

interface MediaViewerProps {
  visible: boolean;
  media: MediaItem[];
  activeId: string | null;
  tripId?: string;
  isSharedTrip?: boolean;
  onChangeActive: (id: string) => void;
  onClose: () => void;
  onUpdateCaption: (item: MediaItem, caption: string | undefined) => void;
  onMove: (id: string, step: -1 | 1) => void;
  onRemove: (id: string) => void;
  onReadd?: (item: MediaItem) => void;
  onToggleHighlight?: (id: string) => void;
  moveContext?: 'stop' | 'story';
}

export function MediaViewer({
  visible,
  media,
  activeId,
  tripId,
  isSharedTrip = false,
  onChangeActive,
  onClose,
  onUpdateCaption,
  onMove,
  onRemove,
  onReadd,
  onToggleHighlight,
  moveContext = 'stop',
}: MediaViewerProps) {
  const index = Math.max(
    0,
    media.findIndex((item) => item.id === activeId),
  );
  const item = media[index];
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  const captionDraft = draft && draft.id === item?.id ? draft.text : (item?.caption ?? '');
  const setCaptionDraft = (text: string) => setDraft({ id: item?.id ?? '', text });

  if (!item) return null;

  const isFirst = index === 0;
  const isLast = index === media.length - 1;
  const captionChanged = normalizeCaption(captionDraft) !== item.caption;

  function go(step: -1 | 1) {
    const next = media[index + step];
    if (next) onChangeActive(next.id);
  }

  function saveCaption() {
    if (!captionChanged) return;
    onUpdateCaption(item, normalizeCaption(captionDraft));
  }

  function handleToggleHighlight() {
    if (!onToggleHighlight) return;
    const removingFromStory = moveContext === 'story' && Boolean(item.isHighlight);
    const neighbour = removingFromStory ? (media[index + 1] ?? media[index - 1]) : undefined;
    onToggleHighlight(item.id);
    if (removingFromStory) {
      if (neighbour) {
        onChangeActive(neighbour.id);
      } else {
        onClose();
      }
    }
  }

  function handleRemove() {
    confirmDestructive(
      'Remove photo or video',
      'This removes it from this stop. This cannot be undone.',
      () => {
        const neighbour = media[index + 1] ?? media[index - 1];
        onRemove(item.id);
        if (neighbour) {
          onChangeActive(neighbour.id);
        } else {
          onClose();
        }
      },
      'Remove',
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent={false}
      onRequestClose={onClose}
      testID="media-viewer"
    >
      <View style={styles.root}>
        <View style={styles.topBar}>
          <Pressable
            testID="media-viewer-close"
            accessibilityRole="button"
            accessibilityLabel="Close viewer"
            onPress={onClose}
            hitSlop={8}
            style={styles.iconButton}
          >
            <MaterialIcons name="close" size={24} color={Latte.white} />
          </Pressable>
          <Text testID="media-viewer-counter" style={styles.counter}>
            {index + 1} / {media.length}
          </Text>
          <View style={styles.topBarActions}>
            {onToggleHighlight && !item.unavailable ? (
              <Pressable
                testID="media-viewer-highlight"
                accessibilityRole="button"
                accessibilityLabel={
                  item.isHighlight ? 'Remove from highlights' : 'Mark as highlight'
                }
                accessibilityState={{ selected: Boolean(item.isHighlight) }}
                onPress={handleToggleHighlight}
                hitSlop={8}
                style={styles.iconButton}
              >
                <MaterialIcons
                  name={item.isHighlight ? 'star' : 'star-border'}
                  size={24}
                  color={item.isHighlight ? Latte.yellow : Latte.white}
                />
              </Pressable>
            ) : null}
            <Pressable
              testID="media-viewer-remove"
              accessibilityRole="button"
              accessibilityLabel="Remove this photo or video"
              onPress={handleRemove}
              hitSlop={8}
              style={styles.iconButton}
            >
              <MaterialIcons name="delete-outline" size={24} color={Latte.white} />
            </Pressable>
          </View>
        </View>

        <View style={styles.stage}>
          <Pressable
            testID="media-viewer-prev"
            accessibilityRole="button"
            accessibilityLabel="Previous"
            accessibilityState={{ disabled: isFirst }}
            disabled={isFirst}
            onPress={() => go(-1)}
            style={[styles.navButton, isFirst && styles.navButtonDisabled]}
          >
            <MaterialIcons name="chevron-left" size={32} color={Latte.white} />
          </Pressable>

          <View style={styles.mediaFrame}>
            {item.unavailable ? (
              <UnavailableMediaPlaceholder
                variant="viewer"
                onRemove={handleRemove}
                onReadd={onReadd ? () => onReadd(item) : undefined}
              />
            ) : item.type === 'video' ? (
              <View testID="media-viewer-video" style={styles.videoPlaceholder}>
                <MaterialIcons name="play-circle-outline" size={64} color={Latte.white} />
                <Text style={styles.videoLabel}>
                  {isSharedTrip ? 'Video · Only on this device' : 'Video'}
                </Text>
              </View>
            ) : (
              <ResolvedMediaImage
                testID="media-viewer-image"
                uri={item.uri}
                mediaItem={item}
                tripId={tripId}
                variant="viewer"
                style={styles.image}
                contentFit="contain"
                accessibilityLabel={`Photo ${index + 1}`}
                onRemove={handleRemove}
                onReadd={onReadd ? () => onReadd(item) : undefined}
              />
            )}
          </View>

          <Pressable
            testID="media-viewer-next"
            accessibilityRole="button"
            accessibilityLabel="Next"
            accessibilityState={{ disabled: isLast }}
            disabled={isLast}
            onPress={() => go(1)}
            style={[styles.navButton, isLast && styles.navButtonDisabled]}
          >
            <MaterialIcons name="chevron-right" size={32} color={Latte.white} />
          </Pressable>
        </View>

        <View style={styles.bottomPanel}>
          {isSharedTrip && item.type === 'photo' && item.updatedBy ? (
            <Text testID="media-viewer-uploader" style={styles.uploaderLabel}>
              Added by {item.updatedBy}
            </Text>
          ) : null}
          <View style={styles.moveRow}>
            <Pressable
              testID="media-viewer-move-left"
              accessibilityRole="button"
              accessibilityLabel={
                moveContext === 'story' ? 'Move earlier in story' : 'Move earlier in the stop'
              }
              accessibilityState={{ disabled: isFirst }}
              disabled={isFirst}
              onPress={() => onMove(item.id, -1)}
              style={[styles.moveButton, isFirst && styles.moveButtonDisabled]}
            >
              <MaterialIcons name="arrow-back" size={18} color={Latte.white} />
              <Text style={styles.moveLabel}>Move earlier</Text>
            </Pressable>
            <Pressable
              testID="media-viewer-move-right"
              accessibilityRole="button"
              accessibilityLabel={
                moveContext === 'story' ? 'Move later in story' : 'Move later in the stop'
              }
              accessibilityState={{ disabled: isLast }}
              disabled={isLast}
              onPress={() => onMove(item.id, 1)}
              style={[styles.moveButton, isLast && styles.moveButtonDisabled]}
            >
              <Text style={styles.moveLabel}>Move later</Text>
              <MaterialIcons name="arrow-forward" size={18} color={Latte.white} />
            </Pressable>
          </View>

          <View style={styles.captionRow}>
            <TextInput
              testID="media-viewer-caption"
              accessibilityLabel="Caption"
              placeholder="Add a caption"
              placeholderTextColor={Latte.overlay1}
              value={captionDraft}
              onChangeText={setCaptionDraft}
              maxLength={MEDIA_CAPTION_MAX_LENGTH}
              onSubmitEditing={saveCaption}
              returnKeyType="done"
              style={styles.captionInput}
            />
            <Pressable
              testID="media-viewer-caption-save"
              accessibilityRole="button"
              accessibilityLabel="Save caption"
              accessibilityState={{ disabled: !captionChanged }}
              disabled={!captionChanged}
              onPress={saveCaption}
              style={[styles.saveButton, !captionChanged && styles.moveButtonDisabled]}
            >
              <Text style={styles.saveLabel}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Latte.text,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 52,
    paddingBottom: 12,
  },
  topBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconButton: {
    padding: 6,
  },
  counter: {
    fontSize: 14,
    fontWeight: '700',
    color: Latte.white,
  },
  stage: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  navButton: {
    paddingHorizontal: 6,
  },
  navButtonDisabled: {
    opacity: 0.25,
  },
  mediaFrame: {
    flex: 1,
    height: '100%',
  },
  image: {
    flex: 1,
  },
  videoPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  videoLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: Latte.white,
  },
  uploaderLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Latte.overlay2,
    textAlign: 'center',
  },
  bottomPanel: {
    padding: 16,
    paddingBottom: 36,
    gap: 12,
    backgroundColor: Latte.text,
  },
  moveRow: {
    flexDirection: 'row',
    gap: 10,
  },
  moveButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Latte.overlay0,
  },
  moveButtonDisabled: {
    opacity: 0.35,
  },
  moveLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Latte.white,
  },
  captionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  captionInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: Latte.surface0,
    color: Latte.white,
    fontSize: 14,
  },
  saveButton: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: Latte.mauve,
  },
  saveLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: Latte.white,
  },
});

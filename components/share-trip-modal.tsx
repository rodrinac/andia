import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Fonts, Latte } from '@/constants/theme';
import { useOnlineStatus } from '@/hooks/use-online-status';
import { buildShareLink, MAX_DISPLAY_NAME_LENGTH } from '@/store/sharing-state';
import { useSharingStore } from '@/store/sharing-store';
import type { MediaItem, PlacePin, Trip } from '@/types/trip';
import { confirmDestructive } from '@/utils/confirm';
import { formatMediaStorageUsage } from '@/utils/media-storage';
import { createSharedTrip, deleteSharedTrip, rotateSharedTripLink } from '@/utils/shared-trip-api';

type ShareTripModalProps = {
  visible: boolean;
  trip: Trip;
  places: readonly PlacePin[];
  media: readonly MediaItem[];
  onClose: () => void;
};

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') {
    return false;
  }
  if (typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback for restricted browser contexts.
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function ShareTripModal({ visible, trip, places, media, onClose }: ShareTripModalProps) {
  const { state: sharingState, dispatch: sharingDispatch } = useSharingStore();
  const isOnline = useOnlineStatus();

  const [busyAction, setBusyAction] = useState<'create' | 'rotate' | 'stop' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [ownerNameDraft, setOwnerNameDraft] = useState<string | null>(null);

  const record = sharingState.byLocalTripId[trip.id];
  const isOwner = record?.role === 'owner' && Boolean(record.ownerToken);
  const shareUrl = record?.shareToken ? buildShareLink(record.shareToken) : null;
  const ownerName = ownerNameDraft ?? sharingState.displayName;
  const isBusy = busyAction !== null;

  function resetFeedback() {
    setError(null);
    setCopied(false);
  }

  function handleClose() {
    if (isBusy) return;
    resetFeedback();
    onClose();
  }

  async function handleCreateLink() {
    if (isBusy || !isOnline) return;
    resetFeedback();
    setBusyAction('create');
    try {
      const author = ownerName.trim();
      const result = await createSharedTrip({
        trip,
        places,
        media,
        ...(author ? { author } : {}),
      });
      if (author) {
        sharingDispatch({ type: 'SET_DISPLAY_NAME', displayName: author });
      }
      sharingDispatch({
        type: 'SET_TRIP_SHARING',
        record: {
          localTripId: trip.id,
          sharedTripId: result.tripId,
          role: 'owner',
          shareToken: result.shareToken,
          ownerToken: result.ownerToken,
          lastRev: result.rev,
          sharedAt: new Date().toISOString(),
        },
      });
      setOwnerNameDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create a share link right now.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyLink() {
    if (!shareUrl) return;
    setError(null);
    if (Platform.OS === 'web') {
      const didCopy = await copyTextToClipboard(shareUrl);
      if (didCopy) {
        setCopied(true);
        return;
      }
      setError('Could not copy automatically. Select the link above to copy it.');
      return;
    }
    try {
      await Share.share({ title: trip.title, message: shareUrl });
      setCopied(true);
    } catch {
      setError('Unable to share the link right now.');
    }
  }

  async function handleNativeShare() {
    if (!shareUrl) return;
    setError(null);
    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function'
    ) {
      try {
        await navigator.share({
          title: trip.title,
          text: `Join my "${trip.title}" trip on Andia:`,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        // Fall back to copy when Web Share fails.
      }
    }
    if (Platform.OS === 'web') {
      await handleCopyLink();
      return;
    }
    try {
      await Share.share({
        title: trip.title,
        message: `Join my "${trip.title}" trip on Andia: ${shareUrl}`,
      });
    } catch {
      setError('Unable to open the share sheet right now.');
    }
  }

  async function executeRotateLink() {
    if (!record?.ownerToken || isBusy || !isOnline) return;
    resetFeedback();
    setBusyAction('rotate');
    try {
      const result = await rotateSharedTripLink(record.ownerToken);
      sharingDispatch({
        type: 'UPDATE_SHARE_TOKEN',
        localTripId: trip.id,
        shareToken: result.shareToken,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to regenerate the link right now.');
    } finally {
      setBusyAction(null);
    }
  }

  function handleRotateLink() {
    if (!record?.ownerToken || isBusy || !isOnline) return;
    confirmDestructive(
      'Regenerate share link?',
      'The current link will stop working immediately and everyone with it will lose access. You will need to send the new link.',
      () => {
        void executeRotateLink();
      },
      'Regenerate',
    );
  }

  async function executeStopSharing() {
    if (!record?.ownerToken || isBusy || !isOnline) return;
    resetFeedback();
    setBusyAction('stop');
    try {
      await deleteSharedTrip(record.ownerToken);
      sharingDispatch({ type: 'REMOVE_TRIP_SHARING', localTripId: trip.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to stop sharing right now.');
    } finally {
      setBusyAction(null);
    }
  }

  function handleStopSharing() {
    if (!record?.ownerToken || isBusy || !isOnline) return;
    confirmDestructive(
      'Stop sharing this trip?',
      'This deletes the shared cloud copy and revokes all links. Your local trip on this device stays safe.',
      () => {
        void executeStopSharing();
      },
      'Stop sharing',
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close share dialog"
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
        />
        <View testID="share-trip-modal" style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <MaterialIcons name="share" size={20} color={Latte.mauve} />
              <Text style={styles.title} numberOfLines={1}>
                Share trip
              </Text>
            </View>
            <Pressable
              testID="share-modal-close"
              accessibilityRole="button"
              accessibilityLabel="Close share trip modal"
              disabled={isBusy}
              onPress={handleClose}
              hitSlop={8}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
            >
              <MaterialIcons name="close" size={20} color={Latte.subtext0} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <Text style={styles.tripLabel} numberOfLines={1}>
              {trip.emoji ? `${trip.emoji} ` : ''}
              {trip.title}
            </Text>

            {!isOnline ? (
              <View testID="share-offline-banner" style={styles.offlineBanner}>
                <MaterialIcons name="wifi-off" size={16} color={Latte.peach} />
                <Text style={styles.offlineText}>
                  You are offline. Connect to the internet to share or manage links.
                </Text>
              </View>
            ) : null}

            <View testID="share-permission-warning" style={styles.warningBox}>
              <MaterialIcons name="info-outline" size={17} color={Latte.mauve} />
              <Text style={styles.warningText}>
                Anyone with the link can view and edit this trip.
              </Text>
            </View>

            {!record ? (
              <View style={styles.section}>
                <Text style={styles.helperText}>
                  Create a unique link so friends can view stops, add new ones, and share photos
                  together. Videos stay on this device.
                </Text>

                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Display name (optional)</Text>
                  <TextInput
                    testID="share-owner-name-input"
                    value={ownerName}
                    onChangeText={setOwnerNameDraft}
                    placeholder="Your name"
                    placeholderTextColor={Latte.overlay0}
                    maxLength={MAX_DISPLAY_NAME_LENGTH}
                    editable={!isBusy}
                    style={styles.input}
                  />
                </View>

                <Pressable
                  testID="create-share-link-button"
                  accessibilityRole="button"
                  accessibilityLabel="Create share link"
                  disabled={isBusy || !isOnline}
                  onPress={() => {
                    void handleCreateLink();
                  }}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    (isBusy || !isOnline) && styles.buttonDisabled,
                    pressed && !isBusy && isOnline && styles.pressed,
                  ]}
                >
                  {busyAction === 'create' ? (
                    <ActivityIndicator size="small" color={Latte.white} />
                  ) : (
                    <MaterialIcons name="link" size={18} color={Latte.white} />
                  )}
                  <Text style={styles.primaryButtonText}>
                    {busyAction === 'create' ? 'Creating link…' : 'Create share link'}
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.section}>
                {shareUrl ? (
                  <>
                    <View style={styles.linkCard}>
                      <Text style={styles.fieldLabel}>Share link</Text>
                      <Text testID="share-link-value" selectable style={styles.linkValue}>
                        {shareUrl}
                      </Text>
                    </View>

                    <Text testID="share-modal-storage-usage" style={styles.storageUsageText}>
                      Storage used: {formatMediaStorageUsage(record.mediaBytes ?? 0)}
                    </Text>

                    <View style={styles.actionRow}>
                      <Pressable
                        testID="copy-share-link-button"
                        accessibilityRole="button"
                        accessibilityLabel="Copy share link"
                        disabled={isBusy}
                        onPress={() => {
                          void handleCopyLink();
                        }}
                        style={({ pressed }) => [
                          styles.primaryButton,
                          styles.rowButton,
                          pressed && !isBusy && styles.pressed,
                        ]}
                      >
                        <MaterialIcons
                          name={copied ? 'check' : 'content-copy'}
                          size={17}
                          color={Latte.white}
                        />
                        <Text style={styles.primaryButtonText}>
                          {copied ? 'Copied!' : 'Copy link'}
                        </Text>
                      </Pressable>

                      <Pressable
                        testID="native-share-link-button"
                        accessibilityRole="button"
                        accessibilityLabel="Share link"
                        disabled={isBusy}
                        onPress={() => {
                          void handleNativeShare();
                        }}
                        style={({ pressed }) => [
                          styles.secondaryButton,
                          styles.rowButton,
                          pressed && !isBusy && styles.pressed,
                        ]}
                      >
                        <MaterialIcons name="ios-share" size={17} color={Latte.text} />
                        <Text style={styles.secondaryButtonText}>Share</Text>
                      </Pressable>
                    </View>

                    {copied ? (
                      <Text
                        testID="share-copied-feedback"
                        accessibilityLiveRegion="polite"
                        style={styles.copiedText}
                      >
                        Link copied to clipboard.
                      </Text>
                    ) : null}
                  </>
                ) : (
                  <View style={styles.revokedNotice}>
                    <Text style={styles.revokedText}>Share link is currently revoked.</Text>
                  </View>
                )}

                {isOwner ? (
                  <View style={styles.ownerSection}>
                    <Text style={styles.ownerLabel}>Owner controls</Text>
                    <Pressable
                      testID="rotate-share-link-button"
                      accessibilityRole="button"
                      accessibilityLabel={shareUrl ? 'Regenerate link' : 'Generate new link'}
                      disabled={isBusy || !isOnline}
                      onPress={handleRotateLink}
                      style={({ pressed }) => [
                        styles.secondaryButton,
                        (isBusy || !isOnline) && styles.buttonDisabled,
                        pressed && !isBusy && isOnline && styles.pressed,
                      ]}
                    >
                      {busyAction === 'rotate' ? (
                        <ActivityIndicator size="small" color={Latte.text} />
                      ) : (
                        <MaterialIcons name="refresh" size={17} color={Latte.text} />
                      )}
                      <Text style={styles.secondaryButtonText}>
                        {shareUrl ? 'Regenerate link' : 'Generate new link'}
                      </Text>
                    </Pressable>
                    <Text style={styles.ownerHint}>
                      Regenerating revokes the current link right away so previous collaborators
                      lose access.
                    </Text>

                    <Pressable
                      testID="stop-sharing-button"
                      accessibilityRole="button"
                      accessibilityLabel="Stop sharing"
                      disabled={isBusy || !isOnline}
                      onPress={handleStopSharing}
                      style={({ pressed }) => [
                        styles.dangerButton,
                        (isBusy || !isOnline) && styles.buttonDisabled,
                        pressed && !isBusy && isOnline && styles.pressed,
                      ]}
                    >
                      {busyAction === 'stop' ? (
                        <ActivityIndicator size="small" color={Latte.red} />
                      ) : (
                        <MaterialIcons name="link-off" size={17} color={Latte.red} />
                      )}
                      <Text style={styles.dangerButtonText}>Stop sharing</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Text testID="share-collaborator-notice" style={styles.collaboratorNote}>
                    You joined this shared trip as a collaborator.
                  </Text>
                )}
              </View>
            )}

            {error ? (
              <Text
                testID="share-modal-error"
                accessibilityLiveRegion="polite"
                style={styles.errorText}
              >
                {error}
              </Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(76, 79, 105, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '88%',
    backgroundColor: Latte.base,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Latte.surface0,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Latte.surface0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    fontWeight: '700',
    color: Latte.text,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.surface0,
  },
  body: {
    padding: 18,
    gap: 14,
  },
  tripLabel: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '600',
    color: Latte.text,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: `${Latte.peach}1A`,
    borderColor: `${Latte.peach}55`,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  offlineText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 16,
    color: Latte.text,
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: `${Latte.mauve}14`,
    borderColor: `${Latte.mauve}40`,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  warningText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: Latte.text,
  },
  section: {
    gap: 12,
  },
  helperText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: Latte.subtext0,
  },
  field: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
    color: Latte.subtext0,
  },
  input: {
    backgroundColor: Latte.mantle,
    borderWidth: 1,
    borderColor: Latte.surface1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Latte.text,
  },
  linkCard: {
    backgroundColor: Latte.mantle,
    borderWidth: 1,
    borderColor: Latte.surface1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  linkValue: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Latte.blue,
    fontWeight: '500',
  },
  storageUsageText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
    color: Latte.subtext0,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  rowButton: {
    flex: 1,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Latte.mauve,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  primaryButtonText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    color: Latte.white,
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Latte.surface0,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  secondaryButtonText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    color: Latte.text,
  },
  dangerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: `${Latte.red}14`,
    borderWidth: 1,
    borderColor: `${Latte.red}44`,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  dangerButtonText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    color: Latte.red,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.78,
  },
  copiedText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
    color: Latte.green,
  },
  revokedNotice: {
    backgroundColor: `${Latte.yellow}1A`,
    borderColor: `${Latte.yellow}55`,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  revokedText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Latte.text,
  },
  ownerSection: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Latte.surface0,
    gap: 8,
  },
  ownerLabel: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
    color: Latte.subtext0,
  },
  ownerHint: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 16,
    color: Latte.subtext0,
  },
  collaboratorNote: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Latte.subtext0,
  },
  errorText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Latte.red,
    fontWeight: '500',
  },
});

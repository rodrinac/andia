import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Fonts, Latte } from '@/constants/theme';
import type { PlacePin, Trip } from '@/types/trip';
import {
  formatAlbumInstagramCopy,
  generateAlbumCaptions,
  isAndiaApiConfigured,
  type AlbumCaptionsResponse,
  type CaptionTone,
} from '@/utils/andia-api';

const TONE_OPTIONS: { id: CaptionTone; label: string }[] = [
  { id: 'warm', label: 'Warm' },
  { id: 'playful', label: 'Playful' },
  { id: 'editorial', label: 'Editorial' },
];

interface AlbumAiCaptionsCardProps {
  trip: Trip;
  places: readonly PlacePin[];
  isDesktop?: boolean;
}

export function AlbumAiCaptionsCard({ trip, places, isDesktop = false }: AlbumAiCaptionsCardProps) {
  const [tone, setTone] = useState<CaptionTone>('warm');
  const [loading, setLoading] = useState(false);
  const [captions, setCaptions] = useState<AlbumCaptionsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const tripStops = places.filter((place) => place.tripId === trip.id);
  if (!isAndiaApiConfigured() || tripStops.length === 0) {
    return null;
  }

  async function handleDraft() {
    if (loading) return;
    setLoading(true);
    setError(null);
    setCopied(false);
    try {
      const result = await generateAlbumCaptions({
        tripTitle: trip.title,
        destinations: trip.destinations,
        tone,
        stops: tripStops.slice(0, 25).map((stop) => ({
          title: stop.title,
          city: stop.city,
          category: stop.category,
          date: stop.date,
          notes: stop.notes?.slice(0, 200),
        })),
      });
      setCaptions(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to draft album captions right now.');
    } finally {
      setLoading(false);
    }
  }

  async function handleShareCopy() {
    if (!captions) return;
    const text = formatAlbumInstagramCopy(captions);
    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.clipboard?.writeText === 'function'
    ) {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        return;
      } catch {
        // fall through to Share sheet
      }
    }
    try {
      await Share.share({ message: text, title: captions.albumTitle });
      setCopied(true);
    } catch {
      // user cancelled or unavailable
    }
  }

  return (
    <View style={styles.outer}>
      <View testID="album-ai-captions-card" style={[styles.card, isDesktop && styles.cardDesktop]}>
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <MaterialIcons name="auto-awesome" size={16} color={Latte.mauve} />
            <Text style={styles.eyebrow}>AI Album Captions</Text>
          </View>

          <View style={styles.toneRow}>
            {TONE_OPTIONS.map((option) => {
              const selected = option.id === tone;
              return (
                <Pressable
                  key={option.id}
                  testID={`album-ai-tone-${option.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setTone(option.id)}
                  style={[styles.tonePill, selected && styles.tonePillSelected]}
                >
                  <Text style={[styles.toneText, selected && styles.toneTextSelected]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.actionRow}>
          <Pressable
            testID="album-ai-captions-button"
            accessibilityRole="button"
            accessibilityLabel="Draft album captions with AI"
            disabled={loading}
            onPress={() => {
              void handleDraft();
            }}
            style={({ pressed }) => [
              styles.draftButton,
              loading && styles.disabled,
              pressed && !loading && styles.pressed,
            ]}
          >
            {loading ? (
              <ActivityIndicator size="small" color={Latte.white} />
            ) : (
              <MaterialIcons name="edit-note" size={18} color={Latte.white} />
            )}
            <Text style={styles.draftButtonText}>
              {loading ? 'Drafting…' : captions ? 'Regenerate Captions' : 'Draft Captions'}
            </Text>
          </Pressable>

          {captions && !loading ? (
            <Pressable
              testID="album-ai-captions-copy"
              accessibilityRole="button"
              accessibilityLabel="Copy or share Instagram caption"
              onPress={() => {
                void handleShareCopy();
              }}
              style={({ pressed }) => [styles.copyButton, pressed && styles.pressed]}
            >
              <MaterialIcons
                name={copied ? 'check' : Platform.OS === 'web' ? 'content-copy' : 'share'}
                size={15}
                color={Latte.mauve}
              />
              <Text style={styles.copyButtonText}>
                {copied ? (Platform.OS === 'web' ? 'Copied' : 'Shared') : 'Copy / Share Caption'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {error ? (
          <Text
            testID="album-ai-captions-error"
            accessibilityLiveRegion="polite"
            style={styles.errorText}
          >
            {error}
          </Text>
        ) : null}

        {captions && !loading ? (
          <View testID="album-ai-captions-result" style={styles.resultBox}>
            <Text style={styles.albumTitle}>{captions.albumTitle}</Text>
            <Text style={styles.journalBlurb}>{captions.journalBlurb}</Text>

            <View style={styles.instagramBlock}>
              <Text style={styles.sectionLabel}>Instagram Caption</Text>
              <Text style={styles.instagramText}>{captions.instagramCaption}</Text>
              {captions.hashtags.length > 0 ? (
                <Text style={styles.hashtagsText}>{captions.hashtags.join(' ')}</Text>
              ) : null}
            </View>

            {captions.slideCaptions.length > 0 ? (
              <View style={styles.slidesBlock}>
                <Text style={styles.sectionLabel}>Slide Captions</Text>
                {captions.slideCaptions.slice(0, 8).map((slide, index) => (
                  <View key={`${slide.stopTitle}-${slide.caption}`} style={styles.slideRow}>
                    <Text style={styles.slideIndex}>{String(index + 1).padStart(2, '0')}</Text>
                    <Text style={styles.slideText}>
                      <Text style={styles.slideStop}>{slide.stopTitle}: </Text>
                      {slide.caption}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  card: {
    width: '100%',
    borderRadius: 16,
    padding: 14,
    backgroundColor: `${Latte.mauve}10`,
    borderWidth: 1,
    borderColor: `${Latte.mauve}30`,
    gap: 10,
  },
  cardDesktop: {
    maxWidth: 1120,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '700',
    color: Latte.mauve,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  toneRow: {
    flexDirection: 'row',
    gap: 6,
  },
  tonePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: Latte.white,
    borderWidth: 1,
    borderColor: Latte.surface1,
  },
  tonePillSelected: {
    backgroundColor: Latte.mauve,
    borderColor: Latte.mauve,
  },
  toneText: {
    fontSize: 12,
    fontWeight: '600',
    color: Latte.subtext0,
  },
  toneTextSelected: {
    color: Latte.white,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  draftButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: Latte.mauve,
  },
  draftButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: Latte.white,
  },
  copyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Latte.white,
    borderWidth: 1,
    borderColor: `${Latte.mauve}40`,
  },
  copyButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: Latte.mauve,
  },
  errorText: {
    fontSize: 13,
    color: Latte.red,
  },
  resultBox: {
    backgroundColor: Latte.white,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: Latte.surface1,
    gap: 10,
  },
  albumTitle: {
    fontFamily: Fonts.serif,
    fontSize: 18,
    fontWeight: '700',
    color: Latte.text,
  },
  journalBlurb: {
    fontSize: 14,
    lineHeight: 20,
    color: Latte.subtext0,
  },
  instagramBlock: {
    gap: 4,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: Latte.surface0,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: Latte.overlay1,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  instagramText: {
    fontSize: 14,
    lineHeight: 20,
    color: Latte.text,
  },
  hashtagsText: {
    fontSize: 13,
    color: Latte.blue,
    fontWeight: '500',
  },
  slidesBlock: {
    gap: 6,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: Latte.surface0,
  },
  slideRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  slideIndex: {
    fontSize: 12,
    fontWeight: '700',
    color: Latte.mauve,
    width: 20,
  },
  slideText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: Latte.text,
  },
  slideStop: {
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.65,
  },
  pressed: {
    opacity: 0.8,
  },
});

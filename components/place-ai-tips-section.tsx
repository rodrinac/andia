import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Latte } from '@/constants/theme';
import {
  fetchPlaceTips,
  formatPlaceTipsForNotes,
  isAndiaApiConfigured,
  type PlaceTipsResponse,
} from '@/utils/andia-api';

interface PlaceAiTipsSectionProps {
  title: string;
  city: string;
  category: string;
  date?: string;
  notes?: string;
  onSaveToTips: (formattedTips: string) => void;
}

export function PlaceAiTipsSection({
  title,
  city,
  category,
  date,
  notes,
  onSaveToTips,
}: PlaceAiTipsSectionProps) {
  const [loading, setLoading] = useState(false);
  const [tips, setTips] = useState<PlaceTipsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  if (!isAndiaApiConfigured()) {
    return null;
  }

  async function handleGenerate() {
    if (loading) return;
    setLoading(true);
    setError(null);
    setSavedNotice(false);
    try {
      const result = await fetchPlaceTips({ title, city, category, date, notes });
      setTips(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch local tips right now.');
    } finally {
      setLoading(false);
    }
  }

  function handleSave() {
    if (!tips) return;
    onSaveToTips(formatPlaceTipsForNotes(tips));
    setSavedNotice(true);
  }

  return (
    <View testID="place-ai-tips-section" style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerTitleRow}>
          <MaterialIcons name="auto-awesome" size={16} color={Latte.mauve} />
          <Text style={styles.title}>Local AI Tips</Text>
          {tips?.cached ? <Text style={styles.cacheBadge}>Cached</Text> : null}
        </View>
        {tips ? (
          <Pressable
            testID="place-ai-tips-refresh"
            accessibilityRole="button"
            accessibilityLabel="Refresh AI local tips"
            disabled={loading}
            onPress={() => {
              void handleGenerate();
            }}
            hitSlop={8}
          >
            <MaterialIcons name="refresh" size={18} color={Latte.mauve} />
          </Pressable>
        ) : null}
      </View>

      {!tips && !loading ? (
        <View style={styles.idleBody}>
          <Text style={styles.description}>
            Get quick suggestions for timing, nearby food, transit, and local etiquette.
          </Text>
          <Pressable
            testID="place-ai-tips-button"
            accessibilityRole="button"
            accessibilityLabel="Ask AI for local tips"
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            onPress={() => {
              void handleGenerate();
            }}
          >
            <MaterialIcons name="auto-awesome" size={16} color={Latte.white} />
            <Text style={styles.primaryButtonText}>Ask AI for Local Tips</Text>
          </Pressable>
        </View>
      ) : null}

      {loading ? (
        <View testID="place-ai-tips-loading" style={styles.loadingRow}>
          <ActivityIndicator size="small" color={Latte.mauve} />
          <Text style={styles.loadingText}>Checking local tips for {title}…</Text>
        </View>
      ) : null}

      {error ? (
        <Text
          testID="place-ai-tips-error"
          accessibilityLiveRegion="polite"
          style={styles.errorText}
        >
          {error}
        </Text>
      ) : null}

      {tips && !loading ? (
        <View testID="place-ai-tips-content" style={styles.tipsBody}>
          <Text style={styles.summaryText}>{tips.summary}</Text>

          <View style={styles.tipItem}>
            <Text style={styles.tipLabel}>Best time</Text>
            <Text style={styles.tipValue}>{tips.bestTime}</Text>
          </View>
          <View style={styles.tipItem}>
            <Text style={styles.tipLabel}>Nearby food</Text>
            <Text style={styles.tipValue}>{tips.nearbyFood}</Text>
          </View>
          <View style={styles.tipItem}>
            <Text style={styles.tipLabel}>Transit</Text>
            <Text style={styles.tipValue}>{tips.transitTip}</Text>
          </View>
          <View style={styles.tipItem}>
            <Text style={styles.tipLabel}>Local etiquette</Text>
            <Text style={styles.tipValue}>{tips.localEtiquette}</Text>
          </View>

          <View style={styles.actionsRow}>
            <Pressable
              testID="place-ai-tips-save"
              accessibilityRole="button"
              accessibilityLabel="Save AI tips to stop tips"
              style={({ pressed }) => [styles.saveButton, pressed && styles.pressed]}
              onPress={handleSave}
            >
              <MaterialIcons
                name={savedNotice ? 'check' : 'bookmark-add'}
                size={16}
                color={Latte.mauve}
              />
              <Text style={styles.saveButtonText}>
                {savedNotice ? 'Saved to Tips' : 'Save to Tips'}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 24,
    padding: 16,
    borderRadius: 16,
    backgroundColor: `${Latte.mauve}10`,
    borderWidth: 1,
    borderColor: `${Latte.mauve}30`,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: Latte.mauve,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  cacheBadge: {
    fontSize: 11,
    fontWeight: '600',
    color: Latte.teal,
    backgroundColor: `${Latte.teal}18`,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  idleBody: {
    gap: 10,
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
    color: Latte.subtext0,
  },
  primaryButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: Latte.mauve,
  },
  primaryButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: Latte.white,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  loadingText: {
    fontSize: 14,
    color: Latte.subtext0,
  },
  errorText: {
    fontSize: 13,
    lineHeight: 18,
    color: Latte.red,
  },
  tipsBody: {
    gap: 10,
  },
  summaryText: {
    fontSize: 15,
    lineHeight: 22,
    color: Latte.text,
    fontWeight: '500',
  },
  tipItem: {
    gap: 2,
  },
  tipLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Latte.subtext0,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  tipValue: {
    fontSize: 14,
    lineHeight: 20,
    color: Latte.text,
  },
  actionsRow: {
    paddingTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  saveButton: {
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
  saveButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: Latte.mauve,
  },
  pressed: {
    opacity: 0.8,
  },
});

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CategoryBadge } from '@/components/category-badge';
import { Fonts, Latte } from '@/constants/theme';
import { useTripStore } from '@/store/trip-store';
import { CATEGORY_CONFIG } from '@/types/trip';
import { confirmDestructive } from '@/utils/confirm';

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
  const d = new Date(place.date + 'T00:00:00');
  const dateLabel = d.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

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
    <View style={[styles.screen, isWeb && styles.screenWeb, { paddingTop: insets.top }]}>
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

          {/* Status */}
          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusBadge,
                place.status === 'visited' && styles.statusVisited,
                place.status === 'skipped' && styles.statusSkipped,
              ]}
            >
              <Text style={styles.statusText}>
                {place.status.charAt(0).toUpperCase() + place.status.slice(1)}
              </Text>
            </View>
          </View>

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

          {/* Media placeholder */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Photos & Videos</Text>
            <View style={styles.mediaPlaceholder}>
              <MaterialIcons name="photo-camera" size={28} color={Latte.surface1} />
              <Text style={styles.mediaPlaceholderText}>
                Media capture coming in the next milestone
              </Text>
            </View>
          </View>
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
  statusRow: {
    marginTop: 4,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: Latte.surface0,
  },
  statusVisited: {
    backgroundColor: Latte.green + '20',
  },
  statusSkipped: {
    backgroundColor: Latte.overlay0 + '20',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
    color: Latte.subtext0,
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
  mediaPlaceholder: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Latte.surface1,
    borderStyle: 'dashed',
    paddingVertical: 28,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  mediaPlaceholderText: {
    fontSize: 13,
    color: Latte.overlay0,
  },
});

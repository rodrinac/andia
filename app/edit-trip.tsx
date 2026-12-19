import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DateRangeField } from '@/components/date-range-field';
import { EmojiPickerField } from '@/components/emoji-picker-field';
import { Fonts, Latte } from '@/constants/theme';
import { useTripStore } from '@/store/trip-store';
import type { Trip } from '@/types/trip';
import { geocodeDestinations } from '@/utils/geocode';
import { countTripDays, isIsoDate, MAX_TRIP_DAYS } from '@/utils/trip-dates';

const isWeb = Platform.OS === 'web';

function addDestination(list: string[], value: string): string[] {
  const destination = value.trim();
  if (!destination) return list;
  const exists = list.some((item) => item.toLowerCase() === destination.toLowerCase());
  return exists ? list : [...list, destination];
}

function useCloseScreen() {
  const router = useRouter();
  return () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };
}

export default function EditTripScreen() {
  const insets = useSafeAreaInsets();
  const { state, loaded } = useTripStore();
  const close = useCloseScreen();
  const trip = state.trips.find((item) => item.id === state.activeTripId);

  if (!loaded) return null;

  if (!trip) {
    return (
      <View style={[styles.screen, styles.missing, { paddingTop: insets.top }]}>
        <Text style={styles.missingText}>No active trip to edit.</Text>
        <Pressable onPress={close} hitSlop={12}>
          <Text style={styles.saveText}>Back to timeline</Text>
        </Pressable>
      </View>
    );
  }

  // Keyed by trip id: the form only mounts once the store has hydrated, and switching the
  // active trip remounts it with that trip's values instead of keeping stale edits.
  return <EditTripForm key={trip.id} trip={trip} onClose={close} />;
}

function EditTripForm({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { state, dispatch } = useTripStore();

  const [title, setTitle] = useState(trip.title);
  const [emoji, setEmoji] = useState(trip.emoji ?? '');
  const [destinations, setDestinations] = useState(trip.destinations);
  const [destinationDraft, setDestinationDraft] = useState('');
  const [startDate, setStartDate] = useState(trip.startDate);
  const [endDate, setEndDate] = useState(trip.endDate);
  const [error, setError] = useState<string | null>(null);

  const datesValid = isIsoDate(startDate) && isIsoDate(endDate) && endDate >= startDate;
  const stopsOutsideRange = datesValid
    ? state.places.filter(
        (place) => place.tripId === trip.id && (place.date < startDate || place.date > endDate),
      ).length
    : 0;

  function handleAddDestination() {
    setDestinations((current) => addDestination(current, destinationDraft));
    setDestinationDraft('');
  }

  async function handleSave() {
    const nextTitle = title.trim();
    if (!nextTitle) {
      setError('Give this trip a name first.');
      return;
    }

    const nextDestinations = addDestination(destinations, destinationDraft);
    if (nextDestinations.length === 0) {
      setError('Add at least one destination.');
      return;
    }

    if (!datesValid) {
      setError('Pick the trip dates.');
      return;
    }
    if (countTripDays(startDate, endDate) > MAX_TRIP_DAYS) {
      setError(`Trips can be at most ${MAX_TRIP_DAYS} days long.`);
      return;
    }

    const nextEmoji = emoji.trim();
    const destinationCenters = await geocodeDestinations(nextDestinations, trip.destinationCenters);
    dispatch({
      type: 'UPDATE_TRIP',
      trip: {
        ...trip,
        title: nextTitle,
        emoji: nextEmoji || undefined,
        destinations: nextDestinations,
        destinationCenters:
          Object.keys(destinationCenters).length > 0 ? destinationCenters : undefined,
        startDate,
        endDate,
      },
    });
    onClose();
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.topBarTitle}>Edit Trip</Text>
        <Pressable
          testID="save-trip-button"
          onPress={handleSave}
          hitSlop={12}
          accessibilityRole="button"
        >
          <Text style={styles.saveText}>Save</Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, isWeb && styles.scrollContentWeb]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {error ? (
          <View testID="edit-trip-error" accessibilityRole="alert" style={styles.errorBox}>
            <MaterialIcons name="error-outline" size={18} color={Latte.red} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <View style={styles.row}>
          <View style={styles.emojiCol}>
            <Text style={styles.label}>Emoji</Text>
            <EmojiPickerField
              testID="trip-emoji-field"
              value={emoji}
              onChange={setEmoji}
              placeholder="🇮🇹"
            />
          </View>
          <View style={styles.flexCol}>
            <Text style={styles.label}>Title</Text>
            <TextInput
              testID="trip-title-input"
              style={styles.input}
              value={title}
              onChangeText={(text) => {
                setTitle(text);
                setError(null);
              }}
              placeholder="Summer in Portugal"
              placeholderTextColor={Latte.overlay0}
            />
          </View>
        </View>

        <Text style={styles.label}>Destinations</Text>
        {destinations.length > 0 ? (
          <View style={styles.chipRow}>
            {destinations.map((destination) => (
              <View key={destination} style={styles.chip}>
                <Text style={styles.chipLabel}>{destination}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${destination}`}
                  hitSlop={8}
                  onPress={() =>
                    setDestinations((current) => current.filter((item) => item !== destination))
                  }
                >
                  <MaterialIcons name="close" size={14} color={Latte.mauve} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
        <View style={styles.row}>
          <TextInput
            testID="trip-destination-input"
            style={[styles.input, styles.flexCol]}
            value={destinationDraft}
            onChangeText={(text) => {
              setDestinationDraft(text);
              setError(null);
            }}
            onSubmitEditing={handleAddDestination}
            submitBehavior="submit"
            returnKeyType="done"
            placeholder="Naples"
            placeholderTextColor={Latte.overlay0}
          />
          <Pressable
            testID="add-destination-button"
            accessibilityRole="button"
            accessibilityLabel="Add destination"
            style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
            onPress={handleAddDestination}
          >
            <MaterialIcons name="add" size={20} color={Latte.white} />
          </Pressable>
        </View>

        <Text style={styles.label}>Dates</Text>
        <DateRangeField
          testID="trip-dates-field"
          startDate={startDate}
          endDate={endDate}
          onChange={(start, end) => {
            setStartDate(start);
            setEndDate(end);
            setError(null);
          }}
        />

        {stopsOutsideRange > 0 ? (
          <View testID="edit-trip-outside-warning" style={styles.warningBox}>
            <MaterialIcons name="warning-amber" size={18} color={Latte.yellow} />
            <Text style={styles.warningText}>
              {stopsOutsideRange} {stopsOutsideRange === 1 ? 'stop falls' : 'stops fall'} outside
              these dates and won’t show on the timeline until the dates cover{' '}
              {stopsOutsideRange === 1 ? 'it' : 'them'} again.
            </Text>
          </View>
        ) : null}

        <View style={{ height: 40 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Latte.base,
  },
  missing: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  missingText: {
    fontSize: 16,
    color: Latte.subtext0,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Latte.surface0,
    backgroundColor: Latte.mantle,
  },
  topBarTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Latte.text,
    fontFamily: Fonts.serif,
  },
  cancelText: {
    fontSize: 15,
    color: Latte.overlay1,
  },
  saveText: {
    fontSize: 15,
    fontWeight: '700',
    color: Latte.mauve,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
  },
  scrollContentWeb: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: Latte.subtext0,
    marginBottom: 6,
    marginTop: 16,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    backgroundColor: Latte.white,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Latte.text,
    borderWidth: 1,
    borderColor: Latte.surface1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
  },
  emojiCol: {
    width: 76,
  },
  flexCol: {
    flex: 1,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 12,
    paddingRight: 10,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: Latte.mauve,
    backgroundColor: Latte.mauve + '18',
  },
  chipLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Latte.mauve,
  },
  addButton: {
    width: 46,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.mauve,
  },
  pressed: {
    opacity: 0.85,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Latte.red,
    backgroundColor: Latte.red + '12',
  },
  errorText: {
    flex: 1,
    fontSize: 14,
    color: Latte.red,
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Latte.yellow,
    backgroundColor: Latte.yellow + '14',
  },
  warningText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: Latte.text,
  },
});

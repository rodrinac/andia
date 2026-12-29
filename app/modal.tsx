import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Alert,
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

import { LocationField, type LocationFieldHandle } from '@/components/location-field';
import { Latte } from '@/constants/theme';
import { generateId, useTripStore } from '@/store/trip-store';
import { CATEGORY_CONFIG, type PlaceCategory, type PlacePin } from '@/types/trip';

const CATEGORIES: PlaceCategory[] = [
  'attraction',
  'hostel',
  'food',
  'transit',
  'photo-spot',
  'tip',
];

function formatTime(input: string): string {
  const cleaned = input.replace(/\D/g, '');
  if (cleaned.length === 0) return '';
  if (cleaned.length <= 2) return cleaned;
  const hours = cleaned.slice(0, 2);
  const minutes = cleaned.slice(2, 4);
  return `${hours}:${minutes}`;
}

function formatDate(input: string): string {
  // If the value is already a valid YYYY-MM-DD, leave it untouched.
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) return input;
  const cleaned = input.replace(/\D/g, '');
  if (cleaned.length === 0) return '';
  if (cleaned.length <= 4) return cleaned;
  if (cleaned.length <= 6) return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 6)}-${cleaned.slice(6, 8)}`;
}

export default function AddPlaceModal() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, dispatch } = useTripStore();
  const params = useLocalSearchParams<{ placeId?: string }>();
  const activeTrip = state.trips.find((trip) => trip.id === state.activeTripId);

  const editingPlace = params.placeId
    ? state.places.find((p) => p.id === params.placeId)
    : undefined;

  const locationRef = useRef<LocationFieldHandle>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('attraction');
  const [date, setDate] = useState(
    () => activeTrip?.startDate ?? new Date().toISOString().split('T')[0],
  );
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const tripCities = Array.from(
    new Set(
      [
        ...(activeTrip?.destinations ?? []),
        ...state.places
          .filter((place) => place.tripId === activeTrip?.id)
          .map((place) => place.city),
      ]
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  );
  const [city, setCity] = useState(tripCities[0] ?? '');
  const [customCity, setCustomCity] = useState('');
  const CITIES = Array.from(new Set([...tripCities, ...(editingPlace ? [editingPlace.city] : [])]));
  const fallbackCoordinates = [
    ...Object.values(activeTrip?.destinationCenters ?? {}),
    ...state.places
      .filter((place) => place.tripId === activeTrip?.id)
      .map((place) => place.coordinates),
  ];
  const [notes, setNotes] = useState('');
  const [reservationInfo, setReservationInfo] = useState('');
  const [tips, setTips] = useState('');

  // The store hydrates asynchronously, so the trip/place may only appear after the first render.
  const [syncedTrip, setSyncedTrip] = useState(activeTrip);
  const [syncedPlace, setSyncedPlace] = useState<PlacePin>();

  if (!editingPlace && activeTrip && activeTrip !== syncedTrip) {
    setSyncedTrip(activeTrip);
    setDate(activeTrip.startDate);
    setCity(activeTrip.destinations[0]?.trim() ?? '');
  }

  if (editingPlace && editingPlace !== syncedPlace) {
    setSyncedPlace(editingPlace);
    setTitle(editingPlace.title);
    setCategory(editingPlace.category);
    setDate(editingPlace.date);
    setStartTime(editingPlace.startTime ?? '');
    setEndTime(editingPlace.endTime ?? '');
    setCity(editingPlace.city);
    setNotes(editingPlace.notes ?? '');
    setReservationInfo(editingPlace.reservationInfo ?? '');
    setTips(editingPlace.tips ?? '');
  }

  async function handleSave() {
    if (!editingPlace && !activeTrip) {
      Alert.alert('Oops', 'Create a trip first before adding stops.');
      return;
    }

    if (!title.trim()) {
      Alert.alert('Oops', 'Give this stop a name first!');
      return;
    }

    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(date)) {
      Alert.alert('Oops', 'Date should be in YYYY-MM-DD format');
      return;
    }

    const parsedDate = new Date(date);
    if (isNaN(parsedDate.getTime())) {
      Alert.alert('Oops', 'Please enter a valid date');
      return;
    }

    const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (startTime && !timeRegex.test(startTime)) {
      Alert.alert('Oops', 'Time should be in HH:MM format');
      return;
    }
    if (endTime && !timeRegex.test(endTime)) {
      Alert.alert('Oops', 'Time should be in HH:MM format');
      return;
    }

    const location = await locationRef.current?.commit();
    if (!location?.ok) {
      Alert.alert('Oops', 'Location should be latitude, longitude or a Google Maps link.');
      return;
    }

    // The store slots stops into their day (see utils/stop-order), so sequenceOrder is left as is.
    if (editingPlace) {
      const updated: PlacePin = {
        ...editingPlace,
        title: title.trim(),
        category,
        date,
        startTime: startTime || undefined,
        endTime: endTime || undefined,
        city,
        coordinates: location.coordinates,
        notes: notes || undefined,
        reservationInfo: reservationInfo || undefined,
        tips: tips || undefined,
      };
      dispatch({ type: 'UPDATE_PLACE', place: updated });
    } else {
      const place: PlacePin = {
        id: generateId(),
        tripId: activeTrip!.id,
        title: title.trim(),
        category,
        date,
        startTime: startTime || undefined,
        endTime: endTime || undefined,
        city,
        coordinates: location.coordinates,
        sequenceOrder: 0,
        status: 'planned',
        notes: notes || undefined,
        reservationInfo: reservationInfo || undefined,
        tips: tips || undefined,
      };
      dispatch({ type: 'ADD_PLACE', place });
    }

    router.back();
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Top bar */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.topBarTitle}>{editingPlace ? 'Edit Stop' : 'New Stop'}</Text>
        <Pressable testID="save-button" onPress={handleSave} hitSlop={12}>
          <Text style={styles.saveText}>Save</Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Title */}
        <Text style={styles.label}>Name</Text>
        <TextInput
          testID="place-name-input"
          style={styles.input}
          placeholder="e.g. Colosseum, Pizzeria da Baffetto..."
          placeholderTextColor={Latte.overlay0}
          value={title}
          onChangeText={setTitle}
          autoFocus
        />

        {/* Category */}
        <Text style={styles.label}>Category</Text>
        <View style={styles.pillRow}>
          {CATEGORIES.map((cat) => {
            const config = CATEGORY_CONFIG[cat];
            const isSelected = cat === category;
            return (
              <Pressable
                key={cat}
                testID={`category-${cat}`}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={[
                  styles.pill,
                  isSelected && { backgroundColor: config.color + '20', borderColor: config.color },
                ]}
                onPress={() => setCategory(cat)}
              >
                <MaterialIcons
                  name={config.icon as any}
                  size={14}
                  color={isSelected ? config.color : Latte.overlay1}
                />
                <Text
                  style={[
                    styles.pillLabel,
                    isSelected && { color: config.color, fontWeight: '600' },
                  ]}
                >
                  {config.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Date */}
        <Text style={styles.label}>Date</Text>
        <TextInput
          testID="date-input"
          style={styles.input}
          placeholder="YYYY-MM-DD"
          keyboardType="number-pad"
          placeholderTextColor={Latte.overlay0}
          value={date}
          onChangeText={(text) => setDate(formatDate(text))}
        />

        {/* Time row */}
        <View style={styles.timeRow}>
          <View style={styles.timeCol}>
            <Text style={styles.label}>Start Time</Text>
            <TextInput
              testID="start-time-input"
              style={styles.input}
              placeholder="HH:MM"
              keyboardType="numeric"
              placeholderTextColor={Latte.overlay0}
              value={startTime}
              onChangeText={(text) => setStartTime(formatTime(text))}
            />
          </View>
          <View style={styles.timeCol}>
            <Text style={styles.label}>End Time</Text>
            <TextInput
              testID="end-time-input"
              style={styles.input}
              placeholder="HH:MM"
              keyboardType="numeric"
              placeholderTextColor={Latte.overlay0}
              value={endTime}
              onChangeText={(text) => setEndTime(formatTime(text))}
            />
          </View>
        </View>

        {/* City */}
        <Text style={styles.label}>City</Text>
        <View style={styles.pillRow}>
          {CITIES.map((c) => (
            <Pressable
              key={c}
              style={[styles.pill, c === city && styles.pillSelected]}
              onPress={() => {
                setCity(c);
                setCustomCity('');
              }}
            >
              <Text style={[styles.pillLabel, c === city && styles.pillLabelSelected]}>{c}</Text>
            </Pressable>
          ))}
        </View>

        <TextInput
          style={styles.input}
          placeholder="Another city"
          placeholderTextColor={Latte.overlay0}
          value={customCity}
          onChangeText={(text) => {
            setCustomCity(text);
            if (text.trim()) setCity(text.trim());
          }}
        />

        <LocationField
          ref={locationRef}
          key={editingPlace?.id ?? 'new-stop'}
          city={city}
          initialCoordinates={editingPlace?.coordinates}
          destinationCenters={activeTrip?.destinationCenters}
          fallbackCoordinates={fallbackCoordinates}
          onSelectSearchResult={(result) => {
            if (!title.trim()) {
              setTitle(result.name);
            }
            if (result.city) {
              const matchedCity = CITIES.find(
                (item) => item.toLowerCase() === result.city?.toLowerCase(),
              );
              if (matchedCity) {
                setCity(matchedCity);
              }
            }
          }}
        />

        {/* Notes */}
        <Text style={styles.label}>Notes</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="Any details, reminders, or descriptions..."
          placeholderTextColor={Latte.overlay0}
          value={notes}
          onChangeText={setNotes}
          multiline
          numberOfLines={3}
        />

        {/* Reservation Info */}
        <Text style={styles.label}>Ticket / Reservation</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="Booking reference, confirmation #, price..."
          placeholderTextColor={Latte.overlay0}
          value={reservationInfo}
          onChangeText={setReservationInfo}
          multiline
          numberOfLines={2}
        />

        {/* Tips */}
        <Text style={styles.label}>Tips</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="Travel tips, what to bring, best time to visit..."
          placeholderTextColor={Latte.overlay0}
          value={tips}
          onChangeText={setTips}
          multiline
          numberOfLines={2}
        />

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
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Latte.text,
    borderWidth: 1,
    borderColor: Latte.surface1,
  },
  textArea: {
    minHeight: 60,
    textAlignVertical: 'top',
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: Latte.surface1,
    backgroundColor: '#ffffff',
  },
  pillSelected: {
    backgroundColor: Latte.mauve + '18',
    borderColor: Latte.mauve,
  },
  pillLabel: {
    fontSize: 13,
    color: Latte.subtext0,
  },
  pillLabelSelected: {
    color: Latte.mauve,
    fontWeight: '600',
  },
  timeRow: {
    flexDirection: 'row',
    gap: 12,
  },
  timeCol: {
    flex: 1,
  },
});

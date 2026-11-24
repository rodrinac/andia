import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useNavigation } from 'expo-router/react-navigation';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Animated,
  Keyboard,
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
import Svg, { Defs, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';

import { DateRangeField } from '@/components/date-range-field';
import { EmojiPickerField } from '@/components/emoji-picker-field';
import { TimelineCard } from '@/components/timeline-card';
import { TimelineDayHeader } from '@/components/timeline-day-header';
import { Fonts, Latte } from '@/constants/theme';
import { generateId, useIsOnboarding, useTripStore } from '@/store/trip-store';
import type { PlacePin, PlaceStatus } from '@/types/trip';
import { confirmDestructive } from '@/utils/confirm';
import { findNextStop } from '@/utils/next-stop';
import { getMoveBlockInDay, orderDayStops } from '@/utils/stop-order';
import { getDaysBetween, todayIsoDate } from '@/utils/trip-dates';

const isWeb = Platform.OS === 'web';

function OnboardingGlow() {
  return (
    <View pointerEvents="none" testID="onboarding-glow-clip" style={styles.onboardingGlowClip}>
      <View testID="onboarding-glow" style={styles.onboardingGlow} />
    </View>
  );
}

function AndiaWordmark() {
  return (
    <View testID="andia-wordmark" style={[styles.wordmarkWrap, isWeb && styles.wordmarkWrapWeb]}>
      <Svg width="100%" height="100%" viewBox="0 0 300 110" fill="none">
        <Defs>
          <LinearGradient
            id="andiaGradient"
            x1="20"
            y1="20"
            x2="280"
            y2="95"
            gradientUnits="userSpaceOnUse"
          >
            <Stop offset="0" stopColor={Latte.blue} />
            <Stop offset="0.5" stopColor={Latte.mauve} />
            <Stop offset="1" stopColor={Latte.peach} />
          </LinearGradient>
        </Defs>
        <Path
          d="M18 84C18 66 32 48 52 48C66 48 76 55 81 66L71 71C68 63 61 58 52 58C38 58 28 70 28 84H18ZM45 77H59L52 62L45 77Z"
          fill={Latte.overlay0}
          opacity={0.2}
        />
        <SvgText
          x="150"
          y="78"
          fontSize="64"
          fontWeight="800"
          fill="url(#andiaGradient)"
          letterSpacing="1"
          textAnchor="middle"
        >
          Andia
        </SvgText>
      </Svg>
    </View>
  );
}

export default function TimelineScreen() {
  const { state, dispatch, loaded } = useTripStore();
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { trips, activeTripId, places } = state;
  const [tripPlace, setTripPlace] = useState('');
  const [tripStart, setTripStart] = useState(() => todayIsoDate());
  const [tripEnd, setTripEnd] = useState(() => todayIsoDate());
  const [tripEmoji, setTripEmoji] = useState('');
  const [showTripSwitcher, setShowTripSwitcher] = useState(false);
  const [reorderRequested, setReorderRequested] = useState(false);

  const activeTrip = useMemo(
    () => trips.find((trip) => trip.id === activeTripId),
    [trips, activeTripId],
  );

  const activeTripPlaces = useMemo(
    () => places.filter((place) => place.tripId === activeTripId),
    [places, activeTripId],
  );

  const sections = useMemo(() => {
    if (!activeTrip?.startDate || !activeTrip?.endDate) return [];
    const days = getDaysBetween(activeTrip.startDate, activeTrip.endDate);
    const grouped: Record<string, PlacePin[]> = {};
    for (const day of days) {
      grouped[day] = [];
    }
    for (const place of activeTripPlaces) {
      if (grouped[place.date]) {
        grouped[place.date].push(place);
      }
    }
    return days.map((date, i) => ({
      date,
      dayNumber: i + 1,
      places: orderDayStops(grouped[date]),
    }));
  }, [activeTrip, activeTripPlaces]);

  const nextStopId = findNextStop(activeTripPlaces, todayIsoDate())?.id;
  const totalStops = activeTripPlaces.length;
  // Moves only happen within a day, so reordering needs a day with at least two stops.
  // Dropping below that (delete, move to another day) leaves the mode on its own.
  const canReorder = sections.some((section) => section.places.length > 1);
  const reordering = reorderRequested && canReorder;
  const dayCount = sections.length;
  const shouldShowOnboarding = useIsOnboarding();
  const hasTripPlace = tripPlace.trim().length > 0;
  const [advancedFieldsAnimation] = useState(() => new Animated.Value(0));
  const [logoFadeAnimation] = useState(() => new Animated.Value(1));
  const [topMenuFadeAnimation] = useState(() => new Animated.Value(0));
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    Animated.timing(advancedFieldsAnimation, {
      toValue: hasTripPlace ? 1 : 0,
      duration: 260,
      useNativeDriver: false,
    }).start();
  }, [advancedFieldsAnimation, hasTripPlace]);

  useEffect(() => {
    navigation.setOptions({
      tabBarStyle: shouldShowOnboarding ? { display: 'none' } : undefined,
    });
  }, [navigation, shouldShowOnboarding]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, () => setIsKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setIsKeyboardVisible(false));

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(logoFadeAnimation, {
        toValue: isKeyboardVisible ? 0 : 1,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(topMenuFadeAnimation, {
        toValue: isKeyboardVisible ? 1 : 0,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start();
  }, [isKeyboardVisible, logoFadeAnimation, topMenuFadeAnimation]);

  function handleCreateFirstTrip() {
    const destination = tripPlace.trim();
    if (!destination) {
      Alert.alert('Trip setup', 'Place is required.');
      return;
    }

    // The place is the trip's title; the emoji is stored on its own and shown beside it.
    const trip = {
      id: generateId(),
      title: destination,
      emoji: tripEmoji || undefined,
      startDate: tripStart,
      endDate: tripEnd,
      destinations: [destination],
    };

    dispatch({ type: 'CREATE_TRIP', trip });
  }

  function handleSelectTrip(tripId: string) {
    dispatch({ type: 'SET_ACTIVE_TRIP', tripId });
    setShowTripSwitcher(false);
    setReorderRequested(false);
  }

  function handleMove(place: PlacePin, direction: 'up' | 'down') {
    dispatch({ type: 'MOVE_PLACE', id: place.id, direction });
  }

  function handleStatusChange(place: PlacePin, status: PlaceStatus) {
    dispatch({ type: 'UPDATE_PLACE', place: { ...place, status } });
  }

  function handleClearTrips() {
    confirmDestructive(
      'Clear all trips?',
      'This will remove all trips and timeline stops.',
      () => {
        dispatch({ type: 'CLEAR_ALL_DATA' });
        setTripPlace('');
        setTripStart(todayIsoDate());
        setTripEnd(todayIsoDate());
        setTripEmoji('');
        setShowTripSwitcher(false);
        setReorderRequested(false);
      },
      'Clear',
    );
  }

  if (!loaded) return null;

  if (shouldShowOnboarding) {
    return (
      <KeyboardAvoidingView
        style={[styles.screen, isWeb && styles.screenWeb]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={insets.top}
      >
        {isWeb ? <OnboardingGlow /> : null}
        <View
          style={[
            styles.onboardingFrame,
            { paddingTop: insets.top + 6 },
            isKeyboardVisible && styles.onboardingFrameKeyboard,
            isWeb && styles.onboardingFrameWeb,
          ]}
        >
          <View
            style={[
              styles.onboardingTopArea,
              isKeyboardVisible && styles.onboardingTopAreaKeyboard,
              isWeb && styles.onboardingTopAreaWeb,
            ]}
          >
            <Animated.View
              style={[
                styles.logoWrap,
                {
                  opacity: logoFadeAnimation,
                  transform: [
                    {
                      translateY: logoFadeAnimation.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-12, 0],
                      }),
                    },
                  ],
                },
              ]}
            >
              <AndiaWordmark />
              {isWeb ? (
                <Text testID="brand-tagline" style={styles.brandTagline}>
                  Your Italy trip companion
                </Text>
              ) : null}
            </Animated.View>

            <Animated.View
              pointerEvents={isKeyboardVisible ? 'auto' : 'none'}
              style={[styles.topMenuOnKeyboard, { opacity: topMenuFadeAnimation }]}
            >
              <Text style={styles.topMenuTitle}>Andia</Text>
              <Text style={styles.topMenuSubtitle}>Where do You Wanna Go?</Text>
            </Animated.View>
          </View>

          <View
            style={[
              styles.onboardingBottomArea,
              isKeyboardVisible && styles.onboardingBottomAreaKeyboard,
              isWeb && styles.onboardingBottomAreaWeb,
            ]}
          >
            <View
              testID="onboarding-card"
              style={[
                styles.onboardingWrap,
                isKeyboardVisible && styles.onboardingWrapKeyboard,
                isWeb && styles.onboardingWrapWeb,
              ]}
            >
              <Text style={[styles.onboardingTitle, isWeb && styles.onboardingTitleWeb]}>
                Where do You Wanna Go?
              </Text>
              <Text style={styles.onboardingSubtitle}>
                Start your first trip. You can add more trips later.
              </Text>

              <Text style={styles.label}>Place *</Text>
              <TextInput
                style={styles.input}
                value={tripPlace}
                onChangeText={setTripPlace}
                placeholder="Rome"
                placeholderTextColor={Latte.overlay0}
              />

              <Animated.View
                pointerEvents={hasTripPlace ? 'auto' : 'none'}
                style={[
                  styles.advancedFieldsWrap,
                  {
                    opacity: advancedFieldsAnimation,
                    maxHeight: advancedFieldsAnimation.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, 140],
                    }),
                    transform: [
                      {
                        translateY: advancedFieldsAnimation.interpolate({
                          inputRange: [0, 1],
                          outputRange: [-8, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <View style={styles.rowFields}>
                  <View style={styles.emojiFieldCol}>
                    <Text style={styles.label}>Emoji</Text>
                    <EmojiPickerField
                      testID="onboarding-emoji-field"
                      value={tripEmoji}
                      onChange={setTripEmoji}
                      placeholder="🇮🇹"
                    />
                  </View>

                  <View style={styles.rowFieldCol}>
                    <Text style={styles.label}>When</Text>
                    <DateRangeField
                      testID="onboarding-dates-field"
                      startDate={tripStart}
                      endDate={tripEnd}
                      onChange={(start, end) => {
                        setTripStart(start);
                        setTripEnd(end);
                      }}
                    />
                  </View>
                </View>
              </Animated.View>

              <Pressable
                style={({ pressed }) => [
                  styles.onboardingButton,
                  isWeb && styles.onboardingButtonWeb,
                  pressed && styles.onboardingButtonPressed,
                ]}
                onPress={handleCreateFirstTrip}
              >
                <Text style={styles.onboardingButtonText}>Create Trip</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    );
  }

  if (!activeTrip) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>No active trip found</Text>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[styles.screen, isWeb && styles.screenWeb, { paddingTop: isWeb ? 0 : insets.top }]}
    >
      {/* Header */}
      <View style={[styles.header, isWeb && styles.headerWeb]}>
        <Text style={[styles.flag, isWeb && styles.flagWeb]}>{activeTrip.emoji ?? '🧳'}</Text>
        <View style={styles.headerText}>
          <Text style={[styles.tripTitle, isWeb && styles.tripTitleWeb]}>{activeTrip.title}</Text>
          <Text style={[styles.tripMeta, isWeb && styles.tripMetaWeb]}>
            {activeTrip.destinations.join(' · ')} · {dayCount} {dayCount === 1 ? 'day' : 'days'} ·{' '}
            {totalStops} stop
            {totalStops !== 1 ? 's' : ''}
          </Text>
        </View>
        <View style={styles.headerActions}>
          {canReorder ? (
            <Pressable
              testID="reorder-toggle"
              accessibilityRole="button"
              accessibilityLabel={reordering ? 'Finish reordering stops' : 'Reorder stops'}
              accessibilityState={{ selected: reordering }}
              style={({ pressed }) => [
                styles.switcherButton,
                reordering && styles.headerButtonActive,
                pressed && styles.switcherButtonPressed,
              ]}
              onPress={() => {
                setShowTripSwitcher(false);
                setReorderRequested((current) => !current);
              }}
            >
              <MaterialIcons
                name="swap-vert"
                size={20}
                color={reordering ? Latte.white : Latte.text}
              />
            </Pressable>
          ) : null}
          <Pressable
            testID="edit-trip-button"
            accessibilityRole="button"
            accessibilityLabel="Edit trip"
            style={({ pressed }) => [
              styles.switcherButton,
              pressed && styles.switcherButtonPressed,
            ]}
            onPress={() => {
              setShowTripSwitcher(false);
              router.push('/edit-trip');
            }}
          >
            <MaterialIcons name="edit" size={18} color={Latte.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Switch trip"
            style={({ pressed }) => [
              styles.switcherButton,
              pressed && styles.switcherButtonPressed,
            ]}
            onPress={() => setShowTripSwitcher((current) => !current)}
          >
            <MaterialIcons name="swap-horiz" size={20} color={Latte.text} />
          </Pressable>
        </View>
      </View>

      {showTripSwitcher ? (
        <View style={styles.switcherPanel}>
          <Text style={styles.switcherTitle}>Switch Trip</Text>
          <ScrollView
            style={styles.switcherList}
            contentContainerStyle={styles.switcherListContent}
          >
            {trips.map((trip) => {
              const selected = trip.id === activeTripId;
              return (
                <Pressable
                  key={trip.id}
                  style={[styles.switcherTripRow, selected && styles.switcherTripRowSelected]}
                  onPress={() => handleSelectTrip(trip.id)}
                >
                  <Text style={styles.switcherTripEmoji}>{trip.emoji ?? '🧳'}</Text>
                  <Text
                    style={[styles.switcherTripTitle, selected && styles.switcherTripTitleSelected]}
                    numberOfLines={1}
                  >
                    {trip.title}
                  </Text>
                  {selected ? <MaterialIcons name="check" size={18} color={Latte.green} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable
            style={({ pressed }) => [
              styles.clearTripsButton,
              pressed && styles.clearTripsButtonPressed,
            ]}
            onPress={handleClearTrips}
          >
            <MaterialIcons name="delete-forever" size={18} color={Latte.red} />
            <Text style={styles.clearTripsText}>Clear</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Timeline */}
      {activeTripPlaces.length === 0 ? (
        <View style={styles.emptyState}>
          <MaterialIcons name="flight" size={48} color={Latte.surface1} />
          <Text style={styles.emptyTitle}>Your trip timeline is empty</Text>
          <Text style={styles.emptySubtitle}>Tap the + button to add your first stop!</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {reordering ? (
            <View testID="reorder-banner" style={styles.reorderBanner}>
              <MaterialIcons name="swap-vert" size={18} color={Latte.mauve} />
              <Text style={styles.reorderBannerText}>
                Use the arrows to reorder stops within a day. Stops with a start time stay in time
                order.
              </Text>
              <Pressable
                testID="reorder-done"
                accessibilityRole="button"
                hitSlop={8}
                style={({ pressed }) => [styles.reorderDone, pressed && styles.fabPressed]}
                onPress={() => setReorderRequested(false)}
              >
                <Text style={styles.reorderDoneText}>Done</Text>
              </Pressable>
            </View>
          ) : null}
          {sections.map((section) => (
            <View key={section.date}>
              <TimelineDayHeader
                date={section.date}
                dayNumber={section.dayNumber}
                placeCount={section.places.length}
              />
              {section.places.map((place, i) => (
                <TimelineCard
                  key={place.id}
                  place={place}
                  isFirst={i === 0}
                  isLast={i === section.places.length - 1}
                  isNext={place.id === nextStopId}
                  onPress={() => router.push(`/place/${place.id}`)}
                  onStatusChange={(status) => handleStatusChange(place, status)}
                  reorder={
                    reordering
                      ? {
                          upBlock: getMoveBlockInDay(section.places, i, 'up'),
                          downBlock: getMoveBlockInDay(section.places, i, 'down'),
                          onMoveUp: () => handleMove(place, 'up'),
                          onMoveDown: () => handleMove(place, 'down'),
                        }
                      : undefined
                  }
                />
              ))}
            </View>
          ))}
          <View style={{ height: 100 }} />
        </ScrollView>
      )}

      {/* FAB */}
      {reordering ? null : (
        <Pressable
          testID="add-stop-fab"
          style={({ pressed }) => [
            styles.fab,
            { bottom: isWeb ? 28 : insets.bottom + 16 },
            isWeb && styles.fabWeb,
            pressed && styles.fabPressed,
          ]}
          onPress={() => router.push('/modal')}
        >
          <MaterialIcons name="add" size={28} color="#ffffff" />
        </Pressable>
      )}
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: Latte.surface0,
    backgroundColor: Latte.mantle,
  },
  headerWeb: {
    backgroundColor: Latte.base,
    borderBottomColor: Latte.surface0,
    paddingHorizontal: 40,
    paddingTop: 28,
    paddingBottom: 20,
  },
  flag: {
    fontSize: 32,
  },
  flagWeb: {
    fontSize: 40,
  },
  headerText: {
    flex: 1,
  },
  headerActions: {
    marginLeft: 8,
    flexDirection: 'row',
    gap: 8,
  },
  switcherButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.surface0,
    borderWidth: 1,
    borderColor: Latte.surface1,
  },
  headerButtonActive: {
    backgroundColor: Latte.mauve,
    borderColor: Latte.mauve,
  },
  reorderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 20,
    marginTop: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Latte.mauve + '55',
    backgroundColor: Latte.mauve + '12',
  },
  reorderBannerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: Latte.text,
    fontFamily: Fonts.sans,
  },
  reorderDone: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Latte.mauve,
  },
  reorderDoneText: {
    color: Latte.white,
    fontSize: 14,
    fontWeight: '700',
  },
  switcherButtonPressed: {
    opacity: 0.8,
  },
  switcherPanel: {
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Latte.surface0,
    backgroundColor: Latte.mantle,
    padding: 12,
    gap: 10,
  },
  switcherTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Latte.subtext1,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  switcherList: {
    maxHeight: 170,
  },
  switcherListContent: {
    gap: 8,
  },
  switcherTripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: Latte.surface1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  switcherTripRowSelected: {
    borderColor: Latte.green,
    backgroundColor: Latte.green + '15',
  },
  switcherTripEmoji: {
    fontSize: 16,
  },
  switcherTripTitle: {
    flex: 1,
    fontSize: 14,
    color: Latte.text,
    fontWeight: '500',
  },
  switcherTripTitleSelected: {
    fontWeight: '700',
  },
  clearTripsButton: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Latte.red,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: Latte.red + '12',
  },
  clearTripsButtonPressed: {
    opacity: 0.82,
  },
  clearTripsText: {
    color: Latte.red,
    fontSize: 13,
    fontWeight: '700',
  },
  onboardingFrame: {
    flex: 1,
  },
  onboardingFrameWeb: {
    justifyContent: 'center',
  },
  onboardingFrameKeyboard: {
    justifyContent: 'flex-start',
  },
  // Bounded radial wash. The peach fades out inside this box, and the clip
  // keeps the layer inside the content column beside the sidebar.
  onboardingGlowClip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 440,
    overflow: 'hidden',
    alignItems: 'center',
  },
  onboardingGlow: {
    width: 440,
    maxWidth: '100%',
    aspectRatio: 1,
    backgroundImage: `radial-gradient(circle closest-side at 50% 50%, ${Latte.peach}52 0%, ${Latte.peach}24 42%, ${Latte.peach}00 86%)`,
  },
  onboardingTopArea: {
    minHeight: 170,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  onboardingTopAreaWeb: {
    minHeight: 200,
  },
  onboardingTopAreaKeyboard: {
    minHeight: 74,
    justifyContent: 'flex-start',
  },
  logoWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingHorizontal: 16,
  },
  wordmarkWrap: {
    width: '100%',
    maxWidth: 300,
    aspectRatio: 300 / 110,
    alignSelf: 'center',
  },
  // Percentage width + aspectRatio collapses on react-native-web. A definite
  // width lets aspectRatio reserve height, and maxWidth keeps it inside 375px.
  wordmarkWrapWeb: {
    width: 300,
    maxWidth: '100%',
  },
  brandTagline: {
    marginTop: 4,
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '500',
    color: Latte.subtext0,
    textAlign: 'center',
  },
  topMenuOnKeyboard: {
    position: 'absolute',
    left: 20,
    right: 20,
    top: 10,
    alignItems: 'center',
  },
  topMenuTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: Latte.text,
    letterSpacing: 0.6,
    fontFamily: Fonts.serif,
  },
  topMenuSubtitle: {
    marginTop: 2,
    fontSize: 13,
    color: Latte.subtext0,
    fontFamily: Fonts.sans,
  },
  onboardingBottomArea: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingBottom: 18,
  },
  onboardingBottomAreaWeb: {
    // `flex: 1` on the base style leaves flexBasis at 0. Grow/shrink alone
    // collapse this box to its padding, and the card is then centered on top
    // of the wordmark. `auto` sizes the area to the card so the top area
    // pushes it down.
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 'auto',
    justifyContent: 'center',
    paddingBottom: 28,
  },
  onboardingBottomAreaKeyboard: {
    justifyContent: 'flex-start',
    paddingBottom: 8,
  },
  onboardingWrap: {
    margin: 20,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    backgroundColor: Latte.mantle,
    borderWidth: 1,
    borderColor: Latte.surface0,
    borderRadius: 20,
    padding: 20,
  },
  onboardingWrapWeb: {
    backgroundColor: 'rgba(255, 255, 255, 0.86)',
    borderColor: 'rgba(204, 208, 218, 0.9)',
    shadowColor: Latte.text,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
  },
  onboardingWrapKeyboard: {
    marginTop: 8,
    marginBottom: 8,
  },
  onboardingTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: Latte.text,
    fontFamily: Fonts.serif,
  },
  onboardingTitleWeb: {
    fontSize: 30,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  onboardingSubtitle: {
    marginTop: 6,
    fontSize: 14,
    color: Latte.subtext0,
    fontFamily: Fonts.sans,
  },
  label: {
    marginTop: 14,
    marginBottom: 6,
    fontSize: 13,
    fontWeight: '700',
    color: Latte.subtext0,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    fontFamily: Fonts.sans,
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
    fontFamily: Fonts.sans,
  },
  advancedFieldsWrap: {
    overflow: 'hidden',
  },
  rowFields: {
    flexDirection: 'row',
    gap: 10,
  },
  rowFieldCol: {
    flex: 1,
  },
  emojiFieldCol: {
    width: 76,
  },
  onboardingButton: {
    marginTop: 20,
    backgroundColor: Latte.mauve,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  onboardingButtonWeb: {
    paddingVertical: 14,
    borderRadius: 14,
    shadowColor: Latte.mauve,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
  },
  onboardingButtonPressed: {
    opacity: 0.85,
  },
  onboardingButtonText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 15,
    fontFamily: Fonts.sans,
  },
  tripTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: Latte.text,
    fontFamily: Fonts.serif,
  },
  tripTitleWeb: {
    fontSize: 36,
    letterSpacing: -0.6,
  },
  tripMeta: {
    fontSize: 13,
    color: Latte.subtext0,
    marginTop: 2,
    fontFamily: Fonts.sans,
  },
  tripMetaWeb: {
    fontSize: 15,
    marginTop: 4,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 4,
    ...(isWeb
      ? {
          paddingHorizontal: 40,
          paddingTop: 12,
          maxWidth: 920,
        }
      : null),
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 32,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: Latte.text,
    marginTop: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: Latte.overlay0,
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Latte.mauve,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Latte.mauve,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  fabWeb: {
    right: 36,
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  fabPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.95 }],
  },
});

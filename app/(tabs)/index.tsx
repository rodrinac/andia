import MaterialIcons from '@expo/vector-icons/MaterialIcons';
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
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';

import { DateRangeField } from '@/components/date-range-field';
import { EmojiPickerField } from '@/components/emoji-picker-field';
import { ShareTripModal } from '@/components/share-trip-modal';
import { SyncStatusPill } from '@/components/sync-status-pill';
import { TimelineCard } from '@/components/timeline-card';
import { TimelineDayHeader } from '@/components/timeline-day-header';
import { Colors, Fonts, Latte, Layout } from '@/constants/theme';
import { isTripShared, useSharingStore } from '@/store/sharing-store';
import { useSyncStatus } from '@/store/sync-store';
import { generateId, useIsOnboarding, useTripStore } from '@/store/trip-store';
import type { PlacePin, PlaceStatus } from '@/types/trip';
import { isAndiaApiConfigured } from '@/utils/andia-api';
import { confirmDestructive } from '@/utils/confirm';
import { geocodeDestinations } from '@/utils/geocode';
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
  const { state: sharingState, dispatch: sharingDispatch } = useSharingStore();
  const syncStatus = useSyncStatus(state.activeTripId);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width >= Layout.desktopBreakpoint;
  const theme = Colors.light;

  const { trips, activeTripId, places } = state;
  const [tripPlace, setTripPlace] = useState('');
  const [tripStart, setTripStart] = useState(() => todayIsoDate());
  const [tripEnd, setTripEnd] = useState(() => todayIsoDate());
  const [tripEmoji, setTripEmoji] = useState('');
  const [showTripSwitcher, setShowTripSwitcher] = useState(false);
  const [reorderRequested, setReorderRequested] = useState(false);
  const [collapsedDays, setCollapsedDays] = useState<Record<string, boolean>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [shareModalOpen, setShareModalOpen] = useState(false);

  const activeTrip = useMemo(
    () => trips.find((trip) => trip.id === activeTripId),
    [trips, activeTripId],
  );

  const activeTripPlaces = useMemo(
    () => places.filter((place) => place.tripId === activeTripId),
    [places, activeTripId],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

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

  const visibleSections = useMemo(() => {
    if (!normalizedQuery) return sections;
    return sections
      .map((section) => ({
        ...section,
        places: section.places.filter((place) =>
          place.title.toLowerCase().includes(normalizedQuery),
        ),
      }))
      .filter((section) => section.places.length > 0);
  }, [normalizedQuery, sections]);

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

  async function handleCreateFirstTrip() {
    const destination = tripPlace.trim();
    if (!destination) {
      Alert.alert('Trip setup', 'Place is required.');
      return;
    }

    // Best-effort lookup so the map opens on this destination. Never blocks creation.
    const destinationCenters = await geocodeDestinations([destination]);

    // The place is the trip's title; the emoji is stored on its own and shown beside it.
    const trip = {
      id: generateId(),
      title: destination,
      emoji: tripEmoji || undefined,
      startDate: tripStart,
      endDate: tripEnd,
      destinations: [destination],
      destinationCenters:
        Object.keys(destinationCenters).length > 0 ? destinationCenters : undefined,
    };

    dispatch({ type: 'CREATE_TRIP', trip });
  }

  function handleSelectTrip(tripId: string) {
    dispatch({ type: 'SET_ACTIVE_TRIP', tripId });
    setShowTripSwitcher(false);
    setReorderRequested(false);
    setCollapsedDays({});
    setSearchOpen(false);
    setSearchQuery('');
  }

  function handleMove(place: PlacePin, direction: 'up' | 'down') {
    dispatch({ type: 'MOVE_PLACE', id: place.id, direction });
  }

  function handleStatusChange(place: PlacePin, status: PlaceStatus) {
    dispatch({ type: 'UPDATE_PLACE', place: { ...place, status } });
  }

  function toggleDayCollapsed(date: string) {
    setCollapsedDays((current) => ({ ...current, [date]: !current[date] }));
  }

  function handleToggleSearch() {
    if (searchOpen) {
      setSearchQuery('');
      setSearchOpen(false);
    } else {
      setSearchOpen(true);
    }
  }

  function handleClearSearch() {
    setSearchQuery('');
    setSearchOpen(false);
  }

  function handleClearTrips() {
    confirmDestructive(
      'Clear all trips?',
      'This will remove all trips and timeline stops.',
      () => {
        dispatch({ type: 'CLEAR_ALL_DATA' });
        sharingDispatch({ type: 'CLEAR_ALL_SHARING' });
        setTripPlace('');
        setTripStart(todayIsoDate());
        setTripEnd(todayIsoDate());
        setTripEmoji('');
        setShowTripSwitcher(false);
        setReorderRequested(false);
        setCollapsedDays({});
        setSearchOpen(false);
        setSearchQuery('');
        setShareModalOpen(false);
      },
      'Clear',
    );
  }

  if (!loaded) return null;

  if (shouldShowOnboarding) {
    return (
      <KeyboardAvoidingView
        style={[styles.screen, { backgroundColor: theme.canvas }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={insets.top + Layout.navControlSize + 16}
      >
        {isWeb ? <OnboardingGlow /> : null}
        <View
          style={[
            styles.onboardingFrame,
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
                  Your trip companion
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
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>No active trip found</Text>
        </View>
      </View>
    );
  }

  const useTwoColumns = isDesktop && !reordering && visibleSections.length > 1;
  const mobileBarBottom = isWeb ? 20 : Math.max(insets.bottom, 12) + 8;
  const activeTripShared = isTripShared(sharingState, activeTrip.id);
  const canShareTrip = isAndiaApiConfigured();

  return (
    <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
      {/* Quiet trip header (+ compact inline toolbar on desktop) */}
      <View style={styles.headerOuter}>
        <View style={[styles.header, isDesktop && styles.headerDesktop]}>
          <View style={styles.headerIdentity}>
            <Text style={[styles.flag, isDesktop && styles.flagDesktop]}>
              {activeTrip.emoji ?? '🧳'}
            </Text>
            <View style={styles.headerText}>
              <View style={styles.tripTitleRow}>
                <Text
                  style={[styles.tripTitle, isDesktop && styles.tripTitleDesktop]}
                  numberOfLines={1}
                >
                  {activeTrip.title}
                </Text>
                {activeTripShared ? (
                  <View testID="header-shared-badge" style={styles.sharedBadge}>
                    <MaterialIcons name="people-outline" size={12} color={Latte.mauve} />
                    <Text style={styles.sharedBadgeText}>Shared</Text>
                  </View>
                ) : null}
                {activeTripShared && canShareTrip ? (
                  <SyncStatusPill tripId={activeTrip.id} />
                ) : null}
              </View>
              <Text style={styles.tripMeta} numberOfLines={1}>
                {activeTrip.destinations.join(' · ')} · {dayCount} {dayCount === 1 ? 'day' : 'days'}{' '}
                · {totalStops} stop
                {totalStops !== 1 ? 's' : ''}
              </Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            {isDesktop && !reordering ? (
              searchOpen ? (
                <View
                  style={[
                    styles.desktopSearchPill,
                    {
                      backgroundColor: theme.floatingBar,
                      borderColor: theme.floatingBarBorder,
                    },
                  ]}
                >
                  <MaterialIcons name="search" size={17} color={theme.pillIcon} />
                  <TextInput
                    testID="timeline-search-input"
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Filter stops..."
                    placeholderTextColor={Latte.overlay0}
                    autoFocus
                    style={[styles.searchInput, { color: theme.text }]}
                  />
                  <Pressable
                    testID="timeline-search-clear"
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                    hitSlop={6}
                    onPress={handleClearSearch}
                    style={({ pressed }) => [styles.clearIconBtn, pressed && styles.pressed]}
                  >
                    <MaterialIcons name="close" size={16} color={theme.pillIcon} />
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  testID="timeline-search-toggle"
                  accessibilityRole="button"
                  accessibilityLabel="Search stops"
                  onPress={handleToggleSearch}
                  style={({ pressed }) => [
                    styles.desktopSearchButton,
                    { backgroundColor: theme.pill },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialIcons name="search" size={17} color={theme.pillIcon} />
                  <Text style={[styles.desktopSearchLabel, { color: theme.muted }]}>Search</Text>
                </Pressable>
              )
            ) : null}

            {canReorder ? (
              <Pressable
                testID="reorder-toggle"
                accessibilityRole="button"
                accessibilityLabel={reordering ? 'Finish reordering stops' : 'Reorder stops'}
                accessibilityState={{ selected: reordering }}
                style={({ pressed }) => [
                  styles.iconCircle,
                  { backgroundColor: reordering ? theme.pillActive : theme.pill },
                  pressed && styles.pressed,
                ]}
                onPress={() => {
                  setShowTripSwitcher(false);
                  setSearchOpen(false);
                  setSearchQuery('');
                  setReorderRequested((current) => !current);
                }}
              >
                <MaterialIcons
                  name="swap-vert"
                  size={19}
                  color={reordering ? theme.pillActiveText : theme.pillIcon}
                />
              </Pressable>
            ) : null}

            {canShareTrip ? (
              <Pressable
                testID="share-trip-button"
                accessibilityRole="button"
                accessibilityLabel="Share trip"
                style={({ pressed }) => [
                  styles.iconCircle,
                  { backgroundColor: activeTripShared ? `${Latte.mauve}20` : theme.pill },
                  pressed && styles.pressed,
                ]}
                onPress={() => {
                  setShowTripSwitcher(false);
                  setShareModalOpen(true);
                }}
              >
                <MaterialIcons
                  name="share"
                  size={17}
                  color={activeTripShared ? Latte.mauve : theme.pillIcon}
                />
              </Pressable>
            ) : null}

            <Pressable
              testID="edit-trip-button"
              accessibilityRole="button"
              accessibilityLabel="Edit trip"
              style={({ pressed }) => [
                styles.iconCircle,
                { backgroundColor: theme.pill },
                pressed && styles.pressed,
              ]}
              onPress={() => {
                setShowTripSwitcher(false);
                router.push('/edit-trip');
              }}
            >
              <MaterialIcons name="edit" size={17} color={theme.pillIcon} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Switch trip"
              style={({ pressed }) => [
                styles.iconCircle,
                { backgroundColor: showTripSwitcher ? theme.pillHover : theme.pill },
                pressed && styles.pressed,
              ]}
              onPress={() => setShowTripSwitcher((current) => !current)}
            >
              <MaterialIcons name="swap-horiz" size={19} color={theme.pillIcon} />
            </Pressable>

            {isDesktop && !reordering ? (
              <Pressable
                testID="add-stop-fab"
                accessibilityRole="button"
                accessibilityLabel="Add stop"
                style={({ pressed }) => [
                  styles.desktopAddButton,
                  { backgroundColor: theme.pillActive },
                  pressed && styles.fabPressed,
                ]}
                onPress={() => router.push('/modal')}
              >
                <MaterialIcons name="add" size={19} color={theme.pillActiveText} />
                <Text style={[styles.desktopAddText, { color: theme.pillActiveText }]}>
                  Add stop
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>

      {activeTripShared &&
      canShareTrip &&
      (syncStatus.state === 'revoked' || syncStatus.state === 'error') ? (
        <View style={styles.syncBannerOuter}>
          <View
            testID="sync-error-banner"
            style={[styles.syncBanner, isDesktop && styles.syncBannerDesktop]}
          >
            <MaterialIcons
              name={syncStatus.state === 'revoked' ? 'link-off' : 'error-outline'}
              size={16}
              color={Latte.red}
            />
            <Text style={styles.syncBannerText}>
              {syncStatus.errorMessage ??
                (syncStatus.state === 'revoked'
                  ? 'This share link is no longer active. Your local copy is safe.'
                  : 'Unable to sync changes right now.')}
            </Text>
            {syncStatus.state === 'error' ? (
              <Pressable
                testID="sync-error-retry"
                accessibilityRole="button"
                accessibilityLabel="Retry sync"
                onPress={syncStatus.syncNow}
                hitSlop={6}
                style={({ pressed }) => [styles.syncRetryBtn, pressed && styles.pressed]}
              >
                <Text style={styles.syncRetryText}>Retry</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {showTripSwitcher ? (
        <View style={styles.switcherOuter}>
          <View
            style={[
              styles.switcherPanel,
              isDesktop && styles.switcherPanelDesktop,
              { backgroundColor: theme.canvasMuted },
            ]}
          >
            <Text style={[styles.switcherTitle, { color: theme.sectionHeader }]}>Switch Trip</Text>
            <ScrollView
              style={styles.switcherList}
              contentContainerStyle={styles.switcherListContent}
            >
              {trips.map((trip) => {
                const selected = trip.id === activeTripId;
                const shared = isTripShared(sharingState, trip.id);
                return (
                  <Pressable
                    key={trip.id}
                    style={[styles.switcherTripRow, selected && { backgroundColor: theme.pill }]}
                    onPress={() => handleSelectTrip(trip.id)}
                  >
                    <Text style={styles.switcherTripEmoji}>{trip.emoji ?? '🧳'}</Text>
                    <Text
                      style={[
                        styles.switcherTripTitle,
                        selected && styles.switcherTripTitleSelected,
                      ]}
                      numberOfLines={1}
                    >
                      {trip.title}
                    </Text>
                    {shared ? (
                      <View testID={`switcher-shared-badge-${trip.id}`} style={styles.sharedBadge}>
                        <MaterialIcons name="people-outline" size={11} color={Latte.mauve} />
                        <Text style={styles.sharedBadgeText}>Shared</Text>
                      </View>
                    ) : null}
                    {selected ? <MaterialIcons name="check" size={18} color={Latte.green} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>

            <Pressable
              style={({ pressed }) => [styles.clearTripsButton, pressed && styles.pressed]}
              onPress={handleClearTrips}
            >
              <MaterialIcons name="delete-forever" size={17} color={Latte.red} />
              <Text style={styles.clearTripsText}>Clear</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Timeline */}
      {activeTripPlaces.length === 0 ? (
        <View style={styles.emptyState}>
          <MaterialIcons name="flight" size={40} color={Latte.surface1} />
          <Text style={styles.emptyTitle}>Your trip timeline is empty</Text>
          <Text style={styles.emptySubtitle}>Tap the + button to add your first stop!</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            isDesktop && styles.scrollContentDesktop,
            { paddingBottom: isDesktop ? 40 : 108 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.timelineInner, isDesktop && styles.timelineInnerDesktop]}>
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

            {normalizedQuery && visibleSections.length === 0 ? (
              <View testID="timeline-search-empty" style={styles.searchEmpty}>
                <Text style={[styles.searchEmptyTitle, { color: theme.text }]}>
                  No stops match &ldquo;{searchQuery.trim()}&rdquo;
                </Text>
                <Pressable
                  testID="timeline-search-empty-clear"
                  accessibilityRole="button"
                  onPress={handleClearSearch}
                  style={({ pressed }) => [
                    styles.searchEmptyClear,
                    { backgroundColor: theme.pill },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.searchEmptyClearText, { color: theme.text }]}>
                    Clear search
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View style={[styles.sectionsContainer, useTwoColumns && styles.sectionsGrid]}>
                {visibleSections.map((section) => {
                  const collapsed = !normalizedQuery && Boolean(collapsedDays[section.date]);
                  return (
                    <View
                      key={section.date}
                      testID={`timeline-day-section-${section.dayNumber}`}
                      style={[styles.sectionBlock, useTwoColumns && styles.sectionColumn]}
                    >
                      <TimelineDayHeader
                        date={section.date}
                        dayNumber={section.dayNumber}
                        placeCount={section.places.length}
                        collapsed={collapsed}
                        onToggleCollapse={() => toggleDayCollapsed(section.date)}
                      />
                      {collapsed ? null : (
                        <View style={styles.sectionList}>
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
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>
      )}

      {/* Floating bottom action bar on mobile (mirrors reference: round search, wide pill, round add) */}
      {!isDesktop && !reordering ? (
        <View
          testID="timeline-bottom-bar"
          pointerEvents="box-none"
          style={[styles.bottomBar, { bottom: mobileBarBottom }]}
        >
          <Pressable
            testID="timeline-search-toggle"
            accessibilityRole="button"
            accessibilityLabel={searchOpen ? 'Close search' : 'Search stops'}
            accessibilityState={{ selected: searchOpen }}
            onPress={handleToggleSearch}
            style={({ pressed }) => [
              styles.bottomRoundBtn,
              {
                backgroundColor: searchOpen ? theme.pill : theme.floatingBar,
                borderColor: theme.floatingBarBorder,
              },
              pressed && styles.pressed,
            ]}
          >
            <MaterialIcons
              name={searchOpen ? 'close' : 'search'}
              size={22}
              color={theme.pillText}
            />
          </Pressable>

          {searchOpen ? (
            <View
              style={[
                styles.bottomWidePill,
                {
                  backgroundColor: theme.floatingBar,
                  borderColor: theme.floatingBarBorder,
                },
              ]}
            >
              <MaterialIcons name="search" size={18} color={theme.pillIcon} />
              <TextInput
                testID="timeline-search-input"
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search stops..."
                placeholderTextColor={Latte.overlay0}
                autoFocus
                style={[styles.searchInput, { color: theme.text }]}
              />
              {searchQuery.length > 0 ? (
                <Pressable
                  testID="timeline-search-clear"
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  hitSlop={6}
                  onPress={() => setSearchQuery('')}
                  style={({ pressed }) => [styles.clearIconBtn, pressed && styles.pressed]}
                >
                  <MaterialIcons name="close" size={16} color={theme.pillIcon} />
                </Pressable>
              ) : null}
            </View>
          ) : (
            <Pressable
              testID="timeline-add-pill"
              accessibilityRole="button"
              accessibilityLabel="Add a stop"
              onPress={() => router.push('/modal')}
              style={({ pressed }) => [
                styles.bottomWidePill,
                {
                  backgroundColor: theme.floatingBar,
                  borderColor: theme.floatingBarBorder,
                },
                pressed && styles.pressed,
              ]}
            >
              <MaterialIcons name="add-location-alt" size={19} color={theme.pillIcon} />
              <Text
                style={[styles.bottomPillPlaceholder, { color: theme.muted }]}
                numberOfLines={1}
              >
                Add a stop…
              </Text>
            </Pressable>
          )}

          <Pressable
            testID="add-stop-fab"
            accessibilityRole="button"
            accessibilityLabel="Add stop"
            style={({ pressed }) => [
              styles.bottomPrimaryBtn,
              { backgroundColor: theme.pillActive },
              pressed && styles.fabPressed,
            ]}
            onPress={() => router.push('/modal')}
          >
            <MaterialIcons name="add" size={24} color={theme.pillActiveText} />
          </Pressable>
        </View>
      ) : null}

      {canShareTrip ? (
        <ShareTripModal
          visible={shareModalOpen}
          trip={activeTrip}
          places={activeTripPlaces}
          media={state.media}
          onClose={() => setShareModalOpen(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  pressed: {
    opacity: 0.72,
  },
  headerOuter: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  header: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    paddingBottom: 10,
    gap: 10,
  },
  headerDesktop: {
    maxWidth: Layout.maxContentWidth,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 14,
  },
  headerIdentity: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  flag: {
    fontSize: 26,
  },
  flagDesktop: {
    fontSize: 30,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  tripTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    minWidth: 0,
  },
  syncBannerOuter: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  syncBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: `${Latte.red}12`,
    borderColor: `${Latte.red}40`,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  syncBannerDesktop: {
    maxWidth: Layout.maxContentWidth - 24,
  },
  syncBannerText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 16,
    color: Latte.text,
  },
  syncRetryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: `${Latte.red}1E`,
  },
  syncRetryText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
    color: Latte.red,
  },
  tripTitle: {
    flexShrink: 1,
    fontSize: 21,
    fontWeight: '700',
    color: Latte.text,
    fontFamily: Fonts.serif,
    letterSpacing: -0.2,
  },
  sharedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: `${Latte.mauve}1A`,
    borderColor: `${Latte.mauve}44`,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  sharedBadgeText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '600',
    color: Latte.mauve,
  },
  tripTitleDesktop: {
    fontSize: 26,
    letterSpacing: -0.4,
  },
  tripMeta: {
    fontSize: 12,
    color: Latte.subtext0,
    marginTop: 1,
    fontFamily: Fonts.sans,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  desktopSearchButton: {
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  desktopSearchLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '500',
  },
  desktopSearchPill: {
    height: 36,
    width: 220,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  desktopAddButton: {
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  desktopAddText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontFamily: Fonts.sans,
    fontSize: 14,
    paddingVertical: 0,
  },
  clearIconBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switcherOuter: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  switcherPanel: {
    width: '100%',
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  switcherPanelDesktop: {
    maxWidth: Layout.maxContentWidth - 24,
  },
  switcherTitle: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 4,
  },
  switcherList: {
    maxHeight: 170,
  },
  switcherListContent: {
    gap: 4,
  },
  switcherTripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  switcherTripEmoji: {
    fontSize: 16,
  },
  switcherTripTitle: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Latte.text,
    fontWeight: '500',
  },
  switcherTripTitleSelected: {
    fontWeight: '600',
  },
  clearTripsButton: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: Latte.red + '16',
  },
  clearTripsText: {
    color: Latte.red,
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  scrollContentDesktop: {
    paddingHorizontal: 28,
  },
  timelineInner: {
    width: '100%',
  },
  timelineInnerDesktop: {
    maxWidth: Layout.maxContentWidth - 24,
  },
  reorderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    marginBottom: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: Latte.mauve + '14',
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
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Latte.mauve,
  },
  reorderDoneText: {
    color: Latte.white,
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  sectionsContainer: {
    width: '100%',
  },
  sectionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    rowGap: 12,
  },
  sectionBlock: {
    width: '100%',
  },
  sectionColumn: {
    width: '48%',
  },
  sectionList: {
    gap: 2,
  },
  searchEmpty: {
    alignItems: 'center',
    paddingVertical: 48,
    gap: 12,
  },
  searchEmptyTitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '500',
  },
  searchEmptyClear: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
  },
  searchEmptyClearText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 32,
  },
  emptyTitle: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: '600',
    color: Latte.text,
    marginTop: 6,
  },
  emptySubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Latte.overlay1,
    textAlign: 'center',
  },
  bottomBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bottomRoundBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomWidePill: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bottomPillPlaceholder: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '500',
  },
  bottomPrimaryBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
  // Onboarding styles
  onboardingFrame: {
    flex: 1,
  },
  onboardingFrameWeb: {
    justifyContent: 'center',
  },
  onboardingFrameKeyboard: {
    justifyContent: 'flex-start',
  },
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
    minHeight: 160,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  onboardingTopAreaWeb: {
    minHeight: 185,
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
    paddingHorizontal: 20,
    paddingBottom: 18,
  },
  onboardingBottomAreaWeb: {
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
    marginVertical: 16,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    backgroundColor: Latte.mantle,
    borderRadius: 20,
    padding: 20,
  },
  onboardingWrapWeb: {
    backgroundColor: 'rgba(230, 233, 239, 0.88)',
  },
  onboardingWrapKeyboard: {
    marginTop: 8,
    marginBottom: 8,
  },
  onboardingTitle: {
    fontSize: 26,
    fontWeight: '700',
    color: Latte.text,
    fontFamily: Fonts.serif,
  },
  onboardingTitleWeb: {
    fontSize: 28,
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
    fontSize: 12,
    fontWeight: '600',
    color: Latte.subtext0,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    fontFamily: Fonts.sans,
  },
  input: {
    backgroundColor: Latte.base,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Latte.text,
    borderWidth: 1,
    borderColor: Latte.surface0,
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
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: 'center',
  },
  onboardingButtonWeb: {
    paddingVertical: 14,
  },
  onboardingButtonPressed: {
    opacity: 0.85,
  },
  onboardingButtonText: {
    color: Latte.white,
    fontWeight: '600',
    fontSize: 15,
    fontFamily: Fonts.sans,
  },
});

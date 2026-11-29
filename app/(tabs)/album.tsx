import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Colors, Fonts, Layout } from '@/constants/theme';
import { useTripStore } from '@/store/trip-store';

export default function AlbumScreen() {
  const { width } = useWindowDimensions();
  const isDesktop = width >= Layout.desktopBreakpoint;
  const theme = Colors.light;
  const { state } = useTripStore();
  const activeTrip = state.trips.find((trip) => trip.id === state.activeTripId);

  return (
    <View
      style={[styles.screen, { backgroundColor: theme.canvas }, isDesktop && styles.screenDesktop]}
    >
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.sectionHeader }]}>
            {activeTrip ? `${activeTrip.title} · Memories` : 'Memories'}
          </Text>
          <MaterialIcons name="keyboard-arrow-down" size={18} color={theme.sectionHeader} />
        </View>

        <View
          style={[
            styles.surface,
            isDesktop && styles.surfaceDesktop,
            { backgroundColor: theme.canvasMuted },
          ]}
        >
          <View style={[styles.iconWrap, { backgroundColor: theme.pill }]}>
            <MaterialIcons
              name="photo-library"
              size={28}
              color={theme.pillIcon}
              accessibilityLabel="Photo library icon"
            />
          </View>
          <View style={[styles.copy, isDesktop && styles.copyDesktop]}>
            <Text style={[styles.title, { color: theme.text }]}>Coming in the next milestone</Text>
            <Text style={[styles.hint, isDesktop && styles.hintDesktop, { color: theme.muted }]}>
              Place-based memories grouped by stop will land here, with export-ready layouts for
              your trip afterglow.
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
    alignItems: 'center',
  },
  screenDesktop: {
    paddingHorizontal: 28,
    paddingTop: 12,
  },
  inner: {
    width: '100%',
    gap: 10,
  },
  innerDesktop: {
    maxWidth: Layout.maxContentWidth - 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  sectionTitle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  surface: {
    borderRadius: 18,
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 12,
  },
  surfaceDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 28,
    gap: 18,
  },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    alignItems: 'center',
    gap: 4,
  },
  copyDesktop: {
    flex: 1,
    alignItems: 'flex-start',
  },
  title: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: '600',
  },
  hint: {
    maxWidth: 480,
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  hintDesktop: {
    textAlign: 'left',
  },
});

import { Tabs, TabList, TabSlot, TabTrigger } from 'expo-router/ui';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopNavPill } from '@/components/top-nav-pill';
import { Colors, Fonts, Layout } from '@/constants/theme';
import { useIsOnboarding } from '@/store/trip-store';

/**
 * Top-row pill navigation shared across native and web:
 * round "A" brand mark + active tab as a mauve pill + inactive tabs as soft round icon buttons.
 * Respects safe-area insets on native and constrains width on wide viewports.
 */
export default function TabLayout() {
  const isOnboarding = useIsOnboarding();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width >= Layout.desktopBreakpoint;
  const theme = Colors.light;

  const topPadding = Platform.OS === 'web' ? (isDesktop ? 16 : 12) : insets.top + 8;

  return (
    <Tabs style={[styles.root, { backgroundColor: theme.canvas }]}>
      <View style={styles.shell}>
        <View testID="top-nav-bar" style={[styles.barWrap, { paddingTop: topPadding }]}>
          <View accessibilityRole="tablist" style={[styles.bar, isDesktop && styles.barDesktop]}>
            <View
              accessible
              accessibilityLabel="Andia"
              style={[
                styles.avatar,
                {
                  backgroundColor: theme.pill,
                  borderColor: theme.pillBorder,
                },
              ]}
            >
              <Text style={[styles.avatarLetter, { color: theme.pillText }]}>A</Text>
            </View>

            <View style={styles.tabs}>
              <TabTrigger name="index" asChild>
                <TopNavPill icon="event" label="Timeline" />
              </TabTrigger>
              <TabTrigger name="map" asChild>
                <TopNavPill icon="map" label="Map" disabled={isOnboarding} />
              </TabTrigger>
              <TabTrigger name="album" asChild>
                <TopNavPill icon="photo-library" label="Album" disabled={isOnboarding} />
              </TabTrigger>
            </View>
          </View>
        </View>

        <View style={[styles.content, { backgroundColor: theme.canvas }]}>
          <TabSlot />
        </View>
      </View>

      {/* Route config only — visible chrome lives in the top bar above. */}
      <TabList style={styles.hiddenList}>
        <TabTrigger name="index" href="/" />
        <TabTrigger name="map" href="/map" />
        <TabTrigger name="album" href="/album" />
      </TabList>
    </Tabs>
  );
}

const SIZE = Layout.navControlSize;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  shell: {
    flex: 1,
    flexDirection: 'column',
    minHeight: 0,
  },
  barWrap: {
    paddingBottom: 10,
    paddingHorizontal: 16,
    width: '100%',
    alignItems: 'center',
  },
  bar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  barDesktop: {
    maxWidth: Layout.maxContentWidth,
    paddingHorizontal: 12,
  },
  avatar: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 24,
  },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  content: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
  },
  hiddenList: {
    display: 'none',
  },
});

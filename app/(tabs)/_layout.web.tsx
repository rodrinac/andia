import { Tabs, TabList, TabSlot, TabTrigger } from 'expo-router/ui';
import { StyleSheet, Text, View } from 'react-native';

import { WebSidebarTab } from '@/components/web-sidebar-tab';
import { Fonts, Latte } from '@/constants/theme';
import { useIsOnboarding } from '@/store/trip-store';

/**
 * Desktop web shell: CinemaClub-style left rail + full-bleed content.
 * Native keeps the bottom tab bar via `_layout.tsx`.
 * During onboarding the rail stays put (it is the page chrome) and Map/Album
 * are disabled until the first trip exists.
 */
export default function WebTabLayout() {
  const isOnboarding = useIsOnboarding();

  return (
    <Tabs style={styles.root}>
      <View style={styles.shell}>
        <View style={styles.sidebar} accessibilityRole="tablist">
          <View style={styles.brand}>
            <View style={styles.brandMark}>
              <Text style={styles.brandLetter}>A</Text>
            </View>
            <Text style={styles.brandName}>Andia</Text>
          </View>

          <View style={styles.nav}>
            <TabTrigger name="index" asChild>
              <WebSidebarTab icon="event" label="Timeline" />
            </TabTrigger>
            <TabTrigger name="map" asChild>
              <WebSidebarTab icon="map" label="Map" disabled={isOnboarding} />
            </TabTrigger>
            <TabTrigger name="album" asChild>
              <WebSidebarTab icon="photo-library" label="Album" disabled={isOnboarding} />
            </TabTrigger>
          </View>
        </View>

        <View style={styles.content}>
          <TabSlot />
        </View>
      </View>

      {/* Route config only — visible chrome lives in the sidebar above. */}
      <TabList style={styles.hiddenList}>
        <TabTrigger name="index" href="/" />
        <TabTrigger name="map" href="/map" />
        <TabTrigger name="album" href="/album" />
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: Latte.base,
  },
  shell: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 0,
  },
  sidebar: {
    width: 88,
    paddingTop: 20,
    paddingBottom: 24,
    paddingHorizontal: 10,
    backgroundColor: Latte.mantle,
    borderRightWidth: 1,
    borderRightColor: Latte.surface0,
    alignItems: 'center',
  },
  brand: {
    alignItems: 'center',
    gap: 8,
    marginBottom: 28,
  },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: Latte.mauve,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Latte.mauve,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
  },
  brandLetter: {
    color: '#ffffff',
    fontFamily: Fonts.serif,
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 28,
  },
  brandName: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: Latte.subtext0,
  },
  nav: {
    flex: 1,
    width: '100%',
    gap: 6,
    alignItems: 'center',
  },
  content: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    backgroundColor: Latte.base,
  },
  hiddenList: {
    display: 'none',
  },
});

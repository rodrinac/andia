import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Fonts, Latte } from '@/constants/theme';

const isWeb = Platform.OS === 'web';

export default function MapScreen() {
  if (isWeb) {
    return (
      <View style={styles.webScreen}>
        <View style={styles.webHeader}>
          <Text style={styles.webTitle}>Map</Text>
          <Text style={styles.webSubtitle}>Pins, day filters, and next-stop focus</Text>
        </View>
        <View style={styles.webBody}>
          <View style={styles.webCard}>
            <View style={styles.webIconWrap}>
              <MaterialIcons name="map" size={36} color={Latte.sapphire} />
            </View>
            <Text style={styles.webCardTitle}>Coming in the next milestone ✨</Text>
            <Text style={styles.webCardHint}>
              Your Rome and Naples stops will plot here with day filters and a clear next-stop
              highlight.
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.iconWrap}>
        <MaterialIcons name="map" size={64} color={Latte.surface1} />
      </View>
      <Text style={styles.title}>Map</Text>
      <Text style={styles.subtitle}>Coming in the next milestone ✨</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Latte.base,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 28,
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: Latte.text,
    fontFamily: Fonts.serif,
  },
  subtitle: {
    fontSize: 14,
    color: Latte.overlay0,
    fontFamily: Fonts.sans,
  },
  webScreen: {
    flex: 1,
    backgroundColor: Latte.base,
    paddingHorizontal: 40,
    paddingTop: 36,
    paddingBottom: 32,
  },
  webHeader: {
    gap: 6,
    marginBottom: 28,
  },
  webTitle: {
    fontFamily: Fonts.serif,
    fontSize: 44,
    fontWeight: '700',
    letterSpacing: -0.8,
    color: Latte.text,
  },
  webSubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    color: Latte.subtext0,
  },
  webBody: {
    flex: 1,
  },
  webCard: {
    flex: 1,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Latte.surface0,
    backgroundColor: Latte.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
    gap: 12,
  },
  webIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: 'rgba(32, 159, 181, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  webCardTitle: {
    fontFamily: Fonts.sans,
    fontSize: 18,
    fontWeight: '600',
    color: Latte.text,
    textAlign: 'center',
  },
  webCardHint: {
    maxWidth: 420,
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 21,
    color: Latte.overlay1,
    textAlign: 'center',
  },
});

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts, Latte } from '@/constants/theme';
import { useSyncStatus, type SyncVisualState } from '@/store/sync-store';

type SyncStatusPillProps = {
  tripId: string;
};

function getPillAppearance(
  state: SyncVisualState,
  pendingCount: number,
): {
  label: string;
  accessibilityLabel: string;
  icon: keyof typeof MaterialIcons.glyphMap | null;
  color: string;
  backgroundColor: string;
  borderColor: string;
  interactive: boolean;
} {
  switch (state) {
    case 'syncing':
      return {
        label: 'Syncing…',
        accessibilityLabel: 'Syncing shared trip changes',
        icon: null,
        color: Latte.mauve,
        backgroundColor: `${Latte.mauve}14`,
        borderColor: `${Latte.mauve}3D`,
        interactive: false,
      };
    case 'pending': {
      const label = pendingCount > 1 ? `Pending (${pendingCount})` : 'Pending';
      return {
        label,
        accessibilityLabel: `${pendingCount} pending change${pendingCount === 1 ? '' : 's'}. Tap to sync now.`,
        icon: 'cloud-upload',
        color: Latte.peach,
        backgroundColor: `${Latte.peach}16`,
        borderColor: `${Latte.peach}44`,
        interactive: true,
      };
    }
    case 'offline': {
      const label = pendingCount > 0 ? `Offline (${pendingCount})` : 'Offline';
      return {
        label,
        accessibilityLabel:
          pendingCount > 0
            ? `Offline with ${pendingCount} pending change${pendingCount === 1 ? '' : 's'}`
            : 'Offline. Changes will sync when back online.',
        icon: 'cloud-off',
        color: Latte.peach,
        backgroundColor: `${Latte.peach}16`,
        borderColor: `${Latte.peach}44`,
        interactive: false,
      };
    }
    case 'error':
      return {
        label: 'Sync error',
        accessibilityLabel: 'Sync failed. Tap to retry.',
        icon: 'error-outline',
        color: Latte.red,
        backgroundColor: `${Latte.red}14`,
        borderColor: `${Latte.red}44`,
        interactive: true,
      };
    case 'revoked':
      return {
        label: 'Link inactive',
        accessibilityLabel: 'This share link is no longer active.',
        icon: 'link-off',
        color: Latte.red,
        backgroundColor: `${Latte.red}14`,
        borderColor: `${Latte.red}44`,
        interactive: false,
      };
    case 'synced':
    default:
      return {
        label: 'Synced',
        accessibilityLabel: 'Shared trip is synced. Tap to check for updates.',
        icon: 'cloud-done',
        color: Latte.green,
        backgroundColor: `${Latte.green}16`,
        borderColor: `${Latte.green}44`,
        interactive: true,
      };
  }
}

export function SyncStatusPill({ tripId }: SyncStatusPillProps) {
  const { state, pendingCount, errorMessage, syncNow } = useSyncStatus(tripId);
  if (state === 'idle') return null;

  const appearance = getPillAppearance(state, pendingCount);
  const a11yLabel = errorMessage
    ? `${appearance.accessibilityLabel} ${errorMessage}`
    : appearance.accessibilityLabel;

  const content = (
    <View
      testID="sync-status-pill"
      accessibilityState={{ disabled: !appearance.interactive }}
      style={[
        styles.pill,
        {
          backgroundColor: appearance.backgroundColor,
          borderColor: appearance.borderColor,
        },
      ]}
    >
      {appearance.icon ? (
        <MaterialIcons name={appearance.icon} size={12} color={appearance.color} />
      ) : (
        <ActivityIndicator size={10} color={appearance.color} />
      )}
      <Text style={[styles.label, { color: appearance.color }]}>{appearance.label}</Text>
    </View>
  );

  if (!appearance.interactive) {
    return (
      <View accessible accessibilityLabel={a11yLabel}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      hitSlop={4}
      onPress={syncNow}
      style={({ pressed }) => pressed && styles.pressed}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  label: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.72,
  },
});

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Haptics from 'expo-haptics';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';

import { Colors, Fonts, Layout } from '@/constants/theme';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

export type TopNavPillProps = {
  icon: IconName;
  label: string;
  isFocused?: boolean;
  disabled?: boolean;
  onPress?: TabTriggerSlotProps['onPress'];
  onLongPress?: TabTriggerSlotProps['onLongPress'];
};

export function TopNavPill({
  icon,
  label,
  isFocused,
  disabled = false,
  onPress,
  onLongPress,
}: TopNavPillProps) {
  const theme = Colors.light;
  const selected = !!isFocused && !disabled;

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => {
        if (!disabled && Platform.OS === 'ios') {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
      }}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.base,
        selected ? styles.activePill : styles.inactiveCircle,
        selected ? { backgroundColor: theme.pillActive } : { backgroundColor: theme.pill },
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <MaterialIcons
        name={icon}
        size={20}
        color={selected ? theme.pillActiveText : theme.pillIcon}
      />
      {selected ? (
        <Text style={[styles.label, { color: theme.pillActiveText }]} numberOfLines={1}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

const SIZE = Layout.navControlSize;

const styles = StyleSheet.create({
  base: {
    height: SIZE,
    borderRadius: SIZE / 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activePill: {
    paddingHorizontal: 18,
    gap: 8,
  },
  inactiveCircle: {
    width: SIZE,
  },
  label: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  pressed: {
    opacity: 0.82,
  },
  disabled: {
    opacity: 0.42,
    pointerEvents: 'auto',
  },
});

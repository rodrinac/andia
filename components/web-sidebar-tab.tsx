import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts, Latte } from '@/constants/theme';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

export type WebSidebarTabProps = {
  icon: IconName;
  label: string;
  isFocused?: boolean;
  onPress?: TabTriggerSlotProps['onPress'];
  onLongPress?: TabTriggerSlotProps['onLongPress'];
};

export function WebSidebarTab({ icon, label, isFocused, onPress, onLongPress }: WebSidebarTabProps) {
  const color = isFocused ? Latte.mauve : Latte.overlay1;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: !!isFocused }}
      style={[styles.tab, isFocused && styles.tabFocused]}
    >
      <View style={[styles.iconWell, isFocused && styles.iconWellFocused]}>
        <MaterialIcons name={icon} size={22} color={color} />
      </View>
      <Text style={[styles.label, { color }, isFocused && styles.labelFocused]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tab: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 16,
    width: '100%',
  },
  tabFocused: {
    backgroundColor: 'rgba(136, 57, 239, 0.08)',
  },
  iconWell: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWellFocused: {
    backgroundColor: 'rgba(136, 57, 239, 0.12)',
  },
  label: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  labelFocused: {
    fontWeight: '700',
  },
});

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Fonts, Latte } from '@/constants/theme';

const EMOJI_GROUPS: { title: string; emojis: string[] }[] = [
  {
    title: 'Flags',
    emojis: [
      '🇮🇹',
      '🇫🇷',
      '🇪🇸',
      '🇵🇹',
      '🇬🇷',
      '🇩🇪',
      '🇬🇧',
      '🇮🇪',
      '🇳🇱',
      '🇨🇭',
      '🇦🇹',
      '🇭🇷',
      '🇺🇸',
      '🇧🇷',
      '🇦🇷',
      '🇲🇽',
      '🇯🇵',
      '🇹🇭',
    ],
  },
  {
    title: 'Travel',
    emojis: [
      '✈️',
      '🧳',
      '🗺️',
      '🧭',
      '🎒',
      '📸',
      '🏛️',
      '🏰',
      '⛪',
      '🗼',
      '🏖️',
      '🏝️',
      '⛰️',
      '🌋',
      '🚆',
      '🛵',
      '🚗',
      '⛵',
    ],
  },
  {
    title: 'Food',
    emojis: ['🍕', '🍝', '🍷', '☕', '🍦', '🥐', '🧀', '🍋', '🍹'],
  },
  {
    title: 'Vibes',
    emojis: ['🌅', '🌊', '🌸', '☀️', '🌙', '❤️', '✨', '🎉', '💫'],
  },
];

/** Keeps a pasted emoji (flags and ZWJ sequences included) without letting a paragraph in. */
function trimCustomEmoji(text: string) {
  return Array.from(text.trim()).slice(0, 8).join('');
}

export interface EmojiPickerFieldProps {
  value: string;
  onChange: (emoji: string) => void;
  placeholder?: string;
  testID?: string;
}

export function EmojiPickerField({
  value,
  onChange,
  placeholder = '🧳',
  testID = 'emoji-field',
}: EmojiPickerFieldProps) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState('');

  function pick(emoji: string) {
    onChange(emoji);
    setOpen(false);
  }

  function applyCustom() {
    const emoji = trimCustomEmoji(custom);
    if (emoji) pick(emoji);
  }

  return (
    <>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={value ? `Trip emoji ${value}, change` : 'Choose a trip emoji'}
        style={({ pressed }) => [styles.field, pressed && styles.pressed]}
        onPress={() => {
          setCustom('');
          setOpen(true);
        }}
      >
        <Text style={[styles.fieldEmoji, !value && styles.fieldPlaceholder]}>
          {value || placeholder}
        </Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityLabel="Close emoji picker"
            onPress={() => setOpen(false)}
          />
          <View style={styles.sheet} testID="emoji-picker">
            <View style={styles.header}>
              <Text style={styles.title}>Pick an emoji</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={10}
                onPress={() => setOpen(false)}
              >
                <MaterialIcons name="close" size={20} color={Latte.overlay1} />
              </Pressable>
            </View>

            <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
              {EMOJI_GROUPS.map((group) => (
                <View key={group.title}>
                  <Text style={styles.groupTitle}>{group.title}</Text>
                  <View style={styles.grid}>
                    {group.emojis.map((emoji) => (
                      <Pressable
                        key={emoji}
                        testID={`emoji-option-${emoji}`}
                        accessibilityRole="button"
                        accessibilityLabel={emoji}
                        style={({ pressed }) => [
                          styles.option,
                          emoji === value && styles.optionSelected,
                          pressed && styles.pressed,
                        ]}
                        onPress={() => pick(emoji)}
                      >
                        <Text style={styles.optionEmoji}>{emoji}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ))}
            </ScrollView>

            <Text style={styles.groupTitle}>Or use your own</Text>
            <View style={styles.customRow}>
              <TextInput
                testID="emoji-custom-input"
                style={styles.customInput}
                value={custom}
                onChangeText={setCustom}
                onSubmitEditing={applyCustom}
                placeholder="Paste or type any emoji"
                placeholderTextColor={Latte.overlay0}
              />
              <Pressable
                testID="emoji-custom-use"
                accessibilityRole="button"
                style={({ pressed }) => [styles.useButton, pressed && styles.pressed]}
                onPress={applyCustom}
              >
                <Text style={styles.useText}>Use</Text>
              </Pressable>
            </View>

            {value ? (
              <Pressable
                testID="emoji-clear"
                accessibilityRole="button"
                hitSlop={8}
                style={styles.clearButton}
                onPress={() => pick('')}
              >
                <Text style={styles.clearText}>Remove emoji</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  field: {
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Latte.surface1,
  },
  fieldEmoji: {
    fontSize: 22,
  },
  fieldPlaceholder: {
    opacity: 0.35,
  },
  pressed: {
    opacity: 0.8,
  },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(76, 79, 105, 0.35)',
  },
  sheet: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '85%',
    backgroundColor: Latte.base,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Latte.surface0,
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: Latte.text,
    fontFamily: Fonts.serif,
  },
  scroll: {
    flexGrow: 0,
  },
  groupTitle: {
    marginTop: 14,
    marginBottom: 6,
    fontSize: 12,
    fontWeight: '700',
    color: Latte.subtext0,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    fontFamily: Fonts.sans,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  option: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.white,
  },
  optionSelected: {
    borderWidth: 2,
    borderColor: Latte.mauve,
  },
  optionEmoji: {
    fontSize: 24,
  },
  customRow: {
    flexDirection: 'row',
    gap: 8,
  },
  customInput: {
    flex: 1,
    backgroundColor: Latte.white,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: Latte.text,
    borderWidth: 1,
    borderColor: Latte.surface1,
  },
  useButton: {
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: Latte.mauve,
  },
  useText: {
    color: Latte.white,
    fontWeight: '700',
    fontSize: 15,
  },
  clearButton: {
    alignSelf: 'flex-start',
    marginTop: 14,
  },
  clearText: {
    fontSize: 14,
    fontWeight: '600',
    color: Latte.red,
  },
});

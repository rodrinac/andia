import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Latte } from '@/constants/theme';
import type { PlaceStatus } from '@/types/trip';

interface PlaceStatusActionsProps {
  status: PlaceStatus;
  placeTitle: string;
  onChange: (status: PlaceStatus) => void;
  /** Quiet icon-only circular toggles for flat timeline rows. Place detail uses labeled pills. */
  compact?: boolean;
}

/**
 * One tap marks a stop visited or skipped. Tapping the status it already has
 * puts it back to planned, so a mis-tap is undone the same way.
 */
export function PlaceStatusActions({
  status,
  placeTitle,
  onChange,
  compact = false,
}: PlaceStatusActionsProps) {
  function choose(choice: 'visited' | 'skipped') {
    onChange(status === choice ? 'planned' : choice);
  }

  return (
    <View style={[styles.row, compact && styles.rowCompact]}>
      <StatusButton
        testID="mark-visited"
        label="Visited"
        icon="check"
        tone="visited"
        selected={status === 'visited'}
        compact={compact}
        accessibilityLabel={
          status === 'visited'
            ? `${placeTitle} is visited. Mark as planned`
            : `Mark ${placeTitle} as visited`
        }
        onPress={() => choose('visited')}
      />
      <StatusButton
        testID="mark-skipped"
        label="Skipped"
        icon="skip-next"
        tone="skipped"
        selected={status === 'skipped'}
        compact={compact}
        accessibilityLabel={
          status === 'skipped'
            ? `${placeTitle} is skipped. Mark as planned`
            : `Mark ${placeTitle} as skipped`
        }
        onPress={() => choose('skipped')}
      />
    </View>
  );
}

function StatusButton({
  testID,
  label,
  icon,
  tone,
  selected,
  compact,
  accessibilityLabel,
  onPress,
}: {
  testID: string;
  label: string;
  icon: 'check' | 'skip-next';
  tone: 'visited' | 'skipped';
  selected: boolean;
  compact: boolean;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const theme = Colors.light;
  const color = selected
    ? tone === 'visited'
      ? Latte.green
      : theme.text
    : compact
      ? theme.sectionHeader
      : Latte.subtext0;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        compact ? styles.compactButton : styles.button,
        compact && { backgroundColor: theme.canvasMuted },
        selected && tone === 'visited' && (compact ? styles.compactVisited : styles.buttonVisited),
        selected && tone === 'skipped' && (compact ? styles.compactSkipped : styles.buttonSkipped),
        pressed && styles.buttonPressed,
      ]}
    >
      <MaterialIcons name={icon} size={compact ? 15 : 16} color={color} />
      {compact ? null : (
        <Text
          style={[
            styles.label,
            selected && tone === 'visited' && styles.labelVisited,
            selected && tone === 'skipped' && styles.labelSkipped,
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  rowCompact: {
    flexWrap: 'nowrap',
    gap: 6,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Latte.surface1,
    backgroundColor: Latte.white,
  },
  compactButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactVisited: {
    backgroundColor: Latte.green + '24',
  },
  compactSkipped: {
    backgroundColor: Latte.surface0,
  },
  buttonVisited: {
    backgroundColor: Latte.green + '18',
    borderColor: Latte.green,
  },
  buttonSkipped: {
    backgroundColor: Latte.surface0,
    borderColor: Latte.overlay0,
  },
  buttonPressed: {
    opacity: 0.72,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: Latte.subtext0,
  },
  labelVisited: {
    color: Latte.green,
  },
  labelSkipped: {
    color: Latte.subtext0,
  },
});

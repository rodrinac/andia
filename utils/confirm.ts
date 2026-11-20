import { Alert, Platform } from 'react-native';

/**
 * Cross-platform confirm. RN `Alert.alert` with buttons is a no-op on web,
 * so we fall back to `window.confirm` there.
 */
export function confirmDestructive(
  title: string,
  message: string,
  onConfirm: () => void,
  confirmLabel = 'Clear',
) {
  if (Platform.OS === 'web') {
    const ok =
      typeof window !== 'undefined' &&
      window.confirm([title, message].filter(Boolean).join('\n\n'));
    if (ok) onConfirm();
    return;
  }

  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

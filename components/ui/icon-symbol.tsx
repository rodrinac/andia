// Fallback for using MaterialIcons on Android and web.

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { SFSymbol, SymbolWeight } from 'expo-symbols';
import { ComponentProps } from 'react';
import { type ColorValue, type StyleProp, type TextStyle } from 'react-native';

type IconMapping = Record<SFSymbol, ComponentProps<typeof MaterialIcons>['name']>;
type IconSymbolName = keyof typeof MAPPING;

/**
 * Add your SF Symbols to Material Icons mappings here.
 * - see Material Icons in the [Icons Directory](https://icons.expo.fyi).
 * - see SF Symbols in the [SF Symbols](https://developer.apple.com/sf-symbols/) app.
 */
const MAPPING = {
  'house.fill': 'home',
  'paperplane.fill': 'send',
  'chevron.left.forwardslash.chevron.right': 'code',
  'chevron.right': 'chevron-right',
  calendar: 'event',
  'map.fill': 'map',
  'photo.on.rectangle': 'photo-library',
  plus: 'add',
  'star.fill': 'star',
  'bed.double.fill': 'hotel',
  'fork.knife': 'restaurant',
  'tram.fill': 'tram',
  'camera.fill': 'photo-camera',
  'lightbulb.fill': 'lightbulb',
  'mappin.and.ellipse': 'place',
  'ticket.fill': 'confirmation-number',
  pencil: 'edit',
  trash: 'delete',
  xmark: 'close',
  'chevron.left': 'chevron-left',
  clock: 'schedule',
  'note.text': 'notes',
  'arrow.left': 'arrow-back',
  ellipsis: 'more-horiz',
} as IconMapping;

/**
 * An icon component that uses native SF Symbols on iOS, and Material Icons on Android and web.
 * This ensures a consistent look across platforms, and optimal resource usage.
 * Icon `name`s are based on SF Symbols and require manual mapping to Material Icons.
 */
export function IconSymbol({
  name,
  size = 24,
  color,
  style,
}: {
  name: IconSymbolName;
  size?: number;
  color: ColorValue;
  style?: StyleProp<TextStyle>;
  weight?: SymbolWeight;
}) {
  // MaterialIcons' color prop rejects some ColorValue variants that Text styles accept.
  return <MaterialIcons size={size} name={MAPPING[name]} style={[{ color }, style]} />;
}

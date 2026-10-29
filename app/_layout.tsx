import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { Latte, Mocha } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { TripProvider } from '@/store/trip-store';

const LatteNavTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: Latte.mauve,
    background: Latte.base,
    card: Latte.mantle,
    text: Latte.text,
    border: Latte.surface0,
  },
};

const MochaNavTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: Mocha.mauve,
    background: Mocha.base,
    card: Mocha.mantle,
    text: Mocha.text,
    border: Mocha.surface0,
  },
};

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  const colorScheme = useColorScheme();

  return (
    <TripProvider>
      <ThemeProvider value={colorScheme === 'dark' ? MochaNavTheme : LatteNavTheme}>
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="modal"
            options={{
              presentation: 'modal',
              title: 'Add Stop',
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="place/[id]"
            options={{
              headerShown: false,
            }}
          />
        </Stack>
        <StatusBar style="auto" />
      </ThemeProvider>
    </TripProvider>
  );
}

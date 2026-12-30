import { DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { Latte } from '@/constants/theme';
import { SharingProvider } from '@/store/sharing-store';
import { SyncProvider } from '@/store/sync-store';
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

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  return (
    <TripProvider>
      <SharingProvider>
        <SyncProvider>
          <ThemeProvider value={LatteNavTheme}>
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
                name="edit-trip"
                options={{
                  presentation: 'modal',
                  title: 'Edit Trip',
                  headerShown: false,
                }}
              />
              <Stack.Screen
                name="place/[id]"
                options={{
                  headerShown: false,
                }}
              />
              <Stack.Screen
                name="t/[token]"
                options={{
                  headerShown: false,
                }}
              />
            </Stack>
            <StatusBar style="dark" />
          </ThemeProvider>
        </SyncProvider>
      </SharingProvider>
    </TripProvider>
  );
}

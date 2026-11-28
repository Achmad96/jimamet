import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { View, ActivityIndicator, LogBox } from 'react-native';
import { useFonts } from 'expo-font';
import { Feather } from '@expo/vector-icons';

import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { getAuthToken, apiGetMe, onUnauthorized } from '@/lib/api';

LogBox.ignoreLogs([
  "The action 'ROUTE_NAMES_CHANGED'",
]);

export { ErrorBoundary } from 'expo-router';

export const unstable_settings = {
  initialRouteName: '(tabs)',
};

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    ...Feather.font,
  });
  const [isReady, setIsReady] = useState(false);
  const segments = useSegments();
  const router = useRouter();
  const colorScheme = useColorScheme();

  const rootSegment = segments[0];

  useEffect(() => {
    return onUnauthorized(() => {
      router.replace('/(auth)/login');
    });
  }, [router]);

  useEffect(() => {
    if (!fontsLoaded && !fontError) return;

    async function checkAuth() {
      try {
        const token = await getAuthToken();
        const inAuthGroup = rootSegment === '(auth)';

        if (!token && !inAuthGroup) {
          router.replace('/(auth)/login');
        } else if (token && inAuthGroup) {
          router.replace('/(tabs)');
        } else if (token && !inAuthGroup) {
          // Validate stored token in background; 401 triggers onUnauthorized redirect automatically
          apiGetMe().catch(() => {});
        }
      } catch (e) {
        console.warn('Auth check error:', e);
      } finally {
        setIsReady(true);
        SplashScreen.hideAsync();
      }
    }

    checkAuth();
  }, [rootSegment, fontsLoaded, fontError]);

  if (!isReady || (!fontsLoaded && !fontError)) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.surface }}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
      </Stack>
    </ThemeProvider>
  );
}

import { useEffect } from 'react';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { setSessionExpiredHandler } from '../apis/apis';

export default function RootLayout() {
  useEffect(() => {
    setSessionExpiredHandler(() => router.replace('/pages/login'));
    return () => setSessionExpiredHandler(null);
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: '#050a16' },
        }}
      />
    </SafeAreaProvider>
  );
}

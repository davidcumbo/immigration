/**
 * Root layout: providers + navigation stack.
 *
 * Order matters: QueryClient (server cache) → Auth (session) →
 * DatabaseProvider (SQLite, offline-first) → OfflineProvider (connectivity
 * + outbox flush, needs the database). Screens never touch SQLite or the
 * network directly; they go through these providers.
 */

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '../state/auth';
import { OfflineProvider } from '../state/offline';
import { DatabaseProvider } from '../offline/db';
import { colors } from '../theme';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
      // Never refetch on focus while offline: the cache is the feed.
      refetchOnWindowFocus: false,
    },
  },
});

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <DatabaseProvider>
              <OfflineProvider>
                <StatusBar style="light" />
                <Stack
                  screenOptions={{
                    headerStyle: { backgroundColor: colors.background },
                    headerTintColor: colors.foreground,
                    headerTitleStyle: { fontWeight: '700' },
                    contentStyle: { backgroundColor: colors.background },
                  }}
                >
                  <Stack.Screen name="index" options={{ headerShown: false }} />
                  <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                  <Stack.Screen name="auth" options={{ title: 'Entrar' }} />
                  <Stack.Screen name="onboarding" options={{ title: 'Começar' }} />
                  <Stack.Screen name="search" options={{ title: 'Pesquisar' }} />
                  <Stack.Screen name="compose" options={{ title: 'Criar post' }} />
                  <Stack.Screen name="post/[id]" options={{ title: 'Publicação' }} />
                  <Stack.Screen name="conversation/[id]" options={{ title: 'Conversa' }} />
                  <Stack.Screen name="cases" options={{ title: 'Os meus casos' }} />
                  <Stack.Screen name="cases/[id]" options={{ title: 'Caso' }} />
                  <Stack.Screen name="jobs" options={{ title: 'Empregos' }} />
                  <Stack.Screen name="jobs/[id]" options={{ title: 'Vaga' }} />
                  <Stack.Screen name="housing" options={{ title: 'Alojamento' }} />
                  <Stack.Screen name="notifications" options={{ title: 'Notificações' }} />
                  <Stack.Screen name="settings" options={{ title: 'Definições' }} />
                  <Stack.Screen name="edit-profile" options={{ title: 'Editar perfil' }} />
                </Stack>
              </OfflineProvider>
            </DatabaseProvider>
          </AuthProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo } from 'react';
import { Snap4IdResume } from '@snap4id-sdk/app-embed';
import { ClientProvider } from '../client-context';
import { ConfigErrorScreen } from '../config-error-screen';
import { loadSettings } from '../settings';
import { getClient, startOnce } from '../snap4id';

export default function RootLayout() {
  const loaded = useMemo(() => loadSettings(), []);
  if (!loaded.ok) return <ConfigErrorScreen problems={loaded.problems} />;
  return <App settings={loaded.settings} />;
}

function App({ settings }: { settings: Parameters<typeof getClient>[0] }) {
  const client = getClient(settings);
  // Recovery on every start: store listeners, purchases that were not unlocked yet, jobs paid but not delivered.
  useEffect(() => startOnce(client), [client]);
  return (
    <ClientProvider value={client}>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerTransparent: false, headerStyle: { backgroundColor: '#fff' } }}>
        <Stack.Screen name="index" options={{ title: 'Photos' }} />
        <Stack.Screen name="flow" options={{ title: 'Get your photo' }} />
        <Stack.Screen name="photo/[jobId]" options={{ title: 'Photo' }} />
      </Stack>
      {/* Reopens jobs that recovery queued (paid but not delivered) in hidden WebViews. Mount once, near the root. */}
      <Snap4IdResume client={client} />
    </ClientProvider>
  );
}

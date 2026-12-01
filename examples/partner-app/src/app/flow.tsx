import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Snap4IdFlow } from '@snap4id-sdk/app-embed';
import { useClient } from '../client-context';
import { errors } from '../errors';

/**
 * The Snap4ID page. A new photo by default; `/flow?jobId=…` reopens a job. The page closes itself when it is done
 * (`onClose` reason `page`); the finished files arrive in `onCompleted` (`src/snap4id.ts`) while the page is open.
 */
export default function FlowScreen() {
  const router = useRouter();
  const client = useClient();
  const { jobId } = useLocalSearchParams<{ jobId?: string }>();
  const [title, setTitle] = useState<string | undefined>();
  // A new flow: banners of earlier flows no longer apply (the page shows its own errors).
  useEffect(() => errors.flowOpened(), []);

  return (
    <>
      <Stack.Screen options={{ title: title ?? 'Get your photo' }} />
      <Snap4IdFlow
        client={client}
        {...(jobId ? { jobId } : {})}
        // Add `consent={{ statistics: statisticsConsent }}` once your app asks: analytics stay off without it.
        testID="snap4id-flow"
        style={{ flex: 1 }}
        onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        onStateChange={(state) => setTitle(state.title)}
      />
    </>
  );
}

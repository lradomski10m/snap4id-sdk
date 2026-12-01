import { createContext, useContext } from 'react';
import type { Snap4IdClient } from '@snap4id-sdk/app-embed';

const ClientContext = createContext<Snap4IdClient | null>(null);

export const ClientProvider = ClientContext.Provider;

export function useClient(): Snap4IdClient {
  const client = useContext(ClientContext);
  if (!client) throw new Error('useClient outside <ClientProvider>');
  return client;
}

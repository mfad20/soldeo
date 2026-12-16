import type { ReactNode } from 'react';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SessionProvider } from '@/modules/auth';
import { toAppError } from '@/lib/errors';

const NO_RETRY_PATTERN = /^SOLDEO_(NOT_AUTHENTICATED|FORBIDDEN|[A-Z]+_NOT_FOUND|[A-Z]+_FORBIDDEN)$/;

export const queryClient = new QueryClient({
  queryCache: new QueryCache(),
  mutationCache: new MutationCache(),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      retry: (count, error) => count < 2 && !NO_RETRY_PATTERN.test(toAppError(error).code ?? ''),
    },
    // Jamais de nouvel essai automatique d'une écriture : la clé d'idempotence protège, mais l'utilisateur décide.
    mutations: { retry: false },
  },
});

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}

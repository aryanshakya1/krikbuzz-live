import { createContext, useContext, type ReactNode } from 'react';
import { useMatchStream, type UseMatchStreamResult } from '../hooks/useMatchStream';

const MatchStreamContext = createContext<UseMatchStreamResult | null>(null);

export function MatchStreamProvider({
  matchId = 'demo',
  children,
}: {
  matchId?: string;
  children: ReactNode;
}) {
  const stream = useMatchStream(matchId);
  return <MatchStreamContext.Provider value={stream}>{children}</MatchStreamContext.Provider>;
}

export function useSharedMatchStream(): UseMatchStreamResult {
  const ctx = useContext(MatchStreamContext);
  if (!ctx) {
    throw new Error('useSharedMatchStream must be used inside MatchStreamProvider');
  }
  return ctx;
}

export function useOptionalMatchStream(): UseMatchStreamResult | null {
  return useContext(MatchStreamContext);
}

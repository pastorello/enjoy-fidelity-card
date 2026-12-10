import { createContext, use } from 'react';
import type { ReactNode } from 'react';
import type { SalesService } from './types';

const SalesServiceContext = createContext<SalesService | null>(null);

/** Supplies the SalesService: `main.tsx` passes the Supabase implementation, `renderApp` the fake. */
export function SalesServiceProvider({
  service,
  children,
}: {
  service: SalesService;
  children: ReactNode;
}) {
  return <SalesServiceContext value={service}>{children}</SalesServiceContext>;
}

export function useSalesService(): SalesService {
  const service = use(SalesServiceContext);
  if (!service) throw new Error('useSalesService must be used inside <SalesServiceProvider>');
  return service;
}

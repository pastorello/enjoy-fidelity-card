import { createContext, use, useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CashService } from './types';

const CashServiceContext = createContext<CashService | null>(null);

/** Supplies the CashService: `main.tsx` passes the Supabase implementation, `renderApp` the fake. */
export function CashServiceProvider({
  service,
  children,
}: {
  service: CashService;
  children: ReactNode;
}) {
  return <CashServiceContext value={service}>{children}</CashServiceContext>;
}

export function useCashService(): CashService {
  const service = use(CashServiceContext);
  if (!service) throw new Error('useCashService must be used inside <CashServiceProvider>');
  return service;
}

export type LoadState<T> =
  { status: 'loading' } | { status: 'done'; value: T } | { status: 'error'; error: unknown };

/** The state, `reload` to ask again, `apply` to show at once what a write answered. */
export type Load<T> = LoadState<T> & { reload: () => void; apply: (value: T) => void };

/**
 * Loads `fetch()` when the screen opens (screens are keyed by their day or month). A newer
 * load or an `apply` supersedes the answers still on their way; a failed reload keeps what is shown.
 */
export function useLoad<T>(fetch: () => Promise<T>): Load<T> {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });
  const latest = useRef(0);

  const load = useCallback(() => {
    latest.current += 1;
    const request = latest.current;
    fetch().then(
      (value) => {
        if (latest.current === request) setState({ status: 'done', value });
      },
      (error: unknown) => {
        if (latest.current !== request) return;
        setState((shown) => (shown.status === 'done' ? shown : { status: 'error', error }));
      },
    );
  }, [fetch]);

  useEffect(() => {
    load();
    return () => {
      latest.current += 1;
    };
  }, [load]);

  const reload = useCallback(() => {
    setState((shown) => (shown.status === 'error' ? { status: 'loading' } : shown));
    load();
  }, [load]);

  const apply = useCallback((value: T) => {
    latest.current += 1;
    setState({ status: 'done', value });
  }, []);

  return { ...state, reload, apply };
}

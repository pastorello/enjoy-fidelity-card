// Shared pieces of the cash closing writes: the operation id kept while an outcome is uncertain, and
// the words of every refusal (SPEC-cash-closing point 3).

import { useCallback, useRef } from 'react';
import type { CashWriteError } from './types';

/** No answer, or an answer the app does not understand: the same id is sent again on retry. */
export function isRetryable(error: CashWriteError): boolean {
  return error === 'network' || error === 'unknown';
}

const ERROR_TEXT: Record<CashWriteError, string> = {
  forbidden: 'Il tuo account non può usare la chiusura cassa.',
  invalid: 'Controlla i valori e riprova.',
  'name-taken': 'Esiste già una voce con questo nome.',
  'not-found': 'Non trovata: forse qualcuno l’ha appena cambiata. Riprova.',
  'future-day': 'Si può registrare la chiusura al massimo fino a domani.',
  'entity-unavailable': 'Questa voce è stata disattivata: scegline un’altra.',
  'expense-removed': 'Questa spesa è già stata tolta.',
  conflict: 'Operazione non riuscita: riprova.',
  network: 'Nessuna risposta: controlla la connessione e tocca di nuovo Salva.',
  unknown: 'Qualcosa non è andato: tocca di nuovo Salva.',
};

export function cashErrorText(error: CashWriteError): string {
  return ERROR_TEXT[error];
}

/**
 * The operation id of the form on show: born at the first save, kept while the outcome is uncertain
 * (so the server recognises a resend), dropped after a success, a definitive refusal or a new form.
 */
export function usePendingOperation() {
  const pending = useRef<string | null>(null);
  const take = useCallback(() => {
    pending.current ??= crypto.randomUUID();
    return pending.current;
  }, []);
  const settle = useCallback((error: CashWriteError | null) => {
    if (error === null || !isRetryable(error)) pending.current = null;
  }, []);
  const reset = useCallback(() => {
    pending.current = null;
  }, []);
  return { take, settle, reset };
}

# Implementation Plan: cash-closing

Source spec: [SPEC-cash-closing.md](../../docs/specs/SPEC-cash-closing.md) (approvata dal titolare il
2026-12-09; le formule si ricontrollano all'incontro di persona).

## Overview

Chi lavora al bar registra dal telefono la chiusura del giorno: Fondo, Corrispettivi, Carte e le uscite in
contanti (fornitori, persone del bar, Altro con descrizione). L'app calcola Totale uscite, Totale positivo ed
Entrate B, conserva lo storico delle modifiche e produce il riepilogo e il CSV del mese con le colonne del
foglio "Corrispettivi". Tutti gli operatori attivi (e il cassiere del tablet) hanno gli stessi permessi.

## Architecture Decisions

- **Una migrazione `*_cash_closing.sql`** con quattro tabelle (`app.cash_entities`, `app.cash_days`,
  `app.cash_expenses`, `app.cash_audit`) e una tabella delle operazioni applicate (`app.cash_operations`,
  idempotenza). Lettura con RLS per gli operatori attivi; nessun grant di scrittura: si scrive solo con RPC
  `security definer`, `set search_path = ''`, prima riga `private.is_active_operator()` (mai `is_admin()`:
  stessi permessi per tutti, decisione del titolare).
- **Valori del giorno uno alla volta** (`app.set_cash_day_value(op, day, field, cents)`): due persone che
  cambiano campi diversi non si sovrascrivono, e ogni cambio scrive una riga di storico. Un valore mai
  inserito è `null` ("da inserire"); nei totali vale 0.
- **Uscite** con `add_cash_expense`, `update_cash_expense` (importo e, per Altro, descrizione),
  `remove_cash_expense` (solo `removed_at/by`, mai `delete`). Ogni RPC porta un `operation_id` generato
  dall'app; un reinvio non registra due volte (`cash_operations`), un id riusato per un'altra operazione →
  `EK004`.
- **Nessuna data futura** (Open Question 5, default "no"): giorno successivo a oggi in Europe/Rome → `EK001`.
- **Letture in jsonb**: `app.get_cash_day(day)` (valori, uscite con nome della voce, Totale positivo del
  giorno prima, storico con nome dell'operatore) e `app.get_cash_month(month)` (giorni del mese + il giorno
  prima del primo, uscite attive, voci). I totali si calcolano in funzioni pure del client
  (`cashTotals.ts`), le stesse per pagina, riepilogo ed export.
- **Voci**: `create_cash_entity` idempotente sull'id generato dall'app (come `create_reward`),
  `rename_cash_entity`, `set_cash_entity_active`. Nome unico senza maiuscole (`23505` su
  `cash_entities_name_key`). Ordine delle colonne dell'export: fornitori poi persone, in ordine di
  inserimento (il titolare inserisce le voci reali in produzione nell'ordine del foglio).
- **CSV** con `csv.ts` di `export` (BOM, `;`, CRLF, difesa dalle formule sui testi liberi) e
  `centsToEuroCell`; una riga per giorno con almeno un dato. Voci disattivate incluse solo se hanno uscite nel
  mese. Più righe Altro nello stesso giorno: importi sommati, descrizioni unite con " / ".
- **Seed con nomi finti** (il repo è pubblico): i nomi reali del foglio si inseriscono in produzione dalla
  schermata "Fornitori e persone".
- **Navigazione**: icona "Chiusura cassa" nell'intestazione della home e riga "Chiusura cassa" nelle
  Impostazioni (sezione CASSA, per tutti); "Fornitori e persone" in GESTIONE, che ora si vede anche dagli
  operatori (con la sola riga delle voci).

## Task List

1. Spec, mappa, piano (questo file).
2. Migrazione + pgTAP (`supabase/tests/cash_closing.test.sql`) + test di accesso esistenti aggiornati.
3. Logica pura: `cashTotals.ts`, `cashCsv.ts`, date di Roma (`cashDates.ts`) + unit test.
4. Servizio Supabase + fake in memoria + provider + guardia del confine.
5. Pagine: `/cassa-giorno/:data`, `/cassa-mese/:mese`, `/impostazioni/voci-cassa` + test di componente.
6. Integrazione (`tests/integration/cash-closing.test.ts`) ed E2E (`e2e/cash-closing.spec.ts`).
7. Quality bar completa, documentazione (STATUS, MAP, RUNBOOK), PR verso `main`.

## Rilascio (non in questo piano)

`npx supabase db push` su staging e produzione e inserimento delle voci reali in produzione li fa il
titolare (o una sessione autorizzata) dopo il merge.

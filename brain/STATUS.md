# STATUS — Stato attuale

> Stato istantaneo, sovrascrivibile. Limite indicativo: ~80 righe / ~6.000 caratteri.
> Prima di sovrascrivere, spostare ciò che vale in `MAP.md` o `DECISIONS.md`.

---

## Cosa stiamo facendo

Spec-driven development: capability map e `docs/specs/SPEC-platform.md` approvate (2026-11-16). Piano `platform`
approvato; task 1-11 fatti e in `main` (PR #7, 2026-11-17; rami vecchi eliminati). Manca il
Checkpoint C: scelta dell'hosting, account Supabase, anteprima, Lighthouse e prova su Android. Poi la spec
del modulo `identity`.

## Come verificarlo

- `npm run typecheck && npm run lint && npm test && npm run build`; `npm run db:start && npm run db:test`.
- `git log --oneline` e `git status -sb` per lo stato del repo.

## Prossimi passi

1. **Checkpoint C di `platform`**: app pubblicata su https://enjoy-fidelity-card.vercel.app (2026-11-17);
   Lighthouse mobile: Accessibilità 100, Best Practices 100, Prestazioni 71 (JS iniziale, da migliorare
   più avanti). Mancano: scelta del piano di hosting (Hobby vieta l'uso commerciale), account Supabase
   (`docs/setup-accounts.md`) con `db push` su staging e verifica dell'event trigger, installazione su
   Android.
2. **Sviluppo autonomo** (richiesta dell'utente 2026-11-17): `identity` V1 completo (PR #13, CI verde,
   migrazioni applicate allo staging). Specifiche di tutti i moduli in repo (`SPEC-*.md`, `docs/specs/`),
   approvate per delega con i default. Rami in catena, ognuno con PR verso `main` (unire in ordine):
   `feat/identity` → `feat/identity-password` → un ramo per modulo nell'ordine di `CAPABILITY-MAP.md`.
   **`identity-password` completo** su `feat/identity-password` (2026-11-17): password dimenticata e cambio
   password via email, controlli tutti verdi in locale (Mailpit incluso), PR verso `main` da unire dopo
   #13. Resta la procedura remota del titolare (`docs/setup-accounts.md` §6). **`settings` completo** su
   `feat/settings` (2026-11-18): riga unica `app.settings`, `app.update_settings` solo admin,
   `private.acting_operator_id()` e `reportNotEnabled()` condivisi, sezioni PUNTI / PUNTI E CONTROLLI di
   `/impostazioni`, progetto E2E `phone-settings`; 8 criteri di successo verificati
   (`tasks/settings/plan.md`), controlli tutti verdi in locale. Migrazione da applicare allo staging con
   `db push` insieme alle altre. **`customers` completo** su `feat/customers` (2026-11-18, PR verso `main` da
   unire dopo #15): tabella `app.customers` con nome unico senza accenti, RPC idempotenti, ricerca per nome
   o telefono, home "Cerca cliente", Nuovo/scheda/Modifica cliente, cancellazione dei dati solo admin;
   8 criteri di successo verificati test per test (`tasks/customers/plan.md`), quality bar completa verde
   in locale. Migrazione `*_customers.sql` da applicare allo staging con `db push`. Il ramo contiene anche
   modifiche trasversali (Enjoy Display, `src/lib/serverFault.ts`, allineamento ai wireframe finali).
   **`rewards` completo** su `feat/rewards` (2026-11-18, PR verso `main` da unire dopo #16 e #17): catalogo
   `app.rewards` con nome unico senza distinzione di maiuscole, RPC solo admin (`create_reward` idempotente,
   `update_reward`, `set_reward_active`), nessuna cancellazione; GESTIONE → "Catalogo premi" in
   `/impostazioni/premi` con Nuovo premio / Modifica premio; 9 criteri di successo verificati test per test
   (`tasks/rewards/plan.md`), quality bar completa verde in locale. Migrazioni `*_rewards*.sql` (3) da
   applicare allo staging con `db push`. **`card-input` completo** su `feat/card-input` (2026-11-18,
   ramo da `feat/rewards`, PR #19 verso `main` da unire dopo #18): servizio di lettura unico (Web NFC +
   lettore USB), `normalizeUid`, scrittura del link con verifica, `CardReadPanel` nella home, card finta solo
   con `VITE_E2E=1` e `check:bundle` in CI e su Vercel, guardia del confine; nessuna migrazione; 10 criteri di
   successo verificati test per test (`scripts/cardInputCriteria.test.ts`), quality bar completa e build verdi
   in locale. Resta la **prova manuale su Android** con l'utente (RUNBOOK, "Prova manuale della lettura
   card": criteri 2, 3 e 10, in parte solo dopo `cards`). **`cards` completo** su `feat/cards`
   (2026-11-18, ramo da `feat/card-input`, PR #20 verso `main` da unire dopo #18 e #19): `app.cards` con una
   card attiva per cliente, RPC idempotenti (associa, sostituisci, disattiva, Nuovo cliente con card),
   card letta in home → Registra spesa o Nuovo cliente con la card, link ai punti con token casuale (solo
   l'impronta sul server, mai l'uid) scritto e verificato sulla card, pagina pubblica `/s/:token` con il
   solo saldo (`public.card_points`, unica funzione eseguibile da `anon`), guardia del confine
   (`scripts/cardsBoundary.test.ts`); 15 criteri di successo verificati test per test
   (`scripts/cardsCriteria.test.ts`), quality bar completa, build e `check:bundle` verdi in locale.
   Migrazione `*_cards.sql` da applicare allo staging con `db push`. Prima del lancio:
   `VITE_CARD_LINK_ORIGIN` su Vercel Production e prova manuale dei criteri 10 e 14 (RUNBOOK, "Prova
   manuale del link ai punti"). **`ledger` completo** su `feat/ledger`
   (2026-11-18, ramo da `feat/cards`, PR #21 verso `main` da unire dopo #18, #19 e #20): `app.movements`
   immutabile, RPC idempotenti con saldo sotto lock (concorrenza reale provata in
   `tests/integration/ledger-concurrency.test.ts`), Registra spesa con tastierino a centesimi, Riscatta
   premio / Premio libero, annullo dell'operatore entro 10 s e dell'admin dallo storico Movimenti, saldo
   reale in ricerca, scheda, Serviti oggi e `card_points`; 10 criteri verificati test per test
   (`scripts/ledgerCriteria.test.ts`), quality bar completa, build e `check:bundle` verdi. Migrazione
   `*_ledger.sql` da applicare allo staging con `db push`; prova manuale alla cassa con l'utente (criteri 3
   e 8, RUNBOOK, "Prova manuale alla cassa"). **`export` completo** su `feat/export` (2026-11-18,
   ramo da `feat/ledger`, PR #22 verso `main` con CI verde, da unire dopo #21; task 1-15 fatti, 10 criteri
   verificati test per test in `scripts/exportCriteria.test.ts`, quality bar completa, build e
   `check:bundle` verdi):
   RPC di sola lettura solo admin `app.export_customers` / `app.export_movements` a pagine da 1000, dati
   degli anonimizzati azzerati nella funzione SQL, CSV per Excel in italiano generato nel client (BOM, `;`,
   virgola decimale, date Europe/Rome, difesa dalle formule), sezione ESPORTA DATI in fondo a
   `/impostazioni` con "Clienti CSV" e "Movimenti CSV". Migrazione `*_export.sql` da applicare allo staging
   con `db push`; prova manuale sul telefono con l'utente (criterio 10, RUNBOOK, "Prova manuale
   dell'esportazione"). **`tablet-kiosk` completo** su `feat/tablet-kiosk` (2026-11-19, PR #23 verso `main`): task 1-27 fatti, criteri 1-8 verificati test per test (`scripts/kioskCriteria.test.ts`, `tasks/tablet-kiosk/plan.md`), layout 1280×800 di tutte le schermate Tablet-* misurati in E2E (`e2e/tablet-layout.spec.ts`). Migrazioni `*_tablet_kiosk.sql` e `*_tablet_kiosk_pin_lock_order.sql` da applicare allo staging con `db push`; prova sul tablet vero col lettore USB con l'utente. **`operators` completo** su `feat/operators` (2026-11-22, richiesta dell'utente: un admin crea altri admin dall'app; PR verso `main`): schermata `/impostazioni/operatori` (elenco, invito con nome/email/ruolo, cambio di ruolo, Disattiva/Riattiva, Reinvia/Annulla invito), Edge Function `operator-invites` (unica con la chiave segreta, controlli admin nelle RPC `*_begin` col token del chiamante), `/imposta-password` per l'invito, layout tablet; task 1-26 fatti, criteri 1-12 verificati test per test (`scripts/operatorsCriteria.test.ts`, `tasks/operators/plan.md`), chiave segreta cercata in `src/`, nei file tracciati e in `dist/` (`check:bundle`). Il 2026-11-23 il titolare ha risposto alle Open Questions 7 e 11 (`brain/DECISIONS.md`): link d'invito e di recupero di 24 ore (`otp_expiry` 86400) e amministratori dal tablet solo col PIN del cassiere ripetuto (migrazione `*_operators_admin_pin_from_device.sql`, passo del PIN sul tablet), implementati su `feat/operators`. Restano all'orchestratore: `db push` delle migrazioni `*_operators*.sql`, deploy della funzione, Auth "Email OTP Expiration" = 86400 su staging e produzione e prova reale sullo staging (criterio 12). Quality bar completa, build e `check:bundle` verdi in locale il 2026-11-23 (PR #24 verso `main`, nessun ramo in catena). PR #24 unita in `main` il 2026-11-23. **`customers-v2` completo** su `feat/customers-v2` (2026-11-23, richiesta del titolare dello stesso giorno, PR #25 verso `main`, riallineata a `main` dopo l'unione della #24): telefono del cliente tolto ovunque, email facoltativa e unica (minuscola), elenco CLIENTI in home a scorrimento infinito (`app.list_customers`, ordine per ultima attività), premi attivi sulla pagina pubblica (`public.card_rewards`), «Card non attiva» con Riattiva e Riformatta solo per gli amministratori (`/card/:cardId`, `reactivate_card`, `release_card`); task 1-37 fatti, criteri 1-13 verificati test per test (`scripts/customersV2Criteria.test.ts`, `tasks/customers-v2/plan.md`). Open Questions 2 e 17 confermate dal titolare il 2026-11-23 (un solo elenco CLIENTI; i telefoni già salvati si cancellano). Quattro migrazioni `*_customers_v2_*.sql`, `*_cards_v2_release.sql`, `*_card_rewards_public.sql` da applicare con `db push` dopo il merge (RUNBOOK, note di rilascio).
3. **`cash-closing` (Chiusura cassa) unito in `main`** (2026-12-09, PR #27, richiesta del titolare
   dello stesso giorno: spec approvata, solo app con export Excel al posto del foglio Google).
   Migrazione `*_cash_closing.sql` (4 tabelle + `app.cash_operations`, RPC idempotenti, stessi
   permessi per tutti, niente giorni futuri, storico in `app.cash_audit`), pagina del giorno
   `/cassa-giorno/:data`, riepilogo `/cassa-mese/:mese` con CSV del mese nelle colonne del foglio,
   `/impostazioni/voci-cassa` (GESTIONE ora visibile anche agli operatori), icona "Chiusura cassa" in home.
   `db push` di `*_cash_closing.sql` fatto il 2026-12-09 col via del titolare, prima su staging (riattivato
   dal titolare: era in pausa) poi su produzione; controllo in sola lettura (5 tabelle, 9 RPC, nessun
   grant ad anon, tabelle vuote). **Da fare**: inserimento dei fornitori e delle persone reali in
   produzione dalla schermata "Fornitori e persone" (mai nel repo). Da decidere all'incontro col titolare
   (PR #27): Entrate B il primo del mese (foglio vuoto, app col mese prima), Altro sempre nel Totale
   negativo, eventuale blocco dei totali del mese del foglio (Cassa, Cassa B, Uscite/Fatture/Entrate).
   Prima: **nessun modulo** dopo `customers-v2`. `customers-v2` è l'ultimo dell'ordine di `CAPABILITY-MAP.md`
   (quality bar completa, build e `check:bundle` verdi in locale il 2026-11-23 con
   `npx supabase functions serve` attivo; CI verde su PR #25). Restano il **checkpoint di lancio** (privacy,
   amministratori in produzione, 50 card provate), il `vacuum full` di `app.customers` su staging e produzione (#25 unita e rilasciata il 2026-11-24).
4. Ancora aperto: monitoraggio errori prima del lancio.

## Bloccanti / da confermare

- **Servizio di invio email** (da `info@enjoygaeta.it`): chiedere all'utente quale provider SMTP usa, da
  citare nell'informativa privacy.
- **Testo dell'informativa e del consenso privacy**: da far verificare al consulente del bar (blocca il
  lancio, non lo sviluppo).
- **Lettore NFC USB**: da scegliere e acquistare (blocca la fase tablet); verificare il formato dell'uid.
- **Amministratori iniziali** (nomi/email): servono al primo deploy.
- **Account Supabase creati** (2026-11-17): staging `kpizaczyrlyywuidqitn` (usato da `.env` locale e dalle
  anteprime), prod `mxylhfwvwwspepzevccf` (solo Vercel Production). Variabili Vercel `VITE_SUPABASE_*`: Production = prod,
  Preview/Development = staging (2026-11-17). Manca `db push`. Rimosse le 16 variabili aggiunte
  dall'integrazione Supabase di Vercel (chiavi segrete incluse); l'integrazione resta da disinstallare.
- **Vercel Hobby vieta l'uso commerciale**: decidere tra Vercel Pro o un altro hosting prima del deploy.

## Modifiche non pubblicate

- In `main` (2026-11-19): PR #13-#22 (da `identity` a `export`). Fuori da `main`: `feat/tablet-kiosk`
  (PR #23 pronta). Le migrazioni restano da applicare allo staging con `db push`.
- `feat/operators` (PR #24) unita in `main` il 2026-11-23. Fuori da `main`: `feat/customers-v2` (PR #25,
  riallineata a `main` con un merge).

## Ultima sessione

- Repo creato (pubblico) e skill installate: Addy Osmani, Impeccable, webapp-testing, project-brain.
- CLAUDE.md riscritto in base a specifiche e wireframe.
- `interview-me` completata: perimetro = tutte e tre le fasi; decisioni in `DECISIONS.md`.
- `brain/` creato e compilato.

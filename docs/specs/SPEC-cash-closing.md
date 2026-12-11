# Spec: cash-closing (Chiusura cassa) — V1

Status: **approvata dal titolare** (2026-12-09); le formule si ricontrollano con il titolare all'incontro

Modulo: `cash-closing` · Dipende da: `identity`, `settings` · Fonte: foglio "Corrispettivi" (una scheda per
mese, una riga per giorno) e le indicazioni del titolare nel thread del 2026-12-09.

## Objective

Chi lavora al bar registra dal telefono, nell'app Enjoy Card e con il proprio login, la chiusura del giorno:
Fondo di apertura, Corrispettivi, Carte (totale POS) e tutte le uscite dalla cassa, cioè i pagamenti ai fornitori e i
prelievi delle persone del bar. Il lavoro oggi fatto a mano nel foglio Google si fa in meno di un minuto,
senza aprire fogli.

**Utenti**: tutti gli operatori attivi, amministratori e camerieri, con gli **stessi permessi** (decisione
del titolare del 2026-12-09: "tutti sono responsabili"). Il tablet della cassa ha gli stessi permessi, con
il cassiere di turno.

**Successo**: alle 23:30 un cameriere apre l'app e tocca "Chiusura cassa". La pagina si apre sulla data di
oggi; il cameriere inserisce Corrispettivi 443,10, Carte 244,80, Fondo 1.940,00, poi "+ Spesa": De Conca 7,00,
Quiris 44,00. Tocca Salva e vede il riepilogo con Totale uscite 51,00 e Totale positivo 2.087,30. L'indomani
qualcuno corregge Quiris a 40,00 e lo storico mostra chi l'ha cambiato e quando.

## Cosa include

1. **Voce "Chiusura cassa"** nel menu dell'app, per tutti i ruoli.
2. **Pagina del giorno** `/cassa-giorno/:data` (predefinita: oggi, data di calendario Europe/Rome; frecce
   per il giorno prima e dopo e un selettore di data; si apre e si scrive fino a **domani**, così la sera,
   alla chiusura, si imposta già il Fondo della mattina dopo):
   - **Valori del giorno**: Fondo (il contante trovato in cassa all'apertura, la mattina), Corrispettivi
     (il totale del giorno che esce dalla chiusura del registratore di cassa), Carte (totale dei POS), con lo stesso tastierino a centesimi delle spese
     (1-2-5-0 = 12,50 €);
   - **Uscite** (spese pagate con il contante della cassa): elenco di righe "voce + importo"; "+ Spesa" apre una tendina con due gruppi, **Fornitori** e
     **Persone del bar**, più **Altro** per le spese occasionali (un fornitore non in elenco, un acquisto in un negozio qualsiasi), che chiede anche una descrizione, come le colonne Y e Z del foglio.
     In fondo alla tendina, **"+ Nuovo fornitore o persona"** chiede tipo e nome e, con un solo Salva, crea la
     voce e registra la spesa (aggiunta del 2026-12-10 dopo i test: nessuno pensava di passare da Impostazioni).
     Se non c'è ancora nessuna voce, la tendina lo dice e indica questa scelta;
     Più righe della stessa voce nello stesso giorno sono ammesse e vengono sommate nei totali;
   - **Totali calcolati** (non si inseriscono): Totale uscite = somma delle uscite; Totale positivo =
     Fondo + Corrispettivi − Carte − Totale uscite (colonna AC del foglio: il contante che dovrebbe esserci in
     cassa a fine giornata); **Entrate B** = Fondo di oggi − Totale positivo del giorno prima (colonna B:
     le entrate straordinarie, cioè la differenza tra il contante trovato la mattina e quello atteso la sera
     prima). Vuota se il giorno prima non ha una chiusura.
3. **Una chiusura per giorno**: se esiste già, la pagina la apre in modifica. Ogni salvataggio porta un
   identificativo generato dall'app (idempotenza, come `ledger`): doppio tocco o reinvio non duplicano.
4. **Correzioni dall'app**: ogni valore si può modificare e ogni riga di uscita si può togliere. Si
   conserva lo storico delle modifiche (chi, quando, valore prima e dopo), visibile in fondo alla pagina del
   giorno. Nessuna cancellazione fisica.
5. **Voci di uscita** in Impostazioni → GESTIONE → "Fornitori e persone" (si possono anche creare da
   "+ Spesa", punto 2): elenco con tipo (fornitore o persona), Aggiungi, Rinomina, Disattiva/Riattiva (una voce disattivata non compare più nella tendina ma
   resta nello storico). Nome unico senza distinzione di maiuscole. Tutti gli operatori possono gestirle.
   Elenco iniziale (dal foglio): fornitori De Conca, Vedal, DA.PE., L'Orto Sotto Casa, ReIce, Ora è Fresco,
   Quiris, Tre Marie, Bruno, San Carlo, Procacci, Snack Idea, Pizzeria 2000, Latte Sano, Perfetti, Algida;
   persone Brivido, Ciccio, Davide, Roberto, Gaia. I nomi reali si inseriscono **nel database di
   produzione**, non nel repo (che è pubblico): il seed usa nomi finti.
6. **Riepilogo del mese**: elenco dei giorni con Corrispettivi, Carte, Totale uscite e Totale positivo e i
   totali del mese.
7. **Esportazione del mese**: CSV per Excel in italiano con le stesse colonne del foglio di oggi (una
   colonna per voce, una riga per giorno), con la stessa tecnica di `export`. Il foglio Google non si usa
   più: l'app è l'unico archivio (decisione del titolare del 2026-12-09).

## Dati (bozza)

- `app.cash_entities` (id, kind `supplier|person`, name, active, created_at/by).
- `app.cash_days` (day `date` unico, corrispettivi_cents, card_cents, fund_cents,
  updated_at/by).
- `app.cash_expenses` (id, day, entity_id oppure `other_label`, amount_cents, created_at/by, removed_at/by).
- `app.cash_audit` (id, day, operator, at, field, before, after), scritto solo dalle RPC.
- Importi in centesimi interi; RLS: solo operatori autenticati attivi, scritture solo tramite RPC.

## Fuori ambito

- Collegamento al registratore di cassa.
- Scrittura sul foglio Google (sostituito dall'app e dall'export).
- Calcoli fiscali o invio dei corrispettivi all'Agenzia delle Entrate.
- Ruoli diversi per la chiusura (tutti uguali per decisione del titolare).

## Domande aperte

1. ~~Foglio Google~~: deciso il 2026-12-09, solo app con l'export del mese.
2. ~~Entrate B e Fondo~~: chiarito il 2026-12-09. Il Fondo è il contante all'apertura, inserito a mano;
   Entrate B la calcola l'app con la formula del foglio (da confermare all'incontro con il titolare).
3. Da rivedere insieme al titolare all'incontro di persona: le formule del foglio, una per una.
4. ~~Dati passati~~: deciso il 2026-12-09, nessuna importazione; si parte da zero.
5. ~~Giorno futuro~~: deciso il 2026-12-11, si può scrivere al massimo **domani** (il Fondo dell'apertura
   si imposta la sera prima); dopodomani e oltre no (EK001). I giorni passati sì.

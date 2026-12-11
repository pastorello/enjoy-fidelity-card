# Spec: sales (Vendite) — V1

Status: **approvata** (2026-12-10), richiesta del titolare nel thread del 2026-12-10; la scelta dei grafici
è stata lasciata a noi.

Modulo: `sales` · Dipende da: `identity`, `cash-closing` (date del bar) · Fonte: il file "Statistiche
Vendite" che la cassa del bar esporta per un giorno (nome `statistiche_<numero>.xls`, in realtà un .xlsx).

## Objective

Chi lavora al bar carica dal telefono il file delle vendite del giorno esportato dalla cassa; l'app lo
legge, lo salva una volta sola per giorno e lo mostra in una dashboard con i grafici utili a capire come è
andata la giornata, la settimana, il mese e l'anno.

**Utenti**: solo gli **amministratori** (decisione del titolare del 2026-12-10). Un operatore che apre le pagine a mano vede «Solo per gli amministratori»; il server rifiuta comunque (`42501`).

**Successo**: la sera il titolare esporta le statistiche dalla cassa, apre Impostazioni → VENDITE → "Carica
file della cassa", sceglie il file e vede «Caricato: mercoledì 25 novembre 2026, 309,72 €, 87 scontrini».
Ricaricando lo stesso file per sbaglio non succede nulla. Apre la dashboard e vede incasso, scontrini,
scontrino medio e quota pagata con carta, confrontati con lo stesso giorno della settimana prima, i reparti,
i prodotti più venduti e gli ultimi 14 giorni.

## Cosa contiene il file (25 novembre 2026)

Un solo foglio: titolo con la data ("Statistiche Vendite - 25 novembre 2026 (Escluso Cestino)"),
Riepilogo (Vendite Totali, Numero Ordini, Media Ordine), Statistiche per Reparto e per Gruppo di reparti
(vendite, N° prodotti, N° ordini), Statistiche Pagamenti (ELETTRONICO, TOTALE CONTANTI e righe di dettaglio
dei contanti), tipo vendita (Banco, …: ordini e incasso), elenco dei prodotti (quantità e ricavo). Gli importi
sono testi "€1.234,56". **Non ci sono orari**: niente grafici per fascia oraria. Alcuni nomi di prodotto
sono su due righe nella stessa cella (es. "DECAFFEINATO⏎CAFFE’"): si salvano come sono e si mostrano su una
riga ("DECAFFEINATO / CAFFE’"). Il titolare ha chiarito (2026-12-10) che è **una sola voce** della cassa che
conta tutti i caffè, decaffeinati e no.

## Cosa include

1. **Accesso** (solo amministratori): dal 2026-12-11 dalla pagina **Statistiche**
   ([SPEC-statistics.md](SPEC-statistics.md)): icona in home e Impostazioni → **STATISTICHE**, con "Carica
   file della cassa" (`/statistiche/carica`).
2. **Caricamento** `/statistiche/carica`: si scelgono uno o più file (.xls/.xlsx); l'app li legge sul telefono
   (lettore .xlsx interno, senza librerie esterne) e li salva uno alla volta:
   - giorno nuovo → «Caricato»;
   - stesso file (stesso contenuto) di un giorno già salvato → «Già caricato, identico»: nulla cambia;
   - file diverso per un giorno già salvato → avviso e pulsante «Sostituisci con questo file» (es. un file
     esportato a metà giornata e poi quello di chiusura);
   - file non riconosciuto, di più giorni o di un giorno futuro → messaggio chiaro, nulla salvato.
   Sotto: i giorni mancanti negli ultimi 30 e gli ultimi 10 caricati, con chi li ha caricati.
3. **Dashboard** (sostituita il 2026-12-11 dalla pagina Statistiche, [SPEC-statistics.md](SPEC-statistics.md),
   che ne riprende i contenuti con Apache ECharts): `/vendite?vista=giorno|settimana|mese|anno&data=AAAA-MM-GG` (predefinita: l'ultimo giorno
   caricato), con frecce per il periodo prima e dopo:
   - **Riquadri**: Incasso, Scontrini, Scontrino medio, Pagato con carta (%), con la variazione rispetto allo
     stesso giorno della settimana prima (vista giorno) o al periodo prima (sulla media al giorno, così un
     periodo con meno file caricati non sembra un calo); per i periodi «Dati di N giorni su M».
   - **Andamento**: colonne giorno per giorno (mese per mese nell'anno; ultimi 14 giorni nella vista
     giorno, con il giorno evidenziato), a scelta Incasso, Scontrini o Scontrino medio; i giorni senza file
     restano vuoti, non a zero. Tocco su una colonna = valore; «Mostra i numeri» = tabella.
   - **Reparti**: barre per incasso, con % dell'incasso, prodotti venduti e variazione.
   - **Prodotti più venduti**: primi 10 per incasso o per quantità, con prezzo medio; quanti prodotti fanno
     l'80% dell'incasso.
   - **In crescita e in calo**: i prodotti che crescono o calano di più rispetto al periodo di confronto
     (riportato agli stessi giorni caricati; solo prodotti sopra l'1% dell'incasso).
   - **Giorni della settimana** (mese e anno, con almeno 7 giorni): incasso medio per giorno della settimana.
   - **Pagamenti**: contanti contro carta ed elettronici.
   - **Tipo di vendita** (solo se ce n'è più di uno): incasso per Banco, Tavolo, ….

## Dati

- `app.sales_days` (day unico, total_cents, orders, report_hash, file_name, uploaded_at/by);
  `app.sales_departments` (level `department|group`), `app.sales_payments`, `app.sales_channels`,
  `app.sales_products` (position, name, quantity numeric, revenue_cents); `app.sales_uploads` (registro di
  ogni caricamento, anche le sostituzioni).
- RPC: `app.import_sales_day(p_report jsonb, p_file_name, p_replace)` → `{status: created|unchanged|
  exists|replaced, day}`; `app.get_sales_range(from, to)` (giorni con reparti, pagamenti, tipi vendita e
  prodotti sommati per nome; al massimo 400 giorni); `app.get_sales_bounds()`.
- Il report si riconosce con `md5` del jsonb inviato: stesso file = stesso report = nessuna scrittura.
- Tabelle senza accesso diretto per `authenticated` e `anon`: solo le RPC (security definer), solo
  amministratori, anche come cassiere del tablet (`private.is_admin()`, `42501`). Errcode: `22023` argomento mancante o malformato, `23514` valore fuori
  limite, `ES001` giorno futuro.

## Fuori ambito

- Collegamento diretto alla cassa (il file si carica a mano).
- Analisi per fascia oraria (il file non ha orari).
- Confronto automatico con la Chiusura cassa: fatto nella pagina Statistiche (Quadratura con la cassa).

## Decisioni del titolare (2026-12-10)

1. Le voci su due righe ("DECAFFEINATO⏎CAFFE’") sono una sola voce che conta tutti i caffè.
2. Vendite solo per gli amministratori.
3. Sì al collegamento in home.

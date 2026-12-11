# SPEC-statistics — Pagina Statistiche

Stato: **in revisione** (richiesta del titolare del 2026-12-11; sostituisce la dashboard `/vendite` di
[SPEC-sales.md](SPEC-sales.md), punto 3). Solo amministratori.

## Obiettivo

Una pagina sola dove il titolare vede **come va il bar**: quanto entra, quanto esce dalla cassa, dove
vanno i soldi e cosa si vende. Unisce due fonti già nell'app:

- la **Chiusura cassa** ([SPEC-cash-closing.md](SPEC-cash-closing.md)): Fondo, Corrispettivi, Carte e
  uscite del giorno verso fornitori, persone e Altro;
- i **file "Statistiche Vendite"** della cassa ([SPEC-sales.md](SPEC-sales.md)): scontrini, reparti,
  pagamenti, prodotti.

Grafici con [Apache ECharts](https://echarts.apache.org/) (solo i moduli usati, disegno SVG, in un
pezzo dell'app caricato solo aprendo la pagina).

## Cosa include

1. **Accesso**: icona **Statistiche** nell'intestazione della home (admin) e Impostazioni → sezione
   **STATISTICHE** con "Statistiche" (`/statistiche`) e "Carica file della cassa" (`/statistiche/carica`,
   la pagina di caricamento di `sales`, prima `/vendite/carica`). Un operatore vede «Solo per gli
   amministratori»; il server rifiuta comunque (`42501`).
2. **Periodo** `/statistiche?vista=giorno|settimana|mese|anno&data=AAAA-MM-GG&sezione=…`: predefinito il
   **mese in corso**; frecce per il periodo prima e dopo (mai oltre oggi). Confronto con lo stesso giorno
   della settimana prima (vista giorno) o con il periodo prima, sulla **media al giorno** con dati.
3. **Quattro schede**:
   - **Panoramica**: Incasso (Corrispettivi), Uscite di cassa (con % dell'incasso), Incasso − uscite
     ("prima di fatture e costi fissi"), Scontrino medio; **Da notare** (giorno migliore e più debole,
     peso delle uscite, spesa più alta, giorno della settimana più forte, Entrate B del giorno, giorni in
     cui chiusura e file non tornano, chiusure mancanti dal primo giorno in uso, giorni senza file);
     vista giorno: **la cassa del giorno** (cascata Fondo + Incasso − Carta − Uscite = Atteso in cassa)
     e gli ultimi 14 giorni; altrimenti **Incasso e uscite** giorno per giorno (mese per mese nell'anno);
     vista mese: **calendario dell'incasso** (più scuro = più incasso).
   - **Entrate**: Contanti, Pagato con carta (%), Entrate B, Scontrini; contanti e carta nel tempo;
     scontrino medio nel tempo; incasso e uscite medi per giorno della settimana (mese e anno, da 7
     chiusure); Entrate B nel tempo (sopra e sotto lo zero); reparti; tipo di vendita; **Quadratura con
     la cassa**: i giorni in cui Corrispettivi e il totale del file, o Carte e i pagamenti elettronici del
     file, differiscono di almeno 1 €.
   - **Uscite**: totale, Fornitori, Personale, Altro; anello per tipo; uscite per tipo nel tempo;
     classifica dei **fornitori** e delle **persone** (totale, numero di pagamenti, media, periodo prima);
     Altro raggruppato per descrizione.
   - **Prodotti** (dai file): primi 10 per incasso o quantità con la regola dell'80%; in crescita e in
     calo.
4. Ogni grafico ha titolo, eventuale nota e **«Mostra i numeri»** con la tabella degli stessi valori.
   Colori: verde Enjoy (incasso), ocra (uscite, fornitori), prugna (carta, personale), neutro (Altro);
   la terna passa il validatore di palette (daltonismo compreso). Mai un colore da solo: frecce e segni
   sulle variazioni, legenda da due serie.

## Dati

- Nuova RPC `app.get_cash_range(p_from, p_to)` (migrazione `*_statistics.sql`): i giorni con chiusura del
  periodo più il giorno prima (per l'Entrate B del primo giorno), le uscite attive, le voci, il primo e
  l'ultimo giorno con una chiusura; al massimo 400 giorni (`22023`); **solo amministratori**
  (`42501` «Only an admin can see the statistics»). Stessa forma di `get_cash_month`.
- Vendite: `get_sales_range` e `get_sales_bounds` di `sales`, invariate.
- Calcoli nell'app (`src/features/statistics/cashStats.ts`), con le formule della chiusura
  (`cashTotals.ts`): niente di nuovo si salva.

## Fuori ambito (possibili seguiti)

- Fatture e costi fissi (affitto, utenze…): la pagina mostra solo i soldi passati dalla cassa.
- Obiettivi di incasso, previsioni, esportazione della pagina.

## Domande aperte

1. "Entrate B": confermare il significato da mostrare (oggi: fondo del mattino − cassa attesa la sera
   prima, come il foglio).
2. Soglia della quadratura (oggi 1 €).

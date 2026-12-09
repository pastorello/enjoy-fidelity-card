# Todo: cash-closing

Fonte: [plan.md](plan.md) · Spec: [SPEC-cash-closing.md](../../docs/specs/SPEC-cash-closing.md). Test prima
del codice; quality bar completa prima della PR. Solo dati finti.

- [x] Task 1: spec in repo, CAPABILITY-MAP, piano
- [ ] Task 2: migrazione `*_cash_closing.sql` + pgTAP (permessi uguali per tutti, idempotenza, date future,
      storico, nessuna cancellazione, device senza cassiere)
- [ ] Task 3: `cashTotals`, `cashDates`, `cashCsv` + unit test (formule della spec, esempio del criterio di
      successo: 443,10 / 244,80 / 1.940,00 / 7,00 + 44,00 → uscite 51,00, positivo 2.087,30)
- [ ] Task 4: servizio Supabase, fake, provider, guardia del confine
- [ ] Task 5: pagina del giorno, riepilogo del mese con export, Fornitori e persone, navigazione
- [ ] Task 6: test di integrazione ed E2E (telefono 390×844)
- [ ] Task 7: quality bar, brain/STATUS, PR

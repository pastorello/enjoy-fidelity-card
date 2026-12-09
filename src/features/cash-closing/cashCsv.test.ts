import { describe, expect, it } from 'vitest';
import { parseCsv } from '../../test/parseCsv';
import { BOM } from '../export/csv';
import { buildCashMonthCsv, cashMonthFileName } from './cashCsv';
import type { CashMonth } from './types';

const month: CashMonth = {
  month: '2026-12-01',
  days: [
    { day: '2026-11-30', fundCents: 100_000, corrispettiviCents: 50_000, cardCents: 20_000 },
    { day: '2026-12-01', fundCents: 194_000, corrispettiviCents: 44_310, cardCents: 24_480 },
    { day: '2026-12-02', fundCents: null, corrispettiviCents: 1000, cardCents: null },
  ],
  expenses: [
    { day: '2026-11-30', entityId: 's1', description: null, amountCents: 5000 },
    { day: '2026-12-01', entityId: 's1', description: null, amountCents: 700 },
    { day: '2026-12-01', entityId: 's1', description: null, amountCents: 300 },
    { day: '2026-12-01', entityId: 'p1', description: null, amountCents: 4400 },
    { day: '2026-12-01', entityId: null, description: 'Vetri', amountCents: 200 },
    { day: '2026-12-01', entityId: null, description: '=SOMMA(A1)', amountCents: 100 },
    { day: '2026-12-02', entityId: 'gone-used', description: null, amountCents: 50 },
  ],
  entities: [
    { id: 's1', kind: 'supplier', name: 'Forno Prova', active: true },
    { id: 'gone-used', kind: 'supplier', name: 'Vecchio Prova', active: false },
    { id: 'gone-unused', kind: 'supplier', name: 'Sparito Prova', active: false },
    { id: 'p1', kind: 'person', name: 'Barista Uno', active: true },
  ],
};

describe('buildCashMonthCsv', () => {
  const text = buildCashMonthCsv(month);
  const [header, ...rows] = parseCsv(text.slice(BOM.length));

  it('is a CSV for Excel in Italian (BOM, ;, CRLF)', () => {
    expect(text.startsWith(BOM)).toBe(true);
    expect(text.endsWith('\r\n')).toBe(true);
  });

  it("has the sheet's columns: suppliers then people, inactive ones only if used in the month", () => {
    expect(header).toEqual([
      'Data',
      'Entrate B',
      'Corrispettivi',
      'Forno Prova',
      'Vecchio Prova',
      'Barista Uno',
      'Altro importo',
      'Altro descrizione',
      'Fondo',
      'Carta',
      'Totale positivo',
      'Totale negativo',
    ]);
  });

  it('writes one row per day of the month, with sums per entity and the computed totals', () => {
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([
      '01/12/2026',
      // 1.940,00 − (1.000,00 + 500,00 − 200,00 − 50,00)
      '690,00',
      '443,10',
      '10,00',
      '',
      '44,00',
      '3,00',
      'Vetri / =SOMMA(A1)',
      '1940,00',
      '244,80',
      // 1.940,00 + 443,10 − 244,80 − 57,00
      '2081,30',
      '57,00',
    ]);
    expect(rows[1]).toEqual([
      '02/12/2026',
      '',
      '10,00',
      '',
      '0,50',
      '',
      '',
      '',
      '',
      '',
      '9,50',
      '0,50',
    ]);
  });
});

describe('cashMonthFileName', () => {
  it('guards a cell that would start a formula', () => {
    const guarded = buildCashMonthCsv({
      ...month,
      expenses: [{ day: '2026-12-01', entityId: null, description: '=1+1', amountCents: 1 }],
      entities: [{ id: 'x', kind: 'supplier', name: '+Fornitore', active: true }],
    });
    const [head, first] = parseCsv(guarded.slice(BOM.length));
    expect(head?.[3]).toBe("'+Fornitore");
    expect(first?.[5]).toBe("'=1+1");
  });

  it('names the file after the month', () => {
    expect(cashMonthFileName('2026-12')).toBe('enjoy-chiusura-cassa-2026-12.csv');
  });
});

import { describe, expect, it } from 'vitest';
import { entrateB, expensesTotal, monthSummary, positiveTotal } from './cashTotals';
import type { CashMonth } from './types';

describe('expensesTotal', () => {
  it('sums the amounts, 0 without expenses', () => {
    expect(expensesTotal([])).toBe(0);
    expect(expensesTotal([{ amountCents: 700 }, { amountCents: 4400 }])).toBe(5100);
  });
});

describe('positiveTotal', () => {
  it('is Fondo + Corrispettivi − Carte − Totale uscite (the spec example)', () => {
    expect(
      positiveTotal(
        { fundCents: 194_000, corrispettiviCents: 44_310, cardCents: 24_480 },
        700 + 4400,
      ),
    ).toBe(208_730);
  });

  it('counts a value not entered yet as 0', () => {
    expect(
      positiveTotal({ fundCents: 10_000, corrispettiviCents: null, cardCents: null }, 500),
    ).toBe(9500);
  });

  it('can be negative', () => {
    expect(positiveTotal({ fundCents: 0, corrispettiviCents: 0, cardCents: 100 }, 0)).toBe(-100);
  });
});

describe('entrateB', () => {
  const previous = {
    fundCents: 100_000,
    corrispettiviCents: 50_000,
    cardCents: 20_000,
    expensesCents: 5000,
  };

  it("is today's Fondo − the previous day's Totale positivo", () => {
    // previous positive = 100.000 + 50.000 − 20.000 − 5.000 = 125.000
    expect(entrateB(130_000, previous)).toBe(5000);
    expect(entrateB(120_000, previous)).toBe(-5000);
  });

  it('is empty without a previous closing or without the Fondo', () => {
    expect(entrateB(130_000, null)).toBeNull();
    expect(entrateB(null, previous)).toBeNull();
  });
});

describe('monthSummary', () => {
  const month: CashMonth = {
    month: '2026-12-01',
    days: [
      { day: '2026-11-30', fundCents: 1000, corrispettiviCents: 2000, cardCents: 500 },
      { day: '2026-12-01', fundCents: 3000, corrispettiviCents: 4000, cardCents: 1000 },
      { day: '2026-12-03', fundCents: 2000, corrispettiviCents: null, cardCents: null },
    ],
    expenses: [
      { day: '2026-11-30', entityId: 'a', description: null, amountCents: 100 },
      { day: '2026-12-01', entityId: 'a', description: null, amountCents: 300 },
      { day: '2026-12-01', entityId: null, description: 'Vetri', amountCents: 200 },
    ],
    entities: [],
  };

  it('lists only the days of the month, with their totals and Entrate B', () => {
    const summary = monthSummary(month);
    expect(summary.rows.map((row) => row.day)).toEqual(['2026-12-01', '2026-12-03']);
    expect(summary.rows[0]).toEqual({
      day: '2026-12-01',
      fundCents: 3000,
      corrispettiviCents: 4000,
      cardCents: 1000,
      expensesCents: 500,
      positiveCents: 5500,
      // 3000 − (1000 + 2000 − 500 − 100)
      entrateBCents: 600,
    });
    // 2 December has no closing: Entrate B of the 3rd is empty.
    expect(summary.rows[1]?.entrateBCents).toBeNull();
  });

  it('sums the month', () => {
    expect(monthSummary(month).totals).toEqual({
      corrispettiviCents: 4000,
      cardCents: 1000,
      expensesCents: 500,
    });
  });
});

import { describe, expect, it } from 'vitest';
import {
  change,
  comparisonPeriod,
  departmentTotals,
  paretoCount,
  paymentSplit,
  periodLabel,
  periodOf,
  productMoves,
  shiftPeriod,
  summarize,
  topProducts,
  trendSeries,
  weekdayAverages,
} from './salesStats';
import type { SalesDay, SalesRange } from './types';

function day(
  iso: string,
  totalCents: number,
  orders: number,
  extra: Partial<SalesDay> = {},
): SalesDay {
  return {
    day: iso,
    totalCents,
    orders,
    departments: [],
    payments: [],
    channels: [],
    uploadedAt: `${iso}T22:00:00Z`,
    uploadedBy: 'Prova',
    ...extra,
  };
}

describe('periods', () => {
  it('finds the day, the week (Monday to Sunday), the month and the year of a day', () => {
    expect(periodOf('day', '2026-11-25')).toEqual({
      kind: 'day',
      from: '2026-11-25',
      to: '2026-11-25',
    });
    expect(periodOf('week', '2026-11-25')).toEqual({
      kind: 'week',
      from: '2026-11-23',
      to: '2026-11-29',
    });
    expect(periodOf('week', '2026-11-29')).toEqual({
      kind: 'week',
      from: '2026-11-23',
      to: '2026-11-29',
    });
    expect(periodOf('month', '2026-02-10')).toEqual({
      kind: 'month',
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(periodOf('year', '2026-11-25')).toEqual({
      kind: 'year',
      from: '2026-01-01',
      to: '2026-12-31',
    });
  });

  it('moves to the period before and after', () => {
    expect(shiftPeriod(periodOf('month', '2026-01-15'), -1).from).toBe('2025-12-01');
    expect(shiftPeriod(periodOf('week', '2026-11-25'), 1).from).toBe('2026-11-30');
    expect(shiftPeriod(periodOf('day', '2026-03-01'), -1).from).toBe('2026-02-28');
  });

  it('compares a day with the same weekday a week before, a longer period with the one before', () => {
    expect(comparisonPeriod(periodOf('day', '2026-11-25')).from).toBe('2026-11-18');
    expect(comparisonPeriod(periodOf('month', '2026-11-25')).from).toBe('2026-10-01');
  });

  it('names the periods in Italian', () => {
    expect(periodLabel(periodOf('day', '2026-11-25'))).toBe('mercoledì 25 novembre 2026');
    expect(periodLabel(periodOf('month', '2026-11-25'))).toBe('novembre 2026');
    expect(periodLabel(periodOf('year', '2026-11-25'))).toBe('2026');
  });
});

describe('payments and totals', () => {
  it('uses TOTALE CONTANTI for cash and counts every other method as electronic', () => {
    expect(
      paymentSplit([
        { method: 'ELETTRONICO', transactions: 10, totalCents: 3310 },
        { method: 'TOTALE CONTANTI', transactions: 77, totalCents: 27662 },
        { method: 'CONTANTI SCONTRINATI', transactions: 77, totalCents: 27662 },
      ]),
    ).toEqual({ cashCents: 27662, electronicCents: 3310, cashCount: 77, electronicCount: 10 });
    expect(
      paymentSplit([
        { method: 'CONTANTI', transactions: 5, totalCents: 1000 },
        { method: 'SATISPAY', transactions: 1, totalCents: 200 },
      ]),
    ).toEqual({ cashCents: 1000, electronicCents: 200, cashCount: 5, electronicCount: 1 });
  });

  it('sums the days: takings per day, average receipt, share paid electronically', () => {
    const summary = summarize([
      day('2026-11-24', 20000, 50, {
        payments: [
          { method: 'ELETTRONICO', transactions: 5, totalCents: 5000 },
          { method: 'TOTALE CONTANTI', transactions: 45, totalCents: 15000 },
        ],
      }),
      day('2026-11-25', 10000, 30),
    ]);
    expect(summary).toMatchObject({
      days: 2,
      totalCents: 30000,
      orders: 80,
      dailyCents: 15000,
      ticketCents: 375,
      electronicShare: 0.25,
    });
    expect(summarize([]).ticketCents).toBeNull();
  });

  it('tells the change only against a positive value', () => {
    expect(change(110, 100)).toBeCloseTo(0.1);
    expect(change(100, 0)).toBeNull();
    expect(change(null, 100)).toBeNull();
  });
});

describe('departments, series and products', () => {
  it('sums the departments with their share and the comparison', () => {
    const rows = departmentTotals(
      [
        day('2026-11-25', 0, 0, {
          departments: [
            { level: 'department', name: 'BAR', revenueCents: 300, items: 3, orders: 3 },
            { level: 'department', name: 'CUCINA', revenueCents: 100, items: 1, orders: 1 },
            { level: 'group', name: 'TUTTO', revenueCents: 400, items: 4, orders: 4 },
          ],
        }),
      ],
      [
        day('2026-11-18', 0, 0, {
          departments: [
            { level: 'department', name: 'BAR', revenueCents: 200, items: 2, orders: 2 },
          ],
        }),
      ],
    );
    expect(rows).toEqual([
      { name: 'BAR', revenueCents: 300, items: 3, share: 0.75, previousCents: 200 },
      { name: 'CUCINA', revenueCents: 100, items: 1, share: 0.25, previousCents: null },
    ]);
  });

  it('gives one point per day, null for a day without a report, one per month for a year', () => {
    const days = [day('2026-11-23', 1000, 10), day('2026-11-25', 3000, 20)];
    const week = trendSeries(periodOf('week', '2026-11-25'), days);
    expect(week.map((p) => p.totalCents)).toEqual([1000, null, 3000, null, null, null, null]);
    expect(week.map((p) => p.label)).toEqual(['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom']);
    expect(week[2]?.ticketCents).toBe(150);
    const year = trendSeries(periodOf('year', '2026-11-25'), days);
    expect(year).toHaveLength(12);
    expect(year[10]).toMatchObject({ key: '2026-11', totalCents: 4000, orders: 30 });
    expect(year[0]?.totalCents).toBeNull();
  });

  it('averages the takings by weekday', () => {
    const averages = weekdayAverages([
      day('2026-11-23', 1000, 1),
      day('2026-11-30', 3000, 1),
      day('2026-11-25', 500, 1),
    ]);
    expect(averages[0]).toEqual({ label: 'Lun', averageCents: 2000, days: 2 });
    expect(averages[2]?.averageCents).toBe(500);
    expect(averages[6]?.averageCents).toBeNull();
  });

  it('ranks the products and counts those making 80% of the takings', () => {
    const products = [
      { name: 'A', quantity: 10, revenueCents: 700, days: 1 },
      { name: 'B\nC', quantity: 50, revenueCents: 200, days: 1 },
      { name: 'D', quantity: 1, revenueCents: 100, days: 1 },
    ];
    expect(topProducts(products, 'quantity', 2).map((p) => p.label)).toEqual(['B / C', 'A']);
    expect(topProducts(products, 'revenue', 1)[0]).toMatchObject({ name: 'A', averageCents: 70 });
    expect(paretoCount(products)).toBe(2);
    expect(paretoCount([])).toBe(0);
  });

  it('finds the products that grew or fell, per day with a report', () => {
    const now: SalesRange = {
      from: '2026-11-23',
      to: '2026-11-29',
      days: [day('2026-11-23', 0, 0), day('2026-11-24', 0, 0)],
      products: [
        { name: 'SALE', quantity: 1, revenueCents: 1000, days: 2 },
        { name: 'SCENDE', quantity: 1, revenueCents: 200, days: 2 },
        { name: 'UGUALE', quantity: 1, revenueCents: 400, days: 2 },
      ],
    };
    const before: SalesRange = {
      from: '2026-11-16',
      to: '2026-11-22',
      days: [day('2026-11-16', 0, 0)],
      products: [
        { name: 'SALE', quantity: 1, revenueCents: 100, days: 1 },
        { name: 'SCENDE', quantity: 1, revenueCents: 400, days: 1 },
        { name: 'UGUALE', quantity: 1, revenueCents: 200, days: 1 },
      ],
    };
    const moves = productMoves(now, before);
    expect(moves.up).toEqual([
      { label: 'SALE', nowCents: 1000, beforeCents: 200, deltaCents: 800 },
    ]);
    expect(moves.down).toEqual([
      { label: 'SCENDE', nowCents: 200, beforeCents: 800, deltaCents: -600 },
    ]);
  });
});

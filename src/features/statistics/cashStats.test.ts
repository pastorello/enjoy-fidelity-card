import { describe, expect, it } from 'vitest';
import type { CashRange } from '../cash-closing/types';
import { periodOf } from '../sales/salesStats';
import type { SalesDay } from '../sales/types';
import {
  cashRows,
  cashSeries,
  checksToReview,
  dayFlow,
  expenseTotals,
  missingClosings,
  summarizeCash,
  tillChecks,
  weekdayCash,
} from './cashStats';

const entities = [
  { id: 'forno', kind: 'supplier' as const, name: 'Forno Prova', active: true },
  { id: 'latte', kind: 'supplier' as const, name: 'Latte Prova', active: true },
  { id: 'uno', kind: 'person' as const, name: 'Barista Uno', active: true },
];

const values = (fund: number | null, income: number | null, card: number | null) => ({
  fundCents: fund,
  corrispettiviCents: income,
  cardCents: card,
});

// Monday 30 Nov 2026 (the day before the month), then 1, 2 and 4 December.
const range: CashRange = {
  from: '2026-12-01',
  to: '2026-12-31',
  first: '2026-11-30',
  last: '2026-12-04',
  days: [
    { day: '2026-11-30', ...values(10000, 50000, 20000) },
    { day: '2026-12-01', ...values(36000, 60000, 25000) },
    { day: '2026-12-02', ...values(null, 40000, 10000) },
    { day: '2026-12-04', ...values(20000, null, null) },
  ],
  expenses: [
    { day: '2026-11-30', entityId: 'forno', description: null, amountCents: 5000 },
    { day: '2026-12-01', entityId: 'forno', description: null, amountCents: 3000 },
    { day: '2026-12-01', entityId: 'uno', description: null, amountCents: 5000 },
    { day: '2026-12-01', entityId: null, description: 'Lampadine', amountCents: 1000 },
    { day: '2026-12-02', entityId: 'forno', description: null, amountCents: 2000 },
    { day: '2026-12-02', entityId: null, description: 'lampadine ', amountCents: 500 },
    { day: '2026-12-04', entityId: 'latte', description: null, amountCents: 1500 },
  ],
  entities,
};
const december = periodOf('month', '2026-12-01');

describe('cashRows', () => {
  const rows = cashRows(range, december);

  it('keeps the days of the period, the day before only feeding Entrate B', () => {
    expect(rows.map((row) => row.day)).toEqual(['2026-12-01', '2026-12-02', '2026-12-04']);
  });

  it('splits the expenses by supplier, person and Altro', () => {
    expect(rows[0]).toMatchObject({
      expensesCents: 9000,
      suppliersCents: 3000,
      peopleCents: 5000,
      otherCents: 1000,
    });
  });

  it('computes Totale positivo and Entrate B like the closing', () => {
    // 36000 + 60000 − 25000 − 9000; Entrate B = 36000 − (10000 + 50000 − 20000 − 5000).
    expect(rows[0]).toMatchObject({ expectedCents: 62000, entrateBCents: 1000 });
    // No Fondo on the 2nd; no closing on the 3rd for the 4th.
    expect(rows[1]?.entrateBCents).toBeNull();
    expect(rows[2]?.entrateBCents).toBeNull();
  });
});

describe('summarizeCash', () => {
  it('sums the period, averaging the takings over the days that have them', () => {
    const summary = summarizeCash(cashRows(range, december));
    expect(summary).toMatchObject({
      days: 3,
      incomeDays: 2,
      incomeCents: 100000,
      cardCents: 35000,
      cashCents: 65000,
      expensesCents: 13000,
      suppliersCents: 6500,
      peopleCents: 5000,
      otherCents: 1500,
      netCents: 87000,
      entrateBCents: 1000,
      dailyIncomeCents: 50000,
      dailyExpensesCents: 4333,
    });
    expect(summary.expenseShare).toBeCloseTo(0.13);
    expect(summary.cardShare).toBeCloseTo(0.35);
  });

  it('has no averages and no shares without days', () => {
    expect(summarizeCash([])).toMatchObject({
      days: 0,
      dailyIncomeCents: null,
      expenseShare: null,
      cardShare: null,
    });
  });
});

describe('cashSeries', () => {
  it('has a point per day, null where there is no closing', () => {
    const week = periodOf('week', '2026-12-01');
    const points = cashSeries(week, cashRows(range, week));
    expect(points.map((p) => p.label)).toEqual(['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom']);
    expect(points[0]?.incomeCents).toBe(50000);
    expect(points[1]).toMatchObject({ incomeCents: 60000, expensesCents: 9000, netCents: 51000 });
    expect(points[3]?.incomeCents).toBeNull();
    // A closing without Corrispettivi still has its expenses.
    expect(points[4]).toMatchObject({ incomeCents: null, expensesCents: 1500 });
  });

  it('has a point per month for a year', () => {
    const year = periodOf('year', '2026-12-01');
    const points = cashSeries(year, cashRows(range, year));
    expect(points).toHaveLength(12);
    expect(points[10]).toMatchObject({ key: '2026-11', incomeCents: 50000 });
    expect(points[11]).toMatchObject({ key: '2026-12', incomeCents: 100000, expensesCents: 13000 });
    expect(points[0]?.incomeCents).toBeNull();
  });
});

describe('weekdayCash', () => {
  it('averages each weekday, Monday first', () => {
    const days = weekdayCash(cashRows(range, december));
    expect(days[1]).toMatchObject({ label: 'Mar', incomeCents: 60000, expensesCents: 9000 });
    expect(days[4]).toMatchObject({ label: 'Ven', incomeCents: null, expensesCents: 1500 });
    expect(days[0]).toMatchObject({ incomeCents: null, expensesCents: null, days: 0 });
  });
});

describe('expenseTotals', () => {
  it('ranks who was paid, with payments, average and share; Altro grouped by description', () => {
    const totals = expenseTotals(range, december);
    expect(totals.map((t) => [t.name, t.kind, t.totalCents, t.count])).toEqual([
      ['Barista Uno', 'person', 5000, 1],
      ['Forno Prova', 'supplier', 5000, 2],
      ['Lampadine', 'other', 1500, 2],
      ['Latte Prova', 'supplier', 1500, 1],
    ]);
    expect(totals[1]?.averageCents).toBe(2500);
    expect(totals[0]?.share).toBeCloseTo(5000 / 13000);
  });

  it('compares with the period before', () => {
    const november = periodOf('month', '2026-11-01');
    const totals = expenseTotals(range, december, { range, period: november });
    expect(totals.find((t) => t.key === 'forno')?.previousCents).toBe(5000);
    expect(totals.find((t) => t.key === 'uno')?.previousCents).toBeNull();
  });
});

describe('dayFlow', () => {
  it('walks from the morning fund to the cash expected in the evening', () => {
    const [row] = cashRows(range, december);
    expect(row && dayFlow(row).map((step) => step.cents)).toEqual([
      36000, 60000, -25000, -9000, 62000,
    ]);
  });
});

function file(day: string, totalCents: number, electronicCents: number): SalesDay {
  return {
    day,
    totalCents,
    orders: 10,
    departments: [],
    payments: [
      { method: 'ELETTRONICO', transactions: 3, totalCents: electronicCents },
      { method: 'TOTALE CONTANTI', transactions: 7, totalCents: totalCents - electronicCents },
    ],
    channels: [],
    uploadedAt: '2026-12-05T10:00:00Z',
    uploadedBy: 'Admin Prova',
  };
}

describe('tillChecks', () => {
  it('compares the closing with the till file of the same day', () => {
    const checks = tillChecks(cashRows(range, december), [
      file('2026-12-01', 60000, 25000),
      file('2026-12-02', 39000, 10050),
      file('2026-12-04', 1000, 0),
    ]);
    expect(checks).toEqual([
      { day: '2026-12-01', incomeGapCents: 0, cardGapCents: 0 },
      { day: '2026-12-02', incomeGapCents: 1000, cardGapCents: -50 },
      { day: '2026-12-04', incomeGapCents: null, cardGapCents: null },
    ]);
    expect(checksToReview(checks).map((check) => check.day)).toEqual(['2026-12-02']);
  });
});

describe('missingClosings', () => {
  it('lists the days up to today without a closing', () => {
    const week = periodOf('week', '2026-12-01');
    expect(missingClosings(week, cashRows(range, week), '2026-12-05', '2026-11-30')).toEqual([
      '2026-12-03',
      '2026-12-05',
    ]);
  });

  it('does not count the days before the first closing ever', () => {
    const week = periodOf('week', '2026-12-01');
    expect(missingClosings(week, cashRows(range, week), '2026-12-05', '2026-12-02')).toEqual([
      '2026-12-03',
      '2026-12-05',
    ]);
    expect(missingClosings(week, [], '2026-12-05', null)).toEqual([]);
  });
});

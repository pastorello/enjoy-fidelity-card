import { entrateB, positiveTotal } from '../cash-closing/cashTotals';
import type { CashEntity, CashEntityKind, CashRange } from '../cash-closing/types';
import {
  WEEKDAYS,
  dayNumberLabel,
  daysIn,
  monthShortLabel,
  paymentSplit,
  weekday,
  type Period,
} from '../sales/salesStats';
import type { SalesDay } from '../sales/types';
import { addDays } from '../cash-closing/cashDates';

// What the Statistiche page computes from the cash closings (SPEC-statistics): one row per day,
// totals, series, expense rankings, the day's cash flow and the checks against the till's files.
// Pure functions on ISO days ("2026-12-09"), tested in cashStats.test.ts. Amounts in cents.

/** Where an expense went: a supplier, a person of the bar, or "Altro" (with a description). */
export type ExpenseKind = CashEntityKind | 'other';

export type CashRow = {
  day: string;
  fundCents: number | null;
  /** Corrispettivi: the day's takings from the till's closing (Z); null while not entered. */
  incomeCents: number | null;
  cardCents: number | null;
  expensesCents: number;
  suppliersCents: number;
  peopleCents: number;
  otherCents: number;
  /** Totale positivo: the cash expected in the till at the end of the day. */
  expectedCents: number;
  entrateBCents: number | null;
};

function kindOf(entityId: string | null, entities: Map<string, CashEntity>): ExpenseKind {
  if (entityId === null) return 'other';
  return entities.get(entityId)?.kind ?? 'other';
}

/** The days of `period` with a closing, in order (the day before only feeds Entrate B). */
export function cashRows(range: CashRange, period: Period): CashRow[] {
  const entities = new Map(range.entities.map((entity) => [entity.id, entity]));
  const spent = new Map<string, { all: number; supplier: number; person: number; other: number }>();
  for (const expense of range.expenses) {
    const found = spent.get(expense.day) ?? { all: 0, supplier: 0, person: 0, other: 0 };
    found.all += expense.amountCents;
    found[kindOf(expense.entityId, entities)] += expense.amountCents;
    spent.set(expense.day, found);
  }
  const byDay = new Map(range.days.map((day) => [day.day, day]));
  return range.days
    .filter((day) => day.day >= period.from && day.day <= period.to)
    .map((day) => {
      const own = spent.get(day.day) ?? { all: 0, supplier: 0, person: 0, other: 0 };
      const before = byDay.get(addDays(day.day, -1));
      const previous = before
        ? { ...before, expensesCents: spent.get(before.day)?.all ?? 0 }
        : null;
      return {
        day: day.day,
        fundCents: day.fundCents,
        incomeCents: day.corrispettiviCents,
        cardCents: day.cardCents,
        expensesCents: own.all,
        suppliersCents: own.supplier,
        peopleCents: own.person,
        otherCents: own.other,
        expectedCents: positiveTotal(day, own.all),
        entrateBCents: entrateB(day.fundCents, previous),
      };
    });
}

export type CashSummary = {
  /** Days with a closing. */
  days: number;
  /** Days whose Corrispettivi is entered: the base of every average of the takings. */
  incomeDays: number;
  incomeCents: number;
  cardCents: number;
  /** Takings not paid by card: Corrispettivi − Carte. */
  cashCents: number;
  expensesCents: number;
  suppliersCents: number;
  peopleCents: number;
  otherCents: number;
  /** Takings minus the expenses paid from the till (before invoices and fixed costs). */
  netCents: number;
  entrateBCents: number;
  /** Takings per day with Corrispettivi (null without one). */
  dailyIncomeCents: number | null;
  /** Expenses per day with a closing (null without one). */
  dailyExpensesCents: number | null;
  dailyNetCents: number | null;
  /** Expenses over takings, 0–1 (null without takings). */
  expenseShare: number | null;
  /** Card over takings, 0–1 (null without takings). */
  cardShare: number | null;
};

export function summarizeCash(rows: CashRow[]): CashSummary {
  const withIncome = rows.filter((row) => row.incomeCents !== null);
  const sum = (pick: (row: CashRow) => number | null, list = rows) =>
    list.reduce((total, row) => total + (pick(row) ?? 0), 0);
  const incomeCents = sum((row) => row.incomeCents);
  const cardCents = sum((row) => row.cardCents, withIncome);
  const expensesCents = sum((row) => row.expensesCents);
  const netCents = incomeCents - expensesCents;
  return {
    days: rows.length,
    incomeDays: withIncome.length,
    incomeCents,
    cardCents,
    cashCents: incomeCents - cardCents,
    expensesCents,
    suppliersCents: sum((row) => row.suppliersCents),
    peopleCents: sum((row) => row.peopleCents),
    otherCents: sum((row) => row.otherCents),
    netCents,
    entrateBCents: sum((row) => row.entrateBCents),
    dailyIncomeCents: withIncome.length > 0 ? Math.round(incomeCents / withIncome.length) : null,
    dailyExpensesCents: rows.length > 0 ? Math.round(expensesCents / rows.length) : null,
    dailyNetCents: rows.length > 0 ? Math.round(netCents / rows.length) : null,
    expenseShare: incomeCents > 0 ? expensesCents / incomeCents : null,
    cardShare: incomeCents > 0 ? cardCents / incomeCents : null,
  };
}

// Series ----------------------------------------------------------------------------------------

export type CashPoint = {
  key: string;
  label: string;
  /** null: no closing that day (or in that month). */
  incomeCents: number | null;
  cardCents: number | null;
  cashCents: number | null;
  expensesCents: number | null;
  suppliersCents: number | null;
  peopleCents: number | null;
  otherCents: number | null;
  netCents: number | null;
  entrateBCents: number | null;
};

function point(key: string, label: string, rows: CashRow[]): CashPoint {
  if (rows.length === 0) {
    return {
      key,
      label,
      incomeCents: null,
      cardCents: null,
      cashCents: null,
      expensesCents: null,
      suppliersCents: null,
      peopleCents: null,
      otherCents: null,
      netCents: null,
      entrateBCents: null,
    };
  }
  const summary = summarizeCash(rows);
  const anyIncome = summary.incomeDays > 0;
  const anyEntrateB = rows.some((row) => row.entrateBCents !== null);
  return {
    key,
    label,
    incomeCents: anyIncome ? summary.incomeCents : null,
    cardCents: anyIncome ? summary.cardCents : null,
    cashCents: anyIncome ? summary.cashCents : null,
    expensesCents: summary.expensesCents,
    suppliersCents: summary.suppliersCents,
    peopleCents: summary.peopleCents,
    otherCents: summary.otherCents,
    netCents: summary.netCents,
    entrateBCents: anyEntrateB ? summary.entrateBCents : null,
  };
}

/** One point per day of the period, or per month for a year. */
export function cashSeries(period: Period, rows: CashRow[]): CashPoint[] {
  if (period.kind === 'year') {
    const points: CashPoint[] = [];
    for (let month = 1; month <= 12; month += 1) {
      const key = `${period.from.slice(0, 4)}-${String(month).padStart(2, '0')}`;
      points.push(
        point(
          key,
          monthShortLabel(key),
          rows.filter((row) => row.day.startsWith(key)),
        ),
      );
    }
    return points;
  }
  return daysIn(period).map((key) =>
    point(
      key,
      period.kind === 'week' ? (WEEKDAYS[weekday(key)] ?? '') : dayNumberLabel(key),
      rows.filter((row) => row.day === key),
    ),
  );
}

export type WeekdayCash = {
  label: (typeof WEEKDAYS)[number];
  /** Average takings and expenses of that weekday, null without a closing on one. */
  incomeCents: number | null;
  expensesCents: number | null;
  days: number;
};

/** The average takings and expenses of each weekday, Monday first. */
export function weekdayCash(rows: CashRow[]): WeekdayCash[] {
  return WEEKDAYS.map((label, index) => {
    const on = rows.filter((row) => weekday(row.day) === index);
    const withIncome = on.filter((row) => row.incomeCents !== null);
    const income = withIncome.reduce((sum, row) => sum + (row.incomeCents ?? 0), 0);
    const expenses = on.reduce((sum, row) => sum + row.expensesCents, 0);
    return {
      label,
      incomeCents: withIncome.length > 0 ? Math.round(income / withIncome.length) : null,
      expensesCents: on.length > 0 ? Math.round(expenses / on.length) : null,
      days: on.length,
    };
  });
}

// Expenses --------------------------------------------------------------------------------------

export type ExpenseTotal = {
  /** The entity's id, or "altro:<description>" for an Altro expense. */
  key: string;
  name: string;
  kind: ExpenseKind;
  totalCents: number;
  /** How many payments. */
  count: number;
  averageCents: number;
  /** Share of all the expenses of the period, 0–1. */
  share: number;
  /** The same in the comparison period, null when it had none. */
  previousCents: number | null;
};

function inPeriod(range: CashRange, period: Period) {
  return range.expenses.filter((e) => e.day >= period.from && e.day <= period.to);
}

function totalsOf(range: CashRange, period: Period) {
  const entities = new Map(range.entities.map((entity) => [entity.id, entity]));
  const totals = new Map<
    string,
    { name: string; kind: ExpenseKind; cents: number; count: number }
  >();
  for (const expense of inPeriod(range, period)) {
    const description = (expense.description ?? '').trim();
    const key = expense.entityId ?? `altro:${description.toLocaleLowerCase('it-IT')}`;
    const entity = expense.entityId === null ? undefined : entities.get(expense.entityId);
    const found = totals.get(key) ?? {
      name: entity?.name ?? (description || 'Altro'),
      kind: kindOf(expense.entityId, entities),
      cents: 0,
      count: 0,
    };
    found.cents += expense.amountCents;
    found.count += 1;
    totals.set(key, found);
  }
  return totals;
}

/** Every supplier, person and Altro description paid in the period, the largest first. */
export function expenseTotals(
  range: CashRange,
  period: Period,
  previous?: { range: CashRange; period: Period },
): ExpenseTotal[] {
  const now = totalsOf(range, period);
  const before: ReturnType<typeof totalsOf> = previous
    ? totalsOf(previous.range, previous.period)
    : new Map();
  const all = [...now.values()].reduce((sum, row) => sum + row.cents, 0);
  return [...now.entries()]
    .map(([key, row]) => ({
      key,
      name: row.name,
      kind: row.kind,
      totalCents: row.cents,
      count: row.count,
      averageCents: Math.round(row.cents / row.count),
      share: all > 0 ? row.cents / all : 0,
      previousCents: before.get(key)?.cents ?? null,
    }))
    .toSorted((a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name, 'it'));
}

// The day ---------------------------------------------------------------------------------------

export type FlowStep = {
  key: 'fund' | 'income' | 'card' | 'expenses' | 'expected';
  label: string;
  /** Signed: what the step adds (+) or takes (−); the last step is the total. */
  cents: number;
};

/**
 * The day's cash, step by step, as the closing computes it: Fondo + Corrispettivi − Carte − Uscite
 * = Totale positivo, the cash that should be in the till in the evening.
 */
export function dayFlow(row: CashRow): FlowStep[] {
  return [
    { key: 'fund', label: 'Fondo del mattino', cents: row.fundCents ?? 0 },
    { key: 'income', label: 'Incasso', cents: row.incomeCents ?? 0 },
    { key: 'card', label: 'Pagato con carta', cents: -(row.cardCents ?? 0) },
    { key: 'expenses', label: 'Uscite di cassa', cents: -row.expensesCents },
    { key: 'expected', label: 'Atteso in cassa', cents: row.expectedCents },
  ];
}

// Checks against the till's files ---------------------------------------------------------------

export type CheckRow = {
  day: string;
  /** Corrispettivi of the closing − the takings of the till's file; null when one is missing. */
  incomeGapCents: number | null;
  /** Carte of the closing − the electronic payments of the till's file. */
  cardGapCents: number | null;
};

/**
 * The days with both a closing and a till file, and how far apart they are: the closing's
 * Corrispettivi against the file's total, Carte against the file's electronic payments.
 */
export function tillChecks(rows: CashRow[], sales: SalesDay[]): CheckRow[] {
  const files = new Map(sales.map((day) => [day.day, day]));
  return rows.flatMap((row) => {
    const file = files.get(row.day);
    if (!file) return [];
    const electronic = paymentSplit(file.payments).electronicCents;
    return [
      {
        day: row.day,
        incomeGapCents: row.incomeCents === null ? null : row.incomeCents - file.totalCents,
        cardGapCents:
          row.cardCents === null || file.payments.length === 0 ? null : row.cardCents - electronic,
      },
    ];
  });
}

/** Days where the closing and the file differ by at least `toleranceCents` (default 1 €). */
export function checksToReview(checks: CheckRow[], toleranceCents = 100): CheckRow[] {
  return checks.filter(
    (check) =>
      Math.abs(check.incomeGapCents ?? 0) >= toleranceCents ||
      Math.abs(check.cardGapCents ?? 0) >= toleranceCents,
  );
}

/**
 * The days of the period without a closing, from the first closing ever (`first`; none before the
 * app was in use) up to `today`.
 */
export function missingClosings(
  period: Period,
  rows: CashRow[],
  today: string,
  first: string | null,
): string[] {
  if (first === null) return [];
  const closed = new Set(rows.map((row) => row.day));
  return daysIn(period).filter((day) => day >= first && day <= today && !closed.has(day));
}

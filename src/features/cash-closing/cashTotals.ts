// The computed values of the cash closing (SPEC-cash-closing point 2), the same for the day page,
// the month summary and the export. Nothing here is stored: the server keeps only what was entered.
// To be checked one by one with the owner (Open Question 3).

import { addDays } from './cashDates';
import type { CashMonth, CashPreviousDay, CashValues } from './types';

/** Totale uscite: the sum of the day's expenses. */
export function expensesTotal(expenses: readonly { amountCents: number }[]): number {
  return expenses.reduce((sum, expense) => sum + expense.amountCents, 0);
}

/**
 * Totale positivo (column AC of the sheet): Fondo + Corrispettivi − Carte − Totale uscite, the cash
 * that should be in the till at the end of the day. A value not entered yet counts as 0.
 */
export function positiveTotal(values: CashValues, expensesCents: number): number {
  return (
    (values.fundCents ?? 0) +
    (values.corrispettiviCents ?? 0) -
    (values.cardCents ?? 0) -
    expensesCents
  );
}

/**
 * Entrate B (column B): today's Fondo − the previous day's Totale positivo, the difference between
 * the cash found in the morning and the one expected the evening before. Empty (null) when the
 * previous day has no closing or today's Fondo is not entered.
 */
export function entrateB(
  fundCents: number | null,
  previous: CashPreviousDay | null,
): number | null {
  if (previous === null || fundCents === null) return null;
  return fundCents - positiveTotal(previous, previous.expensesCents);
}

export type CashMonthRow = CashValues & {
  day: string;
  expensesCents: number;
  positiveCents: number;
  entrateBCents: number | null;
};

export type CashMonthSummary = {
  rows: CashMonthRow[];
  totals: { corrispettiviCents: number; cardCents: number; expensesCents: number };
};

/** The days of the month with a closing (the day before the 1st only feeds Entrate B), and totals. */
export function monthSummary(month: CashMonth): CashMonthSummary {
  const expensesByDay = new Map<string, number>();
  for (const expense of month.expenses) {
    expensesByDay.set(expense.day, (expensesByDay.get(expense.day) ?? 0) + expense.amountCents);
  }
  const byDay = new Map(month.days.map((day) => [day.day, day]));
  const prefix = month.month.slice(0, 7);

  const rows = month.days
    .filter((day) => day.day.startsWith(prefix))
    .map((day): CashMonthRow => {
      const expensesCents = expensesByDay.get(day.day) ?? 0;
      const before = byDay.get(addDays(day.day, -1));
      const previous = before
        ? { ...before, expensesCents: expensesByDay.get(before.day) ?? 0 }
        : null;
      return {
        day: day.day,
        fundCents: day.fundCents,
        corrispettiviCents: day.corrispettiviCents,
        cardCents: day.cardCents,
        expensesCents,
        positiveCents: positiveTotal(day, expensesCents),
        entrateBCents: entrateB(day.fundCents, previous),
      };
    });

  return {
    rows,
    totals: {
      corrispettiviCents: rows.reduce((sum, row) => sum + (row.corrispettiviCents ?? 0), 0),
      cardCents: rows.reduce((sum, row) => sum + (row.cardCents ?? 0), 0),
      expensesCents: rows.reduce((sum, row) => sum + row.expensesCents, 0),
    },
  };
}

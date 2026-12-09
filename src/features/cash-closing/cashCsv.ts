// The month's export (SPEC-cash-closing point 7): the columns of the "Corrispettivi" sheet, one row
// per day with a closing. Same file format as `export` (csv.ts: BOM, ';', CRLF, formula guard on free
// text) and the same euro cells (no € sign, no thousands separator).

import { guardFormula, toCsv } from '../export/csv';
import { centsToEuroCell } from '../export/formatExport';
import { monthSummary } from './cashTotals';
import type { CashEntity, CashMonth } from './types';

function euro(cents: number | null): string {
  return cents === null ? '' : centsToEuroCell(cents);
}

/** "2026-12-01" → "01/12/2026", as Excel in Italian reads a date. */
function dateCell(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

/**
 * The entity columns: suppliers, then people, in the order they were added (the server's order).
 * An inactive entity has a column only if it has expenses in the month.
 */
function entityColumns(month: CashMonth): CashEntity[] {
  const prefix = month.month.slice(0, 7);
  const used = new Set(
    month.expenses
      .filter((expense) => expense.day.startsWith(prefix) && expense.entityId !== null)
      .map((expense) => expense.entityId),
  );
  const shown = month.entities.filter((entity) => entity.active || used.has(entity.id));
  return [
    ...shown.filter((entity) => entity.kind === 'supplier'),
    ...shown.filter((entity) => entity.kind === 'person'),
  ];
}

export function buildCashMonthCsv(month: CashMonth): string {
  const entities = entityColumns(month);
  const header = [
    'Data',
    'Entrate B',
    'Corrispettivi',
    ...entities.map((entity) => guardFormula(entity.name)),
    'Altro importo',
    'Altro descrizione',
    'Fondo',
    'Carta',
    'Totale positivo',
    'Totale negativo',
  ];

  const rows = monthSummary(month).rows.map((row) => {
    const expenses = month.expenses.filter((expense) => expense.day === row.day);
    const byEntity = new Map<string, number>();
    let otherCents = 0;
    const otherDescriptions: string[] = [];
    for (const expense of expenses) {
      if (expense.entityId === null) {
        otherCents += expense.amountCents;
        if (expense.description) otherDescriptions.push(expense.description);
      } else {
        byEntity.set(expense.entityId, (byEntity.get(expense.entityId) ?? 0) + expense.amountCents);
      }
    }
    return [
      dateCell(row.day),
      euro(row.entrateBCents),
      euro(row.corrispettiviCents),
      ...entities.map((entity) => euro(byEntity.get(entity.id) ?? null)),
      otherCents > 0 ? euro(otherCents) : '',
      guardFormula(otherDescriptions.join(' / ')),
      euro(row.fundCents),
      euro(row.cardCents),
      euro(row.positiveCents),
      euro(row.expensesCents),
    ];
  });

  return toCsv(header, rows);
}

/** cashMonthFileName("2026-12") → "enjoy-chiusura-cassa-2026-12.csv". */
export function cashMonthFileName(month: string): string {
  return `enjoy-chiusura-cassa-${month}.csv`;
}

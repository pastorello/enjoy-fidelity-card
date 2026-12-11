import { formatCents } from '../../shared/format';
import { formatDayLong } from '../cash-closing/cashDates';
import type { CashRow, CashSummary, CheckRow, ExpenseTotal, WeekdayCash } from './cashStats';

// "Da notare": the few facts an owner would look for first, in words. Pure, tested in
// insights.test.ts. Each fact names its numbers, so it reads the same without the charts.

export type Insight = { key: string; text: string; tone: 'neutral' | 'good' | 'warning' };

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

const WEEKDAY_NAMES: Record<string, string> = {
  Lun: 'il lunedì',
  Mar: 'il martedì',
  Mer: 'il mercoledì',
  Gio: 'il giovedì',
  Ven: 'il venerdì',
  Sab: 'il sabato',
  Dom: 'la domenica',
};

export function insights(input: {
  multi: boolean;
  rows: CashRow[];
  now: CashSummary;
  before: CashSummary;
  expenses: ExpenseTotal[];
  weekdays: WeekdayCash[];
  toReview: CheckRow[];
  missing: string[];
  /** Days with a closing but no till file. */
  withoutFile: number;
}): Insight[] {
  const { multi, rows, now, before, expenses, weekdays, toReview, missing, withoutFile } = input;
  const list: Insight[] = [];

  const withIncome = rows.filter((row) => row.incomeCents !== null);
  if (multi && withIncome.length >= 3) {
    const sorted = withIncome.toSorted((a, b) => (b.incomeCents ?? 0) - (a.incomeCents ?? 0));
    const best = sorted[0];
    const worst = sorted.at(-1);
    if (best && worst) {
      list.push({
        key: 'best',
        tone: 'neutral',
        text: `Giorno migliore ${formatDayLong(best.day)} con ${formatCents(best.incomeCents ?? 0)}; il più debole ${formatDayLong(worst.day)} con ${formatCents(worst.incomeCents ?? 0)}.`,
      });
    }
  }

  if (now.expenseShare !== null) {
    const was = before.expenseShare;
    const trend = was === null ? '' : ` (${percent(was)} nel periodo di confronto)`;
    list.push({
      key: 'share',
      tone: was !== null && now.expenseShare > was + 0.05 ? 'warning' : 'neutral',
      text: `Le uscite di cassa sono il ${percent(now.expenseShare)} dell’incasso${trend}.`,
    });
  }

  const top = expenses[0];
  if (top) {
    list.push({
      key: 'top-expense',
      tone: 'neutral',
      text: `La spesa più alta è ${top.name}: ${formatCents(top.totalCents)}${top.count > 1 ? ` in ${top.count} pagamenti` : ''}, il ${percent(top.share)} delle uscite.`,
    });
  }

  if (multi) {
    const ranked = weekdays
      .filter((day) => day.incomeCents !== null && day.days >= 2)
      .toSorted((a, b) => (b.incomeCents ?? 0) - (a.incomeCents ?? 0));
    const best = ranked[0];
    if (best && ranked.length >= 3) {
      list.push({
        key: 'weekday',
        tone: 'neutral',
        text: `Si incassa di più ${WEEKDAY_NAMES[best.label] ?? best.label}: ${formatCents(best.incomeCents ?? 0)} in media.`,
      });
    }
  }

  if (!multi) {
    const row = rows[0];
    if (row && row.entrateBCents !== null && row.entrateBCents !== 0) {
      list.push({
        key: 'entrate-b',
        tone: 'neutral',
        text: `Entrate B del giorno: ${formatCents(row.entrateBCents)} tra il fondo del mattino e la cassa attesa la sera prima.`,
      });
    }
  }

  if (toReview.length > 0) {
    list.push({
      key: 'checks',
      tone: 'warning',
      text:
        toReview.length === 1
          ? 'In 1 giorno la chiusura non torna con il file della cassa: vedi Quadratura in Entrate.'
          : `In ${toReview.length} giorni la chiusura non torna con il file della cassa: vedi Quadratura in Entrate.`,
    });
  }

  if (multi && missing.length > 0) {
    list.push({
      key: 'missing',
      tone: 'warning',
      text:
        missing.length === 1
          ? 'Manca 1 chiusura di cassa nel periodo.'
          : `Mancano ${missing.length} chiusure di cassa nel periodo.`,
    });
  }

  if (withoutFile > 0) {
    list.push({
      key: 'files',
      tone: 'neutral',
      text:
        withoutFile === 1
          ? '1 giorno con la chiusura non ha il file delle vendite: caricalo per vedere prodotti e reparti.'
          : `${withoutFile} giorni con la chiusura non hanno il file delle vendite: caricali per vedere prodotti e reparti.`,
    });
  }

  return list;
}

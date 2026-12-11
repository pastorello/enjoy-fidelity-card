import { addDays, formatDayShort, formatMonth } from '../cash-closing/cashDates';
import type { CashRange } from '../cash-closing/types';
import {
  comparisonPeriod,
  summarize,
  trendSeries,
  type Period,
  type SeriesPoint,
  type Summary,
} from '../sales/salesStats';
import type { SalesRange } from '../sales/types';
import {
  cashRows,
  cashSeries,
  checksToReview,
  expenseTotals,
  missingClosings,
  summarizeCash,
  tillChecks,
  weekdayCash,
  type CashPoint,
  type CashRow,
  type CashSummary,
  type CheckRow,
  type ExpenseTotal,
  type WeekdayCash,
} from './cashStats';

// Everything the four tabs of Statistiche read, computed once per period from the server's ranges.

export type StatisticsData = {
  period: Period;
  cash: { current: CashRange; previous: CashRange; context: CashRange | null };
  sales: { current: SalesRange; previous: SalesRange; context: SalesRange | null };
};

export type Derived = {
  period: Period;
  compared: Period;
  /** "vs mar 2 dic", "vs mese prima"… */
  versus: string;
  multi: boolean;
  rows: CashRow[];
  previousRows: CashRow[];
  now: CashSummary;
  before: CashSummary;
  /** Day view: the 14 days up to the day; otherwise the period. */
  series: CashPoint[];
  seriesTitle: string;
  salesNow: Summary;
  salesBefore: Summary;
  salesSeries: SeriesPoint[];
  expenses: ExpenseTotal[];
  weekdays: WeekdayCash[];
  checks: CheckRow[];
  toReview: CheckRow[];
  missing: string[];
  /** Days with a closing but without the till's file. */
  withoutFile: number;
  today: string;
};

/** "mar 2" for a day key, "dicembre 2026" for a month key ("2026-12"). */
export function slotName(key: string): string {
  return key.length === 7 ? formatMonth(key) : formatDayShort(key);
}

function versusText(period: Period, compared: Period): string {
  if (period.kind === 'day') return `vs ${formatDayShort(compared.from)}`;
  if (period.kind === 'week') return 'vs settimana prima';
  if (period.kind === 'month') return 'vs mese prima';
  return 'vs anno prima';
}

/** The 14 days up to `day`, as a period whose series has one point per day. */
export function contextPeriod(day: string): Period {
  return { kind: 'month', from: addDays(day, -13), to: day };
}

export function derive(data: StatisticsData, today: string): Derived {
  const { period } = data;
  const compared = comparisonPeriod(period);
  const multi = period.kind !== 'day';
  const rows = cashRows(data.cash.current, period);
  const previousRows = cashRows(data.cash.previous, compared);
  const seriesPeriod = multi ? period : contextPeriod(period.from);
  const seriesRange = data.cash.context ?? data.cash.current;
  const salesSeriesRange = data.sales.context ?? data.sales.current;
  const checks = tillChecks(rows, data.sales.current.days);
  const files = new Set(data.sales.current.days.map((day) => day.day));
  return {
    period,
    compared,
    versus: versusText(period, compared),
    multi,
    rows,
    previousRows,
    now: summarizeCash(rows),
    before: summarizeCash(previousRows),
    series: cashSeries(seriesPeriod, cashRows(seriesRange, seriesPeriod)),
    seriesTitle: multi
      ? period.kind === 'year'
        ? 'mese per mese'
        : 'giorno per giorno'
      : 'negli ultimi 14 giorni',
    salesNow: summarize(data.sales.current.days),
    salesBefore: summarize(data.sales.previous.days),
    salesSeries: trendSeries(seriesPeriod, salesSeriesRange.days),
    expenses: expenseTotals(data.cash.current, period, {
      range: data.cash.previous,
      period: compared,
    }),
    weekdays: weekdayCash(rows),
    checks,
    toReview: checksToReview(checks),
    missing: missingClosings(period, rows, today, data.cash.current.first),
    withoutFile: rows.filter((row) => !files.has(row.day)).length,
    today,
  };
}

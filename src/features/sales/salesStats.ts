import { addDays, addMonths } from '../cash-closing/cashDates';
import { productLabel } from './parseSalesReport';
import type { SalesDay, SalesPayment, SalesProductTotal, SalesRange } from './types';

// What the sales dashboard computes from the stored days: periods, totals, comparisons, series.
// Pure functions on ISO days ("2026-11-25"), tested in salesStats.test.ts.

export type PeriodKind = 'day' | 'week' | 'month' | 'year';

export type Period = { kind: PeriodKind; from: string; to: string };

export function weekday(day: string): number {
  // 0 = Monday … 6 = Sunday.
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** The period of `kind` that holds `day`: weeks run Monday to Sunday. */
export function periodOf(kind: PeriodKind, day: string): Period {
  if (kind === 'day') return { kind, from: day, to: day };
  if (kind === 'week') {
    const from = addDays(day, -weekday(day));
    return { kind, from, to: addDays(from, 6) };
  }
  if (kind === 'month') {
    const from = `${day.slice(0, 7)}-01`;
    return { kind, from, to: addDays(`${addMonths(day.slice(0, 7), 1)}-01`, -1) };
  }
  return { kind, from: `${day.slice(0, 4)}-01-01`, to: `${day.slice(0, 4)}-12-31` };
}

/** The period before (`step` -1) or after (+1). */
export function shiftPeriod(period: Period, step: -1 | 1): Period {
  if (period.kind === 'day') return periodOf('day', addDays(period.from, step));
  if (period.kind === 'week') return periodOf('week', addDays(period.from, 7 * step));
  if (period.kind === 'month') {
    return periodOf('month', `${addMonths(period.from.slice(0, 7), step)}-01`);
  }
  return periodOf('year', `${Number(period.from.slice(0, 4)) + step}-01-01`);
}

/**
 * What the period is compared with: the same weekday a week before for a day (a Tuesday is
 * compared with a Tuesday), the period before otherwise.
 */
export function comparisonPeriod(period: Period): Period {
  return period.kind === 'day'
    ? periodOf('day', addDays(period.from, -7))
    : shiftPeriod(period, -1);
}

export function daysIn(period: Period): string[] {
  const days: string[] = [];
  for (let day = period.from; day <= period.to; day = addDays(day, 1)) days.push(day);
  return days;
}

const dayFormat = new Intl.DateTimeFormat('it-IT', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const shortFormat = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const monthFormat = new Intl.DateTimeFormat('it-IT', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthShortFormat = new Intl.DateTimeFormat('it-IT', { month: 'short', timeZone: 'UTC' });

function utc(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

/** "martedì 25 novembre 2026", "24 nov – 30 nov 2026", "novembre 2026", "2026". */
export function periodLabel(period: Period): string {
  if (period.kind === 'day') return dayFormat.format(utc(period.from));
  if (period.kind === 'week') {
    return `${shortFormat.format(utc(period.from))} – ${shortFormat.format(utc(period.to))} ${period.to.slice(0, 4)}`;
  }
  if (period.kind === 'month') return monthFormat.format(utc(period.from));
  return period.from.slice(0, 4);
}

/** "nov", for the bars of a year. */
export function monthShortLabel(month: string): string {
  return monthShortFormat.format(utc(`${month}-01`));
}

/** "25", "mar 25": the label under a day's bar. */
export function dayNumberLabel(day: string): string {
  return String(Number(day.slice(8, 10)));
}

export const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'] as const;

// Payments --------------------------------------------------------------------------------------

function isCash(method: string): boolean {
  return /contant/i.test(method);
}

function isTotalRow(method: string): boolean {
  return /^totale\b/i.test(method.trim());
}

/**
 * Cash and electronic takings of a day. "TOTALE CONTANTI" already sums the cash rows under it
 * ("CONTANTI SCONTRINATI", …): it is used when present, otherwise the cash rows are summed.
 * Every other method (ELETTRONICO, buoni, …) counts as electronic.
 */
function sumPayments(list: SalesPayment[], key: 'totalCents' | 'transactions'): number {
  return list.reduce((total, p) => total + p[key], 0);
}

export function paymentSplit(payments: SalesPayment[]): {
  cashCents: number;
  electronicCents: number;
  cashCount: number;
  electronicCount: number;
} {
  const totals = payments.filter((p) => isTotalRow(p.method) && isCash(p.method));
  const cashRows = totals.length > 0 ? totals : payments.filter((p) => isCash(p.method));
  const electronic = payments.filter((p) => !isCash(p.method) && !isTotalRow(p.method));
  return {
    cashCents: sumPayments(cashRows, 'totalCents'),
    electronicCents: sumPayments(electronic, 'totalCents'),
    cashCount: sumPayments(cashRows, 'transactions'),
    electronicCount: sumPayments(electronic, 'transactions'),
  };
}

// Totals ----------------------------------------------------------------------------------------

export type Summary = {
  /** Days with a report. */
  days: number;
  totalCents: number;
  orders: number;
  /** Takings per day with a report (null without days). */
  dailyCents: number | null;
  /** Average receipt ("scontrino medio"), null without orders. */
  ticketCents: number | null;
  cashCents: number;
  electronicCents: number;
  /** Share of the takings paid electronically, 0–1 (null without payments). */
  electronicShare: number | null;
};

export function summarize(days: SalesDay[]): Summary {
  let totalCents = 0;
  let orders = 0;
  let cashCents = 0;
  let electronicCents = 0;
  for (const day of days) {
    totalCents += day.totalCents;
    orders += day.orders;
    const split = paymentSplit(day.payments);
    cashCents += split.cashCents;
    electronicCents += split.electronicCents;
  }
  const paid = cashCents + electronicCents;
  return {
    days: days.length,
    totalCents,
    orders,
    dailyCents: days.length > 0 ? Math.round(totalCents / days.length) : null,
    ticketCents: orders > 0 ? Math.round(totalCents / orders) : null,
    cashCents,
    electronicCents,
    electronicShare: paid > 0 ? electronicCents / paid : null,
  };
}

/** The relative change from `before` to `now` (0.12 = +12%), null when it cannot be told. */
export function change(now: number | null, before: number | null): number | null {
  if (now === null || before === null || before <= 0) return null;
  return (now - before) / before;
}

// Departments -----------------------------------------------------------------------------------

export type DepartmentTotal = {
  name: string;
  revenueCents: number;
  items: number;
  /** Share of the departments' takings, 0–1. */
  share: number;
  /** Takings in the comparison period (null when the department was not there). */
  previousCents: number | null;
};

/** The departments summed over the days, by takings; groups only when a day lists no department. */
function sumDepartments(list: SalesDay[]) {
  const totals = new Map<string, { revenueCents: number; items: number }>();
  for (const day of list) {
    const departments = day.departments.filter((d) => d.level === 'department');
    const rows = departments.length > 0 ? departments : day.departments;
    for (const row of rows) {
      const found = totals.get(row.name) ?? { revenueCents: 0, items: 0 };
      found.revenueCents += row.revenueCents;
      found.items += row.items;
      totals.set(row.name, found);
    }
  }
  return totals;
}

export function departmentTotals(days: SalesDay[], previous: SalesDay[] = []): DepartmentTotal[] {
  const now = sumDepartments(days);
  const before = sumDepartments(previous);
  const all = [...now.values()].reduce((total, row) => total + Math.max(0, row.revenueCents), 0);
  return [...now.entries()]
    .map(([name, row]) => ({
      name,
      revenueCents: row.revenueCents,
      items: row.items,
      share: all > 0 ? Math.max(0, row.revenueCents) / all : 0,
      previousCents: before.get(name)?.revenueCents ?? null,
    }))
    .toSorted((a, b) => b.revenueCents - a.revenueCents || a.name.localeCompare(b.name, 'it'));
}

// Series ----------------------------------------------------------------------------------------

export type SeriesPoint = {
  key: string;
  label: string;
  /** null: no report for that day (or no day in that month). */
  totalCents: number | null;
  orders: number | null;
  ticketCents: number | null;
};

/** One point per day of the period, or per month for a year; days without a report are null. */
export function trendSeries(period: Period, days: SalesDay[]): SeriesPoint[] {
  const byDay = new Map(days.map((day) => [day.day, day]));
  if (period.kind === 'year') {
    const points: SeriesPoint[] = [];
    for (let month = 1; month <= 12; month += 1) {
      const key = `${period.from.slice(0, 4)}-${String(month).padStart(2, '0')}`;
      const inMonth = days.filter((day) => day.day.startsWith(key));
      const summary = summarize(inMonth);
      points.push({
        key,
        label: monthShortLabel(key),
        totalCents: inMonth.length > 0 ? summary.totalCents : null,
        orders: inMonth.length > 0 ? summary.orders : null,
        ticketCents: summary.ticketCents,
      });
    }
    return points;
  }
  return daysIn(period).map((key) => {
    const day = byDay.get(key);
    return {
      key,
      label: period.kind === 'week' ? (WEEKDAYS[weekday(key)] ?? '') : dayNumberLabel(key),
      totalCents: day ? day.totalCents : null,
      orders: day ? day.orders : null,
      ticketCents: day && day.orders > 0 ? Math.round(day.totalCents / day.orders) : null,
    };
  });
}

export type WeekdayAverage = {
  label: (typeof WEEKDAYS)[number];
  /** Average takings of that weekday, null without a report on one. */
  averageCents: number | null;
  days: number;
};

/** The average takings of each weekday, Monday first. */
export function weekdayAverages(days: SalesDay[]): WeekdayAverage[] {
  return WEEKDAYS.map((label, index) => {
    const on = days.filter((day) => weekday(day.day) === index);
    const total = on.reduce((sum, day) => sum + day.totalCents, 0);
    return {
      label,
      averageCents: on.length > 0 ? Math.round(total / on.length) : null,
      days: on.length,
    };
  });
}

// Products --------------------------------------------------------------------------------------

export type ProductRow = SalesProductTotal & { label: string; averageCents: number | null };

export function productRows(products: SalesProductTotal[]): ProductRow[] {
  return products.map((product) => ({
    ...product,
    label: productLabel(product.name),
    averageCents: product.quantity > 0 ? Math.round(product.revenueCents / product.quantity) : null,
  }));
}

export function topProducts(
  products: SalesProductTotal[],
  by: 'revenue' | 'quantity',
  count = 10,
): ProductRow[] {
  return productRows(products)
    .toSorted((a, b) =>
      by === 'revenue'
        ? b.revenueCents - a.revenueCents || b.quantity - a.quantity
        : b.quantity - a.quantity || b.revenueCents - a.revenueCents,
    )
    .slice(0, count);
}

/** How many products, the best first, make `share` (0.8) of the products' takings. */
export function paretoCount(products: SalesProductTotal[], share = 0.8): number {
  const sorted = products.map((p) => p.revenueCents).toSorted((a, b) => b - a);
  const total = sorted.reduce((sum, cents) => sum + Math.max(0, cents), 0);
  if (total <= 0) return 0;
  let running = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    running += Math.max(0, sorted[i] ?? 0);
    if (running >= total * share) return i + 1;
  }
  return sorted.length;
}

export type ProductMove = {
  label: string;
  nowCents: number;
  beforeCents: number;
  deltaCents: number;
};

/**
 * The products whose takings grew or fell the most against the comparison period, compared per
 * day with a report so a period with fewer uploads is not a fall. Only products above 1% of the
 * takings in one of the two periods, so a single extra item is not news.
 */
export function productMoves(
  now: SalesRange,
  before: SalesRange,
  count = 5,
): { up: ProductMove[]; down: ProductMove[] } {
  const nowDays = now.days.length;
  const beforeDays = before.days.length;
  if (nowDays === 0 || beforeDays === 0) return { up: [], down: [] };
  const scale = nowDays / beforeDays;
  const previous = new Map(before.products.map((p) => [p.name, p.revenueCents * scale]));
  const names = new Set([...now.products.map((p) => p.name), ...previous.keys()]);
  const current = new Map(now.products.map((p) => [p.name, p.revenueCents]));
  const total = now.products.reduce((sum, p) => sum + Math.max(0, p.revenueCents), 0);
  const floor = total * 0.01;
  const moves: ProductMove[] = [];
  for (const name of names) {
    const nowCents = current.get(name) ?? 0;
    const beforeCents = Math.round(previous.get(name) ?? 0);
    if (Math.max(nowCents, beforeCents) < floor) continue;
    moves.push({
      label: productLabel(name),
      nowCents,
      beforeCents,
      deltaCents: nowCents - beforeCents,
    });
  }
  const up = moves
    .filter((m) => m.deltaCents > 0)
    .toSorted((a, b) => b.deltaCents - a.deltaCents)
    .slice(0, count);
  const down = moves
    .filter((m) => m.deltaCents < 0)
    .toSorted((a, b) => a.deltaCents - b.deltaCents)
    .slice(0, count);
  return { up, down };
}

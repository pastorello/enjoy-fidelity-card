// Calendar days of the cash closing: ISO strings ("2026-12-09") on the bar's clock (Europe/Rome).
// Arithmetic runs on UTC midnights, so no device time zone or summer time can shift a day.

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;

const romeParts = new Intl.DateTimeFormat('en-GB', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Europe/Rome',
});

function toUtc(day: string): Date {
  const match = DAY.exec(day);
  if (!match) throw new RangeError(`not a day: ${day}`);
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function fromUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Today in Rome: romeToday(2026-12-09T23:30Z) → "2026-12-10". */
export function romeToday(now: Date = new Date()): string {
  const parts = romeParts.formatToParts(now);
  const part = (type: 'year' | 'month' | 'day') => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * The last day a closing can be written: tomorrow in Rome, so the staff can set the next morning's
 * Fondo at the evening closing (owner's request of 2026-12-11, at most one day ahead).
 */
export function lastCashDay(now: Date = new Date()): string {
  return addDays(romeToday(now), 1);
}

/** Whether `value` is a real calendar day written as YYYY-MM-DD. */
export function isDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  return fromUtc(toUtc(value)) === value;
}

/** Whether `value` is a month written as YYYY-MM. */
export function isMonth(value: string): boolean {
  const match = MONTH.exec(value);
  return match !== null && Number(match[2]) >= 1 && Number(match[2]) <= 12;
}

export function addDays(day: string, count: number): string {
  const date = toUtc(day);
  date.setUTCDate(date.getUTCDate() + count);
  return fromUtc(date);
}

export function addMonths(month: string, count: number): string {
  const date = toUtc(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return fromUtc(date).slice(0, 7);
}

/** monthOf("2026-12-09") → "2026-12". */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

const longFormat = new Intl.DateTimeFormat('it-IT', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const shortFormat = new Intl.DateTimeFormat('it-IT', {
  weekday: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const monthFormat = new Intl.DateTimeFormat('it-IT', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "mercoledì 9 dicembre 2026". */
export function formatDayLong(day: string): string {
  return longFormat.format(toUtc(day));
}

/** "mer 9", for the rows of the month summary. */
export function formatDayShort(day: string): string {
  return shortFormat.format(toUtc(day));
}

/** "dicembre 2026". */
export function formatMonth(month: string): string {
  return monthFormat.format(toUtc(`${month}-01`));
}

import type {
  SalesChannel,
  SalesDepartment,
  SalesPayment,
  SalesProduct,
  SalesReport,
} from './types';

// The till's daily report ("Statistiche Vendite - 25 novembre 2026"), read from the rows of its
// first sheet: Riepilogo, Statistiche per Reparto, per Gruppo di reparti, Pagamenti, per tipo
// vendita (orders and takings) and the products ranked by quantity. Amounts are written "€1.234,56".

export type SalesParseError = 'no-title' | 'not-one-day' | 'no-total' | 'bad-number';

export class SalesReportError extends Error {
  readonly reason: SalesParseError;

  constructor(reason: SalesParseError, detail: string) {
    super(`Not a daily sales report (${detail})`);
    this.name = 'SalesReportError';
    this.reason = reason;
  }
}

type Row = (string | null)[];

const MONTHS = [
  'gennaio',
  'febbraio',
  'marzo',
  'aprile',
  'maggio',
  'giugno',
  'luglio',
  'agosto',
  'settembre',
  'ottobre',
  'novembre',
  'dicembre',
];

function cell(row: Row | undefined, index: number): string {
  return (row?.[index] ?? '').trim();
}

function key(text: string): string {
  return text.trim().toLocaleLowerCase('it-IT').replaceAll(/\s+/g, ' ');
}

/** "€1.234,56", "-€ 2,00", "12,5" or a stored number "309.72" → cents. */
export function parseEuroCents(text: string): number {
  let clean = text.replaceAll(/[€\s ]/g, '');
  const negative = clean.startsWith('-');
  if (negative) clean = clean.slice(1);
  let euros: string;
  let decimals: string;
  if (clean.includes(',')) {
    [euros = '', decimals = ''] = clean.replaceAll('.', '').split(',');
  } else if (/^\d+\.\d{1,2}$/.test(clean)) {
    [euros = '', decimals = ''] = clean.split('.');
  } else {
    euros = clean.replaceAll('.', '');
    decimals = '';
  }
  if (!/^\d+$/.test(euros) || !/^\d{0,2}$/.test(decimals)) {
    throw new SalesReportError('bad-number', `amount "${text}"`);
  }
  const cents = Number(euros) * 100 + Number(decimals.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) throw new SalesReportError('bad-number', `amount "${text}"`);
  return negative ? -cents : cents;
}

/** "87", "1.234" (grouped) or a stored number "87" → 87. */
export function parseCount(text: string): number {
  const clean = text.replaceAll(/[\s ]/g, '');
  if (/^\d{1,3}(\.\d{3})+$/.test(clean)) return Number(clean.replaceAll('.', ''));
  if (/^\d+$/.test(clean)) return Number(clean);
  throw new SalesReportError('bad-number', `count "${text}"`);
}

/** A quantity: "75", "1,5" or a stored "1.5" (products sold by weight). Three decimals at most. */
export function parseQuantity(text: string): number {
  const clean = text.replaceAll(/[\s ]/g, '');
  if (/^\d+([.,]\d{1,3})?$/.test(clean)) return Number(clean.replace(',', '.'));
  if (/^\d{1,3}(\.\d{3})+(,\d{1,3})?$/.test(clean)) {
    return Number(clean.replaceAll('.', '').replace(',', '.'));
  }
  throw new SalesReportError('bad-number', `quantity "${text}"`);
}

/** "Statistiche Vendite - 25 novembre 2026 (Escluso Cestino)" → "2026-11-25". */
export function parseReportDay(title: string): string {
  const dates = [...key(title).matchAll(/(\d{1,2}) ([a-zà]+) (\d{4})/g)];
  if (dates.length === 0) throw new SalesReportError('no-title', `title "${title}"`);
  const days = new Set(
    dates.map((match) => {
      const month = MONTHS.indexOf(match[2] ?? '');
      if (month < 0) throw new SalesReportError('no-title', `month "${match[2]}"`);
      const iso = `${match[3]}-${String(month + 1).padStart(2, '0')}-${(match[1] ?? '').padStart(2, '0')}`;
      const check = new Date(`${iso}T00:00:00Z`);
      if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== iso) {
        throw new SalesReportError('no-title', `date "${match[0]}"`);
      }
      return iso;
    }),
  );
  // A report "dal 1 al 7 dicembre" covers more days: the dashboard needs one day per report.
  if (days.size !== 1 || /\b(dal|al)\b/.test(key(title))) {
    throw new SalesReportError('not-one-day', `title "${title}"`);
  }
  return [...days][0] ?? '';
}

/** The first cell of the header rows of the report's tables. */
const HEADERS = new Set(['reparto', 'gruppo', 'metodo', 'tipo vendita', '#']);

/** The rows after the header row at `start`, up to the first row that is not a data row. */
function tableRows(rows: Row[], start: number, isData: (row: Row) => boolean): Row[] {
  const found: Row[] = [];
  for (let i = start + 1; i < rows.length; i += 1) {
    const row = rows[i] ?? [];
    // A table ends at its "Totale" row, at a row that is not data or at the next header.
    if (!isData(row) || key(cell(row, 0)) === 'totale' || HEADERS.has(key(cell(row, 0)))) break;
    found.push(row);
  }
  return found;
}

/** A data row: a name in A and a value in B (a section title has A only). */
function hasValues(row: Row): boolean {
  return cell(row, 0) !== '' && cell(row, 1) !== '';
}

function departments(rows: Row[], start: number, level: SalesDepartment['level']) {
  return tableRows(rows, start, hasValues).map((row): SalesDepartment => ({
    level,
    name: cell(row, 0),
    revenueCents: parseEuroCents(cell(row, 1)),
    items: parseQuantity(cell(row, 3) || '0'),
    orders: parseCount(cell(row, 5) || '0'),
  }));
}

/** Reads the rows of the report's sheet. Throws `SalesReportError` when it is not one. */
export function parseSalesReport(rows: Row[]): SalesReport {
  const titleRow = rows.find((row) => key(cell(row, 0)).startsWith('statistiche vendite'));
  if (!titleRow) throw new SalesReportError('no-title', 'no "Statistiche Vendite" row');
  const day = parseReportDay(cell(titleRow, 0));

  let totalCents: number | null = null;
  let orders: number | null = null;
  const report: Omit<SalesReport, 'day' | 'totalCents' | 'orders'> = {
    departments: [],
    payments: [],
    channels: [],
    products: [],
  };
  const channels = new Map<string, SalesChannel>();
  const channel = (name: string) => {
    let found = channels.get(name);
    if (!found) {
      found = { name, orders: 0, revenueCents: 0 };
      channels.set(name, found);
    }
    return found;
  };

  rows.forEach((row, index) => {
    const first = key(cell(row, 0));
    const second = key(cell(row, 1));
    if (first === 'vendite totali' && second !== '') totalCents = parseEuroCents(cell(row, 1));
    else if (first === 'numero ordini' && second !== '') orders = parseCount(cell(row, 1));
    else if (first === 'reparto' && second === 'vendite') {
      report.departments.push(...departments(rows, index, 'department'));
    } else if (first === 'gruppo' && second === 'vendite') {
      report.departments.push(...departments(rows, index, 'group'));
    } else if (first === 'metodo' && second === 'transazioni') {
      report.payments.push(
        ...tableRows(rows, index, hasValues).map((data): SalesPayment => ({
          method: cell(data, 0),
          transactions: parseCount(cell(data, 1)),
          totalCents: parseEuroCents(cell(data, 2)),
        })),
      );
    } else if (first === 'tipo vendita' && second.startsWith('n')) {
      for (const data of tableRows(rows, index, hasValues)) {
        channel(cell(data, 0)).orders = parseCount(cell(data, 1));
      }
    } else if (first === 'tipo vendita' && second === 'incasso') {
      for (const data of tableRows(rows, index, hasValues)) {
        channel(cell(data, 0)).revenueCents = parseEuroCents(cell(data, 1));
      }
    } else if (first === '#' && second === 'prodotto') {
      const productRows = tableRows(rows, index, (data) => cell(data, 1) !== '');
      report.products.push(
        ...productRows.map((data, position): SalesProduct => ({
          position: position + 1,
          // The till breaks long names over two lines: kept as written, shown on one.
          name: (data[1] ?? '').trim().replaceAll(/\r\n?/g, '\n'),
          quantity: parseQuantity(cell(data, 2) || '0'),
          revenueCents: parseEuroCents(cell(data, 3) || '0'),
        })),
      );
    }
  });

  if (totalCents === null || orders === null) {
    throw new SalesReportError('no-total', 'no "Vendite Totali" or "Numero Ordini"');
  }
  return { day, totalCents, orders, ...report, channels: [...channels.values()] };
}

/** "DECAFFEINATO\nCAFFE’" → "DECAFFEINATO / CAFFE’": a product name on one line. */
export function productLabel(name: string): string {
  return name
    .split('\n')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' / ');
}

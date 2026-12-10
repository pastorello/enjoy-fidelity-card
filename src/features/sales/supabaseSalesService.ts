import { ServerFaultError, serverFaultFor } from '../../lib/serverFault';
import { getSupabase } from '../../lib/supabase';
import type {
  SalesBounds,
  SalesChannel,
  SalesDay,
  SalesDepartment,
  SalesImportStatus,
  SalesPayment,
  SalesProductTotal,
  SalesRange,
  SalesReport,
  SalesService,
  SalesWriteError,
} from './types';

// The only module that calls the sales RPCs (scripts/salesBoundary.test.ts).

type Answer = {
  data: unknown;
  error: { code?: string; message?: string } | null;
  status?: number;
};

/** The SQLSTATEs of the sales RPCs (`*_sales.sql`); the boundary test checks they are all here. */
export const SALES_ERRCODES: Readonly<Record<string, SalesWriteError>> = {
  '42501': 'forbidden',
  '22023': 'invalid',
  '23514': 'invalid',
  ES001: 'future-day',
};

/** Raised by a read with no usable answer; the screens word it as a connection problem. */
class SalesLoadError extends Error {
  constructor(reason: string) {
    super(`Sales not loaded (${reason})`);
    this.name = 'SalesLoadError';
  }
}

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rows(value: unknown): Row[] {
  if (!Array.isArray(value) || !value.every(isRow)) throw new SalesLoadError('unexpected rows');
  return value;
}

function text(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== 'string') throw new SalesLoadError(`unexpected ${key}`);
  return value;
}

function integer(row: Row, key: string): number {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new SalesLoadError(`unexpected ${key}`);
  }
  return value;
}

function decimal(row: Row, key: string): number {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SalesLoadError(`unexpected ${key}`);
  }
  return value;
}

function toDepartment(row: Row): SalesDepartment {
  const level = row.level;
  if (level !== 'department' && level !== 'group') throw new SalesLoadError('unexpected level');
  return {
    level,
    name: text(row, 'name'),
    revenueCents: integer(row, 'revenue_cents'),
    items: decimal(row, 'items'),
    orders: integer(row, 'orders'),
  };
}

function toPayment(row: Row): SalesPayment {
  return {
    method: text(row, 'method'),
    transactions: integer(row, 'transactions'),
    totalCents: integer(row, 'total_cents'),
  };
}

function toChannel(row: Row): SalesChannel {
  return {
    name: text(row, 'name'),
    orders: integer(row, 'orders'),
    revenueCents: integer(row, 'revenue_cents'),
  };
}

function toDay(row: Row): SalesDay {
  return {
    day: text(row, 'day'),
    totalCents: integer(row, 'total_cents'),
    orders: integer(row, 'orders'),
    departments: rows(row.departments).map(toDepartment),
    payments: rows(row.payments).map(toPayment),
    channels: rows(row.channels).map(toChannel),
    uploadedAt: text(row, 'uploaded_at'),
    uploadedBy: text(row, 'uploaded_by'),
  };
}

function toProduct(row: Row): SalesProductTotal {
  return {
    name: text(row, 'name'),
    quantity: decimal(row, 'quantity'),
    revenueCents: integer(row, 'revenue_cents'),
    days: integer(row, 'days'),
  };
}

/** Maps the jsonb of `get_sales_range`. */
export function toSalesRange(data: unknown): SalesRange {
  if (!isRow(data)) throw new SalesLoadError('unexpected range');
  return {
    from: text(data, 'from'),
    to: text(data, 'to'),
    days: rows(data.days).map(toDay),
    products: rows(data.products).map(toProduct),
  };
}

export function toSalesBounds(data: unknown): SalesBounds {
  if (data === null) return null;
  if (!isRow(data)) throw new SalesLoadError('unexpected bounds');
  return { first: text(data, 'first'), last: text(data, 'last'), count: integer(data, 'count') };
}

const STATUSES: readonly SalesImportStatus[] = ['created', 'replaced', 'unchanged', 'exists'];

/** The report as `import_sales_day` reads it (snake_case keys, see the migration). */
export function reportPayload(report: SalesReport): Record<string, unknown> {
  return {
    day: report.day,
    total_cents: report.totalCents,
    orders: report.orders,
    departments: report.departments.map((d) => ({
      level: d.level,
      name: d.name,
      revenue_cents: d.revenueCents,
      items: d.items,
      orders: d.orders,
    })),
    payments: report.payments.map((p) => ({
      method: p.method,
      transactions: p.transactions,
      total_cents: p.totalCents,
    })),
    channels: report.channels.map((c) => ({
      name: c.name,
      orders: c.orders,
      revenue_cents: c.revenueCents,
    })),
    products: report.products.map((p) => ({
      position: p.position,
      name: p.name,
      quantity: p.quantity,
      revenue_cents: p.revenueCents,
    })),
  };
}

async function call(fn: string, args: Record<string, unknown>): Promise<Answer | 'network'> {
  try {
    const answer: Answer = await getSupabase().schema('app').rpc(fn, args);
    // supabase-js answers a failed fetch with status 0 instead of throwing.
    if (answer.error && answer.status === 0) return 'network';
    return answer;
  } catch {
    return 'network';
  }
}

async function read<T>(fn: string, args: Record<string, unknown>, map: (data: unknown) => T) {
  const answer = await call(fn, args);
  if (answer === 'network') throw new SalesLoadError('network');
  if (answer.error) {
    const fault = serverFaultFor(answer.error, answer.status ?? 0);
    if (fault) throw new ServerFaultError(fault);
    throw new SalesLoadError(answer.error.code || 'unknown');
  }
  return map(answer.data);
}

export const supabaseSalesService: SalesService = {
  getBounds() {
    return read('get_sales_bounds', {}, toSalesBounds);
  },

  getRange(from, to) {
    return read('get_sales_range', { p_from: from, p_to: to }, toSalesRange);
  },

  async importReport(report, fileName, replace) {
    const answer = await call('import_sales_day', {
      p_report: reportPayload(report),
      p_file_name: fileName,
      p_replace: replace,
    });
    if (answer === 'network') return { ok: false, error: 'network' };
    if (answer.error) {
      const fault = serverFaultFor(answer.error, answer.status ?? 0);
      if (fault) throw new ServerFaultError(fault);
      const code = answer.error.code ?? '';
      return {
        ok: false,
        error: Object.hasOwn(SALES_ERRCODES, code)
          ? (SALES_ERRCODES[code] ?? 'unknown')
          : 'unknown',
      };
    }
    const data = answer.data;
    if (!isRow(data)) return { ok: false, error: 'unknown' };
    const status = STATUSES.find((known) => known === data.status);
    if (status === undefined || typeof data.day !== 'string')
      return { ok: false, error: 'unknown' };
    return { ok: true, status, day: data.day };
  },
};

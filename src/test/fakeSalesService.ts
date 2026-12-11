import { romeToday } from '../features/cash-closing/cashDates';
import type {
  SalesDay,
  SalesImportResult,
  SalesProductTotal,
  SalesReport,
  SalesService,
} from '../features/sales/types';

type Stored = { report: SalesReport; key: string; uploadedBy: string };

type Options = {
  /** Reports already stored. */
  reports?: SalesReport[];
  /** Today's day in Rome, for the future-day check (default: the real today). */
  today?: string;
  operatorName?: string;
};

/**
 * In-memory SalesService with the rules of the import RPC (SPEC-sales): the same report again is
 * 'unchanged', a different one for a stored day is 'exists' unless `replace`.
 */
export function createFakeSalesService(options: Options = {}) {
  const today = options.today ?? romeToday();
  const operatorName = options.operatorName ?? 'Operatore Prova';
  const days = new Map<string, Stored>();
  const imports: { day: string; fileName: string; replace: boolean }[] = [];
  for (const report of options.reports ?? []) {
    days.set(report.day, { report, key: JSON.stringify(report), uploadedBy: operatorName });
  }

  function toDay(stored: Stored): SalesDay {
    const { report } = stored;
    return {
      day: report.day,
      totalCents: report.totalCents,
      orders: report.orders,
      departments: report.departments,
      payments: report.payments,
      channels: report.channels,
      uploadedAt: `${report.day}T22:00:00Z`,
      uploadedBy: stored.uploadedBy,
    };
  }

  const service: SalesService = {
    getBounds() {
      const keys = [...days.keys()].toSorted();
      const first = keys[0];
      const last = keys[keys.length - 1];
      return Promise.resolve(
        first === undefined || last === undefined ? null : { first, last, count: keys.length },
      );
    },

    getRange(from, to) {
      const inRange = [...days.values()]
        .filter((stored) => stored.report.day >= from && stored.report.day <= to)
        .toSorted((a, b) => a.report.day.localeCompare(b.report.day));
      const products = new Map<string, SalesProductTotal>();
      for (const stored of inRange) {
        for (const product of stored.report.products) {
          const found = products.get(product.name) ?? {
            name: product.name,
            quantity: 0,
            revenueCents: 0,
            days: 0,
          };
          found.quantity += product.quantity;
          found.revenueCents += product.revenueCents;
          found.days += 1;
          products.set(product.name, found);
        }
      }
      return Promise.resolve({
        from,
        to,
        days: inRange.map(toDay),
        products: [...products.values()].toSorted((a, b) => b.revenueCents - a.revenueCents),
      });
    },

    importReport(report, fileName, replace): Promise<SalesImportResult> {
      imports.push({ day: report.day, fileName, replace });
      if (report.day > today) return Promise.resolve({ ok: false, error: 'future-day' });
      const key = JSON.stringify(report);
      const stored = days.get(report.day);
      if (stored?.key === key)
        return Promise.resolve({ ok: true, status: 'unchanged', day: report.day });
      if (stored && !replace)
        return Promise.resolve({ ok: true, status: 'exists', day: report.day });
      days.set(report.day, { report, key, uploadedBy: operatorName });
      return Promise.resolve({
        ok: true,
        status: stored ? 'replaced' : 'created',
        day: report.day,
      });
    },
  };

  return { service, days, imports };
}

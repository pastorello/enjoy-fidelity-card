// Types of the sales dashboard (docs/specs/SPEC-sales.md). Amounts are integer cents; a day is an
// ISO calendar date ("2026-11-25") on the bar's clock (Europe/Rome).

/** One department ("Reparto") or group of departments of the till's daily report. */
export type SalesDepartment = {
  level: 'department' | 'group';
  name: string;
  revenueCents: number;
  /** "N° prodotti": items sold (may be a fraction for products sold by weight). */
  items: number;
  orders: number;
};

/** One row of "Statistiche Pagamenti" (e.g. ELETTRONICO, TOTALE CONTANTI, CONTANTI SCONTRINATI). */
export type SalesPayment = { method: string; transactions: number; totalCents: number };

/** One row of "Statistiche per tipo vendita" (e.g. Banco, Tavolo, Asporto). */
export type SalesChannel = { name: string; orders: number; revenueCents: number };

/** One product row; `name` as the till writes it (it can hold a line break). */
export type SalesProduct = {
  position: number;
  name: string;
  quantity: number;
  revenueCents: number;
};

/** A day's report, as read from the till's export ("Statistiche Vendite - 25 novembre 2026"). */
export type SalesReport = {
  day: string;
  totalCents: number;
  orders: number;
  departments: SalesDepartment[];
  payments: SalesPayment[];
  channels: SalesChannel[];
  products: SalesProduct[];
};

/** A day stored on the server, with what the dashboard needs of it. */
export type SalesDay = {
  day: string;
  totalCents: number;
  orders: number;
  departments: SalesDepartment[];
  payments: SalesPayment[];
  channels: SalesChannel[];
  uploadedAt: string;
  uploadedBy: string;
};

/** A product summed over the days of a range. */
export type SalesProductTotal = {
  name: string;
  quantity: number;
  revenueCents: number;
  /** How many days of the range it was sold. */
  days: number;
};

/** The stored days between `from` and `to` (both included) and their products summed. */
export type SalesRange = {
  from: string;
  to: string;
  days: SalesDay[];
  products: SalesProductTotal[];
};

/** The first and last day with a report, null when nothing was uploaded yet. */
export type SalesBounds = { first: string; last: string; count: number } | null;

/**
 * created: a new day · replaced: the day had another report, replaced as asked · unchanged: the same
 * report was already there · exists: the day has a different report and `replace` was false.
 */
export type SalesImportStatus = 'created' | 'replaced' | 'unchanged' | 'exists';

export type SalesWriteError = 'forbidden' | 'invalid' | 'future-day' | 'network' | 'unknown';

export type SalesImportResult =
  { ok: true; status: SalesImportStatus; day: string } | { ok: false; error: SalesWriteError };

/**
 * Everything the sales dashboard needs from the backend. Reads reject when there is no usable
 * answer (`ServerFaultError` for a server fault); the import resolves with a result. Importing the
 * same report twice changes nothing; a different report for a stored day needs `replace`.
 */
export type SalesService = {
  getBounds(): Promise<SalesBounds>;
  getRange(from: string, to: string): Promise<SalesRange>;
  importReport(report: SalesReport, fileName: string, replace: boolean): Promise<SalesImportResult>;
};

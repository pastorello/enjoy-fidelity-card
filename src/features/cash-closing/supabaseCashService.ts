import { ServerFaultError, serverFaultFor } from '../../lib/serverFault';
import { getSupabase } from '../../lib/supabase';
import { sortEntities } from './sortEntities';
import type {
  CashAuditEntry,
  CashAuditField,
  CashDay,
  CashDayWriteResult,
  CashEntity,
  CashEntityWriteResult,
  CashExpense,
  CashMonth,
  CashRange,
  CashMonthDay,
  CashMonthExpense,
  CashPreviousDay,
  CashService,
  CashWriteError,
} from './types';

// The only module that reads the cash tables or calls the cash RPCs (scripts/cashBoundary.test.ts).

/** The parts of a supabase-js answer this module looks at. */
type Answer = {
  data: unknown;
  error: { code?: string; message?: string } | null;
  status?: number;
};

/**
 * The SQLSTATEs of the cash RPCs (`*_cash_closing.sql`) and their translation. 23505 comes from the
 * `cash_entities_name_key` index; the boundary test checks every errcode the migration raises is here.
 */
export const CASH_ERRCODES: Readonly<Record<string, CashWriteError>> = {
  '42501': 'forbidden',
  '22023': 'invalid',
  '23514': 'invalid',
  '23505': 'name-taken',
  P0002: 'not-found',
  EK001: 'future-day',
  EK002: 'entity-unavailable',
  EK003: 'expense-removed',
  EK004: 'conflict',
};

/** Raised by a read with no usable answer; the screens word it as a connection problem. */
class CashLoadError extends Error {
  constructor(reason: string) {
    super(`Cash closing not loaded (${reason})`);
    this.name = 'CashLoadError';
  }
}

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rows(value: unknown): Row[] {
  if (!Array.isArray(value) || !value.every(isRow)) throw new CashLoadError('unexpected rows');
  return value;
}

function text(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== 'string') throw new CashLoadError(`unexpected ${key}`);
  return value;
}

function textOrNull(row: Row, key: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new CashLoadError(`unexpected ${key}`);
  return value;
}

function cents(row: Row, key: string): number {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new CashLoadError(`unexpected ${key}`);
  }
  return value;
}

function centsOrNull(row: Row, key: string): number | null {
  return row[key] === null || row[key] === undefined ? null : cents(row, key);
}

function kindOrNull(row: Row, key: string): CashEntity['kind'] | null {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (value !== 'supplier' && value !== 'person') throw new CashLoadError(`unexpected ${key}`);
  return value;
}

const AUDIT_FIELDS: readonly CashAuditField[] = [
  'fund',
  'corrispettivi',
  'card',
  'expense_added',
  'expense_amount',
  'expense_description',
  'expense_removed',
];

function auditField(value: string): CashAuditField {
  const field = AUDIT_FIELDS.find((known) => known === value);
  if (field === undefined) throw new CashLoadError('unexpected audit field');
  return field;
}

function toEntity(row: Row): CashEntity {
  const kind = kindOrNull(row, 'kind');
  if (kind === null || typeof row.active !== 'boolean')
    throw new CashLoadError('unexpected entity');
  return { id: text(row, 'id'), kind, name: text(row, 'name'), active: row.active };
}

function toExpense(row: Row): CashExpense {
  return {
    id: text(row, 'id'),
    entityId: textOrNull(row, 'entity_id'),
    entityName: textOrNull(row, 'entity_name'),
    entityKind: kindOrNull(row, 'entity_kind'),
    description: textOrNull(row, 'description'),
    amountCents: cents(row, 'amount_cents'),
  };
}

function toAudit(row: Row): CashAuditEntry {
  const field = auditField(text(row, 'field'));
  return {
    id: cents(row, 'id'),
    at: text(row, 'at'),
    operatorName: text(row, 'operator_name'),
    field,
    label: textOrNull(row, 'label'),
    before: textOrNull(row, 'before'),
    after: textOrNull(row, 'after'),
  };
}

function toPrevious(value: unknown): CashPreviousDay | null {
  if (value === null || value === undefined) return null;
  if (!isRow(value)) throw new CashLoadError('unexpected previous day');
  return {
    fundCents: centsOrNull(value, 'fund_cents'),
    corrispettiviCents: centsOrNull(value, 'corrispettivi_cents'),
    cardCents: centsOrNull(value, 'card_cents'),
    expensesCents: cents(value, 'expenses_cents'),
  };
}

/** Maps the jsonb of `get_cash_day` (also the answer of every day write). */
export function toCashDay(data: unknown): CashDay {
  if (!isRow(data) || typeof data.exists !== 'boolean') throw new CashLoadError('unexpected day');
  return {
    day: text(data, 'day'),
    exists: data.exists,
    fundCents: centsOrNull(data, 'fund_cents'),
    corrispettiviCents: centsOrNull(data, 'corrispettivi_cents'),
    cardCents: centsOrNull(data, 'card_cents'),
    previous: toPrevious(data.previous),
    expenses: rows(data.expenses).map(toExpense),
    audit: rows(data.audit).map(toAudit),
  };
}

function toMonthDay(row: Row): CashMonthDay {
  return {
    day: text(row, 'day'),
    fundCents: centsOrNull(row, 'fund_cents'),
    corrispettiviCents: centsOrNull(row, 'corrispettivi_cents'),
    cardCents: centsOrNull(row, 'card_cents'),
  };
}

function toMonthExpense(row: Row): CashMonthExpense {
  return {
    day: text(row, 'day'),
    entityId: textOrNull(row, 'entity_id'),
    description: textOrNull(row, 'description'),
    amountCents: cents(row, 'amount_cents'),
  };
}

export function toCashMonth(data: unknown): CashMonth {
  if (!isRow(data)) throw new CashLoadError('unexpected month');
  return {
    month: text(data, 'month'),
    days: rows(data.days).map(toMonthDay),
    expenses: rows(data.expenses).map(toMonthExpense),
    entities: rows(data.entities).map(toEntity),
  };
}

export function toCashRange(data: unknown): CashRange {
  if (!isRow(data)) throw new CashLoadError('unexpected range');
  return {
    from: text(data, 'from'),
    to: text(data, 'to'),
    first: textOrNull(data, 'first'),
    last: textOrNull(data, 'last'),
    days: rows(data.days).map(toMonthDay),
    expenses: rows(data.expenses).map(toMonthExpense),
    entities: rows(data.entities).map(toEntity),
  };
}

function writeErrorFor(error: NonNullable<Answer['error']>): CashWriteError {
  const code = error.code ?? '';
  if (!Object.hasOwn(CASH_ERRCODES, code)) return 'unknown';
  if (code === '23505' && !(error.message ?? '').includes('cash_entities_name_key'))
    return 'unknown';
  return CASH_ERRCODES[code] ?? 'unknown';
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
  if (answer === 'network') throw new CashLoadError('network');
  if (answer.error) {
    const fault = serverFaultFor(answer.error, answer.status ?? 0);
    if (fault) throw new ServerFaultError(fault);
    throw new CashLoadError(answer.error.code || 'unknown');
  }
  return map(answer.data);
}

async function write<T>(
  fn: string,
  args: Record<string, unknown>,
  map: (data: unknown) => T,
): Promise<{ ok: true; value: T } | { ok: false; error: CashWriteError }> {
  const answer = await call(fn, args);
  if (answer === 'network') return { ok: false, error: 'network' };
  if (answer.error) {
    // A missing grant (42501 "permission denied for function") is the server's fault, not a refusal.
    const fault = serverFaultFor(answer.error, answer.status ?? 0);
    if (fault) throw new ServerFaultError(fault);
    return { ok: false, error: writeErrorFor(answer.error) };
  }
  try {
    return { ok: true, value: map(answer.data) };
  } catch {
    return { ok: false, error: 'unknown' };
  }
}

async function writeDay(fn: string, args: Record<string, unknown>): Promise<CashDayWriteResult> {
  const result = await write(fn, args, toCashDay);
  return result.ok ? { ok: true, day: result.value } : result;
}

async function writeEntity(
  fn: string,
  args: Record<string, unknown>,
): Promise<CashEntityWriteResult> {
  const result = await write(fn, args, (data) => {
    if (!isRow(data)) throw new CashLoadError('unexpected entity');
    return toEntity(data);
  });
  return result.ok ? { ok: true, entity: result.value } : result;
}

export const supabaseCashService: CashService = {
  getDay(day) {
    return read('get_cash_day', { p_day: day }, toCashDay);
  },

  getMonth(month) {
    return read('get_cash_month', { p_month: `${month}-01` }, toCashMonth);
  },

  getRange(from, to) {
    return read('get_cash_range', { p_from: from, p_to: to }, toCashRange);
  },

  setDayValue(operationId, day, field, value) {
    return writeDay('set_cash_day_value', {
      p_operation_id: operationId,
      p_day: day,
      p_field: field,
      p_cents: value,
    });
  },

  addExpense(operationId, day, { entityId, description, amountCents }) {
    return writeDay('add_cash_expense', {
      p_operation_id: operationId,
      p_day: day,
      p_entity_id: entityId,
      p_description: description,
      p_amount_cents: amountCents,
    });
  },

  updateExpense(operationId, expenseId, { amountCents, description }) {
    return writeDay('update_cash_expense', {
      p_operation_id: operationId,
      p_expense_id: expenseId,
      p_amount_cents: amountCents,
      p_description: description,
    });
  },

  removeExpense(operationId, expenseId) {
    return writeDay('remove_cash_expense', {
      p_operation_id: operationId,
      p_expense_id: expenseId,
    });
  },

  async listEntities() {
    let answer: Answer;
    try {
      answer = await getSupabase()
        .schema('app')
        .from('cash_entities')
        .select('id, kind, name, active');
    } catch {
      throw new CashLoadError('network');
    }
    if (answer.error) {
      if (answer.status === 0) throw new CashLoadError('network');
      const fault = serverFaultFor(answer.error, answer.status ?? 0);
      if (fault) throw new ServerFaultError(fault);
      throw new CashLoadError(answer.error.code || 'unknown');
    }
    return sortEntities(rows(answer.data).map(toEntity));
  },

  createEntity({ id, kind, name }) {
    return writeEntity('create_cash_entity', { p_id: id, p_kind: kind, p_name: name });
  },

  renameEntity(id, name) {
    return writeEntity('rename_cash_entity', { p_id: id, p_name: name });
  },

  setEntityActive(id, active) {
    return writeEntity('set_cash_entity_active', { p_id: id, p_active: active });
  },
};

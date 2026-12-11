import { addDays, romeToday } from '../features/cash-closing/cashDates';
import { sortEntities } from '../features/cash-closing/sortEntities';
import type {
  CashAuditEntry,
  CashDay,
  CashDayWriteResult,
  CashEntity,
  CashExpense,
  CashField,
  CashService,
  CashValues,
  CashWriteError,
} from '../features/cash-closing/types';

type StoredExpense = CashExpense & { day: string; removed: boolean; order: number };

type Options = {
  /** The entities at the start; the fake suppliers and people of the seed by default. */
  entities?: CashEntity[];
  /** Today's day in Rome; days after tomorrow are refused (default: the real today). */
  today?: string;
  /** Who the history names as the author. */
  operatorName?: string;
};

export const FAKE_CASH_ENTITIES: CashEntity[] = [
  { id: 'ce-1', kind: 'supplier', name: 'Forno Prova', active: true },
  { id: 'ce-2', kind: 'supplier', name: 'Caseificio Prova', active: true },
  { id: 'ce-3', kind: 'supplier', name: 'Spento Prova', active: false },
  { id: 'ce-4', kind: 'person', name: 'Barista Uno', active: true },
];

function fail(error: CashWriteError): { ok: false; error: CashWriteError } {
  return { ok: false, error };
}

const FIELD_KEY: Record<CashField, keyof CashValues> = {
  fund: 'fundCents',
  corrispettivi: 'corrispettiviCents',
  card: 'cardCents',
};

/**
 * An in-memory CashService with the server's rules: same rights for everyone, idempotent
 * operation ids (EK004 when reused), no future day, removed expenses kept, history of every change.
 * `failNext(error)` makes the next write fail without changing anything; `offline` makes every call
 * fail as without a connection (reads reject, writes answer 'network'); `calls` records the writes.
 */
export function createFakeCashService(options: Options = {}) {
  const today = options.today ?? romeToday();
  const operatorName = options.operatorName ?? 'Admin Prova';
  const entities = new Map<string, CashEntity>(
    (options.entities ?? FAKE_CASH_ENTITIES).map((entity) => [entity.id, { ...entity }]),
  );
  const days = new Map<string, CashValues>();
  const expenses = new Map<string, StoredExpense>();
  const audit: (CashAuditEntry & { day: string })[] = [];
  const operations = new Map<string, string>();
  const calls: { method: string; args: unknown[] }[] = [];
  let nextFailure: CashWriteError | null = null;
  let order = 0;
  const state = { offline: false };

  function activeExpenses(day: string) {
    return [...expenses.values()]
      .filter((e) => e.day === day && !e.removed)
      .toSorted((a, b) => a.order - b.order);
  }

  function dayView(day: string): CashDay {
    const values = days.get(day);
    const previousValues = days.get(addDays(day, -1));
    return {
      day,
      exists: values !== undefined,
      fundCents: values?.fundCents ?? null,
      corrispettiviCents: values?.corrispettiviCents ?? null,
      cardCents: values?.cardCents ?? null,
      previous: previousValues
        ? {
            ...previousValues,
            expensesCents: activeExpenses(addDays(day, -1)).reduce((s, e) => s + e.amountCents, 0),
          }
        : null,
      expenses: activeExpenses(day).map(({ id, entityId, description, amountCents }) => {
        const entity = entityId ? entities.get(entityId) : undefined;
        return {
          id,
          entityId,
          entityName: entity?.name ?? null,
          entityKind: entity?.kind ?? null,
          description,
          amountCents,
        };
      }),
      audit: audit
        .filter((entry) => entry.day === day)
        .map(({ day: _day, ...entry }) => entry)
        .toReversed(),
    };
  }

  function log(dayKey: string, entry: Omit<CashAuditEntry, 'id' | 'at' | 'operatorName'>) {
    audit.push({
      ...entry,
      day: dayKey,
      id: audit.length + 1,
      at: new Date().toISOString(),
      operatorName,
    });
  }

  /** null: new operation; 'seen': a resend; an error otherwise. */
  function begin(
    method: string,
    args: unknown[],
    operationId: string,
    target: string,
  ): 'new' | 'seen' | CashWriteError {
    calls.push({ method, args });
    if (state.offline) return 'network';
    if (nextFailure) {
      const failure = nextFailure;
      nextFailure = null;
      return failure;
    }
    const key = `${method}:${target}`;
    const seen = operations.get(operationId);
    if (seen === key) return 'seen';
    if (seen !== undefined) return 'conflict';
    operations.set(operationId, key);
    return 'new';
  }

  function ensureDay(day: string) {
    if (!days.has(day))
      days.set(day, { fundCents: null, corrispettiviCents: null, cardCents: null });
  }

  const service: CashService = {
    getDay(day) {
      if (state.offline) return Promise.reject(new Error('offline'));
      return Promise.resolve(dayView(day));
    },

    getRange(from, to) {
      if (state.offline) return Promise.reject(new Error('offline'));
      const before = addDays(from, -1);
      const inRange = (day: string) => day >= before && day <= to;
      const stored = [...days.keys()].toSorted();
      return Promise.resolve({
        from,
        to,
        first: stored[0] ?? null,
        last: stored.at(-1) ?? null,
        days: [...days.entries()]
          .filter(([day]) => inRange(day))
          .toSorted(([a], [b]) => a.localeCompare(b))
          .map(([day, values]) => ({ day, ...values })),
        expenses: [...expenses.values()]
          .filter((e) => inRange(e.day) && !e.removed)
          .toSorted((a, b) => a.day.localeCompare(b.day) || a.order - b.order)
          .map(({ day, entityId, description, amountCents }) => ({
            day,
            entityId,
            description,
            amountCents,
          })),
        entities: [...entities.values()].toSorted((a, b) =>
          a.kind === b.kind ? 0 : a.kind === 'supplier' ? -1 : 1,
        ),
      });
    },

    getMonth(month) {
      if (state.offline) return Promise.reject(new Error('offline'));
      const first = `${month}-01`;
      const before = addDays(first, -1);
      const inRange = (day: string) => day === before || day.startsWith(month);
      return Promise.resolve({
        month: first,
        days: [...days.entries()]
          .filter(([day]) => inRange(day))
          .toSorted(([a], [b]) => a.localeCompare(b))
          .map(([day, values]) => ({ day, ...values })),
        expenses: [...expenses.values()]
          .filter((e) => inRange(e.day) && !e.removed)
          .toSorted((a, b) => a.day.localeCompare(b.day) || a.order - b.order)
          .map(({ day, entityId, description, amountCents }) => ({
            day,
            entityId,
            description,
            amountCents,
          })),
        entities: [...entities.values()].toSorted((a, b) =>
          a.kind === b.kind ? 0 : a.kind === 'supplier' ? -1 : 1,
        ),
      });
    },

    setDayValue(operationId, day, field, cents) {
      if (day > addDays(today, 1)) {
        calls.push({ method: 'setDayValue', args: [operationId, day, field, cents] });
        return Promise.resolve(fail('future-day'));
      }
      const outcome = begin(
        'setDayValue',
        [operationId, day, field, cents],
        operationId,
        `${day}:${field}`,
      );
      if (outcome === 'seen') return Promise.resolve({ ok: true, day: dayView(day) });
      if (outcome !== 'new') return Promise.resolve(fail(outcome));
      ensureDay(day);
      const values = days.get(day);
      if (values === undefined) return Promise.resolve(fail('unknown'));
      const key = FIELD_KEY[field];
      if (values[key] !== cents) {
        log(day, {
          field,
          label: null,
          before: values[key] === null ? null : String(values[key]),
          after: cents === null ? null : String(cents),
        });
        values[key] = cents;
      }
      return Promise.resolve({ ok: true, day: dayView(day) });
    },

    addExpense(
      operationId,
      day,
      { entityId, description, amountCents },
    ): Promise<CashDayWriteResult> {
      if (day > addDays(today, 1)) {
        calls.push({ method: 'addExpense', args: [operationId, day] });
        return Promise.resolve(fail('future-day'));
      }
      const outcome = begin(
        'addExpense',
        [operationId, day, { entityId, description, amountCents }],
        operationId,
        day,
      );
      if (outcome === 'seen') return Promise.resolve({ ok: true, day: dayView(day) });
      if (outcome !== 'new') return Promise.resolve(fail(outcome));
      if (entityId !== null && !entities.get(entityId)?.active) {
        operations.delete(operationId);
        return Promise.resolve(fail('entity-unavailable'));
      }
      const trimmed = entityId === null ? (description ?? '').trim() : null;
      if (trimmed === '' || amountCents < 1) {
        operations.delete(operationId);
        return Promise.resolve(fail('invalid'));
      }
      ensureDay(day);
      expenses.set(operationId, {
        id: operationId,
        day,
        entityId,
        entityName: null,
        entityKind: null,
        description: trimmed,
        amountCents,
        removed: false,
        order: order++,
      });
      log(day, {
        field: 'expense_added',
        label: entityId ? (entities.get(entityId)?.name ?? null) : trimmed,
        before: null,
        after: String(amountCents),
      });
      return Promise.resolve({ ok: true, day: dayView(day) });
    },

    updateExpense(operationId, expenseId, { amountCents, description }) {
      const expense = expenses.get(expenseId);
      if (!expense) return Promise.resolve(fail('not-found'));
      const outcome = begin(
        'updateExpense',
        [operationId, expenseId, { amountCents, description }],
        operationId,
        expenseId,
      );
      if (outcome === 'seen') return Promise.resolve({ ok: true, day: dayView(expense.day) });
      if (outcome !== 'new') return Promise.resolve(fail(outcome));
      if (expense.removed) return Promise.resolve(fail('expense-removed'));
      const label = expense.entityId
        ? (entities.get(expense.entityId)?.name ?? null)
        : expense.description;
      if (expense.amountCents !== amountCents) {
        log(expense.day, {
          field: 'expense_amount',
          label,
          before: String(expense.amountCents),
          after: String(amountCents),
        });
        expense.amountCents = amountCents;
      }
      if (expense.entityId === null && description !== null) {
        const trimmed = description.trim();
        if (trimmed !== expense.description) {
          log(expense.day, {
            field: 'expense_description',
            label: trimmed,
            before: expense.description,
            after: trimmed,
          });
          expense.description = trimmed;
        }
      }
      return Promise.resolve({ ok: true, day: dayView(expense.day) });
    },

    removeExpense(operationId, expenseId) {
      const expense = expenses.get(expenseId);
      if (!expense) return Promise.resolve(fail('not-found'));
      const outcome = begin('removeExpense', [operationId, expenseId], operationId, expenseId);
      if (outcome === 'seen') return Promise.resolve({ ok: true, day: dayView(expense.day) });
      if (outcome !== 'new') return Promise.resolve(fail(outcome));
      if (expense.removed) return Promise.resolve(fail('expense-removed'));
      expense.removed = true;
      log(expense.day, {
        field: 'expense_removed',
        label: expense.entityId
          ? (entities.get(expense.entityId)?.name ?? null)
          : expense.description,
        before: String(expense.amountCents),
        after: null,
      });
      return Promise.resolve({ ok: true, day: dayView(expense.day) });
    },

    listEntities() {
      if (state.offline) return Promise.reject(new Error('offline'));
      return Promise.resolve(sortEntities([...entities.values()].map((e) => ({ ...e }))));
    },

    createEntity({ id, kind, name }) {
      calls.push({ method: 'createEntity', args: [{ id, kind, name }] });
      if (state.offline) return Promise.resolve(fail('network'));
      const existing = entities.get(id);
      if (existing) return Promise.resolve({ ok: true, entity: { ...existing } });
      const trimmed = name.trim();
      if (trimmed === '') return Promise.resolve(fail('invalid'));
      const lower = trimmed.toLocaleLowerCase('it-IT');
      if ([...entities.values()].some((e) => e.name.toLocaleLowerCase('it-IT') === lower)) {
        return Promise.resolve(fail('name-taken'));
      }
      const entity = { id, kind, name: trimmed, active: true };
      entities.set(id, entity);
      return Promise.resolve({ ok: true, entity: { ...entity } });
    },

    renameEntity(id, name) {
      calls.push({ method: 'renameEntity', args: [id, name] });
      if (state.offline) return Promise.resolve(fail('network'));
      const entity = entities.get(id);
      if (!entity) return Promise.resolve(fail('not-found'));
      const trimmed = name.trim();
      if (trimmed === '') return Promise.resolve(fail('invalid'));
      const lower = trimmed.toLocaleLowerCase('it-IT');
      if (
        [...entities.values()].some(
          (e) => e.id !== id && e.name.toLocaleLowerCase('it-IT') === lower,
        )
      ) {
        return Promise.resolve(fail('name-taken'));
      }
      entity.name = trimmed;
      return Promise.resolve({ ok: true, entity: { ...entity } });
    },

    setEntityActive(id, active) {
      calls.push({ method: 'setEntityActive', args: [id, active] });
      if (state.offline) return Promise.resolve(fail('network'));
      const entity = entities.get(id);
      if (!entity) return Promise.resolve(fail('not-found'));
      entity.active = active;
      return Promise.resolve({ ok: true, entity: { ...entity } });
    },
  };

  return {
    service,
    calls,
    state,
    failNext(error: CashWriteError) {
      nextFailure = error;
    },
    /** The day as the server would answer it, for assertions. */
    day: dayView,
  };
}

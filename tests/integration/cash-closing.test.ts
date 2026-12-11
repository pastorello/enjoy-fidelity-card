import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, romeToday } from '../../src/features/cash-closing/cashDates';
import { supabaseCashService as service } from '../../src/features/cash-closing/supabaseCashService';
import { localSupabase, memoryClient, runSql } from './localSupabase';

// The cash closing service against the local stack (SPEC-cash-closing): an operator who is not an
// admin does everything, a resend is recognised, a day after tomorrow is refused, the history keeps who.

const current = vi.hoisted(() => ({ client: undefined as SupabaseClient | undefined }));
vi.mock('../../src/lib/supabase', () => ({
  getSupabase: () => {
    if (!current.client) throw new Error('No client selected for this test');
    return current.client;
  },
}));

const local = localSupabase();
const SEED_PASSWORD = 'password-di-prova';
const SUFFIX = randomBytes(4).toString('hex');
// A past day of this run's own (days are unique), so the suite repeats without db:reset and never
// meets the E2E, which use other days.
const DAY = addDays('2001-01-01', randomInt(0, 9000));
const ENTITY_ID = randomUUID();
const ENTITY_NAME = `Fornitore integrazione ${SUFFIX}`;
// Seed: "Forno Prova".
const SEED_SUPPLIER = 'ce000000-0000-4000-8000-000000000001';

async function signedIn(email: string): Promise<SupabaseClient> {
  const client = memoryClient(local.url, local.publishableKey);
  const { error } = await client.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  if (error) throw error;
  return client;
}

beforeAll(async () => {
  current.client = await signedIn('operatore@example.com');
});

afterAll(() => {
  // The app never deletes: the database owner removes this run's rows.
  for (const day of [DAY, addDays(DAY, 1)]) {
    runSql(`delete from app.cash_audit where day = :'day'::date;`, { day });
    runSql(`delete from app.cash_expenses where day = :'day'::date;`, { day });
    runSql(`delete from app.cash_days where day = :'day'::date;`, { day });
  }
  runSql(`delete from app.cash_entities where id = :'id'::uuid;`, { id: ENTITY_ID });
});

describe('an operator (not an admin)', () => {
  it('records the day values and an expense, and reads them back', async () => {
    const fund = await service.setDayValue(randomUUID(), DAY, 'fund', 194_000);
    expect(fund.ok).toBe(true);
    await service.setDayValue(randomUUID(), DAY, 'corrispettivi', 44_310);
    await service.setDayValue(randomUUID(), DAY, 'card', 24_480);
    const added = await service.addExpense(randomUUID(), DAY, {
      entityId: SEED_SUPPLIER,
      description: null,
      amountCents: 700,
    });
    expect(added.ok && added.day.expenses).toEqual([
      expect.objectContaining({
        entityName: 'Forno Prova',
        entityKind: 'supplier',
        amountCents: 700,
      }),
    ]);

    const day = await service.getDay(DAY);
    expect(day).toMatchObject({
      day: DAY,
      exists: true,
      fundCents: 194_000,
      corrispettiviCents: 44_310,
      cardCents: 24_480,
      previous: null,
    });
    expect(day.audit.map((entry) => entry.field)).toEqual([
      'expense_added',
      'card',
      'corrispettivi',
      'fund',
    ]);
    expect(day.audit[0]?.operatorName).toBe('Operatore Prova');

    const next = await service.getDay(addDays(DAY, 1));
    expect(next.previous).toEqual({
      fundCents: 194_000,
      corrispettiviCents: 44_310,
      cardCents: 24_480,
      expensesCents: 700,
    });
  });

  it('recognises a resent operation and refuses a reused id', async () => {
    const id = randomUUID();
    const input = { entityId: null, description: `Vetri ${SUFFIX}`, amountCents: 250 };
    const first = await service.addExpense(id, DAY, input);
    const again = await service.addExpense(id, DAY, input);
    expect(first.ok && again.ok && again.day.expenses.length).toBe(
      first.ok ? first.day.expenses.length : -1,
    );
    await expect(service.setDayValue(id, DAY, 'fund', 1)).resolves.toEqual({
      ok: false,
      error: 'conflict',
    });
  });

  it('corrects and removes an expense, never deleting it', async () => {
    const day = await service.getDay(DAY);
    const other = day.expenses.find((expense) => expense.entityId === null);
    if (!other) throw new Error('no Altro expense');
    const changed = await service.updateExpense(randomUUID(), other.id, {
      amountCents: 300,
      description: `Vetri nuovi ${SUFFIX}`,
    });
    expect(changed.ok && changed.day.audit.slice(0, 2).map((entry) => entry.field)).toEqual([
      'expense_description',
      'expense_amount',
    ]);
    const removed = await service.removeExpense(randomUUID(), other.id);
    expect(removed.ok && removed.day.expenses.some((e) => e.id === other.id)).toBe(false);
    await expect(service.removeExpense(randomUUID(), other.id)).resolves.toEqual({
      ok: false,
      error: 'expense-removed',
    });
    expect(
      runSql(`select count(*) from app.cash_expenses where id = :'id'::uuid;`, { id: other.id }),
    ).toBe('1');
  });

  it('cannot record a day after tomorrow', async () => {
    await expect(
      service.setDayValue(randomUUID(), addDays(romeToday(), 2), 'fund', 100),
    ).resolves.toEqual({ ok: false, error: 'future-day' });
  });

  it('manages the entities: add, name taken, rename, deactivate', async () => {
    await expect(
      service.createEntity({ id: ENTITY_ID, kind: 'supplier', name: ` ${ENTITY_NAME} ` }),
    ).resolves.toEqual({
      ok: true,
      entity: { id: ENTITY_ID, kind: 'supplier', name: ENTITY_NAME, active: true },
    });
    await expect(
      service.createEntity({ id: randomUUID(), kind: 'person', name: ENTITY_NAME.toUpperCase() }),
    ).resolves.toEqual({ ok: false, error: 'name-taken' });
    const renamed = await service.renameEntity(ENTITY_ID, `${ENTITY_NAME} bis`);
    expect(renamed.ok && renamed.entity.name).toBe(`${ENTITY_NAME} bis`);
    const off = await service.setEntityActive(ENTITY_ID, false);
    expect(off.ok && off.entity.active).toBe(false);
    await expect(
      service.addExpense(randomUUID(), DAY, {
        entityId: ENTITY_ID,
        description: null,
        amountCents: 1,
      }),
    ).resolves.toEqual({ ok: false, error: 'entity-unavailable' });
    const all = await service.listEntities();
    expect(all.find((entity) => entity.id === ENTITY_ID)?.active).toBe(false);
  });

  it('reads the month with the day before its first day', async () => {
    const month = await service.getMonth(DAY.slice(0, 7));
    expect(month.month).toBe(`${DAY.slice(0, 7)}-01`);
    expect(month.days.some((day) => day.day === DAY)).toBe(true);
    expect(month.entities.findIndex((e) => e.kind === 'person')).toBeGreaterThan(
      month.entities.findIndex((e) => e.kind === 'supplier'),
    );
  });
});

describe('a caller who is not signed in', () => {
  it('has no grant at all (pgTAP covers a signed-in user without an operator profile)', async () => {
    current.client = memoryClient(local.url, local.publishableKey);
    await expect(service.getDay(DAY)).rejects.toThrow(
      'The server answered with a fault (misconfigured)',
    );
    await expect(service.setDayValue(randomUUID(), DAY, 'fund', 1)).rejects.toThrow(
      'The server answered with a fault (misconfigured)',
    );
    expect(
      runSql(`select fund_cents from app.cash_days where day = :'day'::date;`, { day: DAY }),
    ).toBe('194000');
  });
});

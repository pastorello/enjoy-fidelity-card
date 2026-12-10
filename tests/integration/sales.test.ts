import { randomInt } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, romeToday } from '../../src/features/cash-closing/cashDates';
import { supabaseSalesService as service } from '../../src/features/sales/supabaseSalesService';
import type { SalesReport } from '../../src/features/sales/types';
import { localSupabase, memoryClient, runSql } from './localSupabase';

// The sales service against the local stack (SPEC-sales): an operator who is not an admin
// imports a report, the same report again changes nothing, a different one needs replace, and
// the dashboard reads it back with the products summed.

const current = vi.hoisted(() => ({ client: undefined as SupabaseClient | undefined }));
vi.mock('../../src/lib/supabase', () => ({
  getSupabase: () => {
    if (!current.client) throw new Error('No client selected for this test');
    return current.client;
  },
}));

const local = localSupabase();
const SEED_PASSWORD = 'password-di-prova';
// A past day of this run's own, so the suite repeats without db:reset.
const DAY = addDays('2001-01-01', randomInt(0, 9000));

function report(totalCents: number): SalesReport {
  return {
    day: DAY,
    totalCents,
    orders: 87,
    departments: [
      { level: 'department', name: 'CAFFETTERIA', revenueCents: 13_770, items: 103, orders: 65 },
      { level: 'group', name: 'CAFFETTERIA', revenueCents: 13_770, items: 103, orders: 65 },
    ],
    payments: [
      { method: 'ELETTRONICO', transactions: 10, totalCents: 3310 },
      { method: 'TOTALE CONTANTI', transactions: 77, totalCents: 27_662 },
    ],
    channels: [{ name: 'Banco', orders: 87, revenueCents: totalCents }],
    products: [
      { position: 1, name: 'ESPRESSO\nPROVA', quantity: 75, revenueCents: 9310 },
      { position: 2, name: 'PANE A PESO PROVA', quantity: 1.25, revenueCents: 500 },
    ],
  };
}

beforeAll(async () => {
  const client = memoryClient(local.url, local.publishableKey);
  const { error } = await client.auth.signInWithPassword({
    email: 'operatore@example.com',
    password: SEED_PASSWORD,
  });
  if (error) throw error;
  current.client = client;
});

afterAll(() => {
  // The app never deletes a record of the uploads: the database owner removes this run's rows.
  for (const table of ['sales_departments', 'sales_payments', 'sales_channels', 'sales_products']) {
    runSql(`delete from app.${table} where day = :'day'::date;`, { day: DAY });
  }
  runSql(`delete from app.sales_days where day = :'day'::date;`, { day: DAY });
  runSql(`delete from app.sales_uploads where day = :'day'::date;`, { day: DAY });
});

describe('an operator (not an admin)', () => {
  it('imports a report once and replaces it only when asked', async () => {
    expect(await service.importReport(report(30_972), 'a.xls', false)).toEqual({
      ok: true,
      status: 'created',
      day: DAY,
    });
    expect(await service.importReport(report(30_972), 'a.xls', false)).toMatchObject({
      status: 'unchanged',
    });
    expect(await service.importReport(report(31_000), 'b.xls', false)).toMatchObject({
      status: 'exists',
    });
    expect(await service.importReport(report(31_000), 'b.xls', true)).toMatchObject({
      status: 'replaced',
    });
  });

  it('reads the day back with its sections and the products summed', async () => {
    const range = await service.getRange(addDays(DAY, -1), addDays(DAY, 1));
    expect(range.days).toHaveLength(1);
    expect(range.days[0]).toMatchObject({
      day: DAY,
      totalCents: 31_000,
      orders: 87,
      uploadedBy: 'Operatore Prova',
      channels: [{ name: 'Banco', orders: 87, revenueCents: 31_000 }],
    });
    expect(range.days[0]?.departments).toHaveLength(2);
    expect(range.products).toEqual([
      { name: 'ESPRESSO\nPROVA', quantity: 75, revenueCents: 9310, days: 1 },
      { name: 'PANE A PESO PROVA', quantity: 1.25, revenueCents: 500, days: 1 },
    ]);
    const bounds = await service.getBounds();
    expect(bounds !== null && bounds.first <= DAY && bounds.last >= DAY).toBe(true);
  });

  it('is refused a future day', async () => {
    const future = { ...report(100), day: addDays(romeToday(), 2) };
    expect(await service.importReport(future, 'c.xls', false)).toEqual({
      ok: false,
      error: 'future-day',
    });
  });
});

import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { seedAccounts, signIn } from './auth';
import { runSql } from './db';
import { expect, test } from './fixtures';

/**
 * Chiusura cassa end to end (docs/specs/SPEC-cash-closing.md), on the phone at 390×844 with an
 * operator who is not an admin (same rights for all). Days are unique in the database: the writes
 * go to a past day of this run's own (1980–1999, never used by the integration tests), removed at
 * the end by the database owner, so the suite repeats without db:reset and never touches today.
 */

function randomPastDay(): string {
  const start = Date.UTC(1980, 0, 1);
  const offset = Math.floor(Math.random() * 7000);
  return new Date(start + offset * 86_400_000).toISOString().slice(0, 10);
}

const DAY = randomPastDay();
const SUFFIX = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const ENTITY = `Fornitore E2E ${SUFFIX}`;

test.afterAll(() => {
  runSql(
    `delete from app.cash_audit where day = :'day'::date;
     delete from app.cash_expenses where day = :'day'::date;
     delete from app.cash_days where day = :'day'::date;`,
    { day: DAY },
  );
});

async function typeAmount(page: Page, digits: string) {
  const keypad = page.getByRole('group', { name: 'Tastierino numerico' });
  // One key after the other: the order of the digits is the amount.
  await digits
    .split('')
    .reduce(
      (typed, digit) =>
        typed.then(() => keypad.getByRole('button', { name: digit, exact: true }).click()),
      Promise.resolve(),
    );
}

async function setValue(page: Page, label: string, digits: string) {
  await page.getByRole('button', { name: new RegExp(`^${label}`) }).click();
  await typeAmount(page, digits);
  await page.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Tastierino numerico' })).toBeHidden();
}

async function addExpense(page: Page, choice: string, digits: string) {
  await page.getByRole('button', { name: 'Spesa', exact: true }).click();
  await page.getByRole('combobox', { name: 'A chi' }).selectOption({ label: choice });
  await typeAmount(page, digits);
  await page.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Tastierino numerico' })).toBeHidden();
}

function total(page: Page, name: string): Locator {
  return page.locator('dt', { hasText: name }).locator('xpath=following-sibling::dd[1]');
}

async function expectTouchTargets(targets: Locator[]) {
  const boxes = await Promise.all(targets.map((target) => target.boundingBox()));
  boxes.forEach((box, index) => {
    const name = targets[index]?.toString();
    expect(box?.height, `height of ${name}`).toBeGreaterThanOrEqual(48);
    expect(box?.width, `width of ${name}`).toBeGreaterThanOrEqual(48);
  });
}

test('an operator records a closing, corrects it and exports the month (success criterion)', async ({
  page,
}) => {
  await signIn(page, seedAccounts.operator.email);

  // The way in: the home header opens today's page.
  await page.getByRole('link', { name: 'Chiusura cassa' }).click();
  await expect(page).toHaveURL(/\/cassa-giorno\/\d{4}-\d{2}-\d{2}$/);
  // Tomorrow can be opened too (the next morning's Fondo is set the evening before).
  await expect(page.getByRole('button', { name: 'Giorno dopo' })).toBeEnabled();

  await page.goto(`/cassa-giorno/${DAY}`);
  await expect(page.getByRole('button', { name: /^Fondo/ })).toContainText('Da inserire');
  await expectTouchTargets([
    page.getByRole('button', { name: 'Giorno prima' }),
    page.getByRole('button', { name: /^Fondo/ }),
    page.getByRole('button', { name: 'Spesa', exact: true }),
  ]);

  await setValue(page, 'Corrispettivi', '44310');
  await setValue(page, 'Carte', '24480');
  await setValue(page, 'Fondo', '194000');
  await addExpense(page, 'Forno Prova', '700');
  await addExpense(page, 'Barista Uno', '4400');

  await expect(total(page, 'Totale uscite')).toHaveText('51,00 €');
  await expect(total(page, 'Totale positivo')).toHaveText('2.087,30 €');

  // The day after, someone corrects an amount: the history says who and what.
  await page.getByRole('button', { name: /^Barista Uno/ }).click();
  await page.getByRole('button', { name: 'Cancella ultima cifra' }).click();
  await page.getByRole('button', { name: 'Cancella ultima cifra' }).click();
  await page.getByRole('button', { name: 'Cancella ultima cifra' }).click();
  await typeAmount(page, '000');
  await page.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(page.getByText('Barista Uno: 44,00 € → 40,00 €')).toBeVisible();
  await expect(page.getByText(/Operatore Prova$/).first()).toBeVisible();
  await expect(total(page, 'Totale positivo')).toHaveText('2.091,30 €');

  // Reload: everything comes back from the server.
  await page.reload();
  await expect(page.getByRole('button', { name: /^Fondo/ })).toContainText('1.940,00 €');

  // The month summary and its CSV.
  await page.getByRole('link', { name: 'Riepilogo del mese' }).click();
  await expect(page.getByRole('list', { name: 'Giorni del mese' }).getByRole('link')).toHaveCount(
    1,
  );
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Esporta CSV del mese' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`enjoy-chiusura-cassa-${DAY.slice(0, 7)}.csv`);
  const path = await download.path();
  const text = readFileSync(path, 'utf8');
  const [header, row] = text.replace(/^﻿/, '').split('\r\n');
  expect(header?.startsWith('Data;Entrate B;Corrispettivi;')).toBe(true);
  expect(
    header?.endsWith(
      ';Altro importo;Altro descrizione;Fondo;Carta;Totale positivo;Totale negativo',
    ),
  ).toBe(true);
  expect(row?.endsWith(';1940,00;244,80;2091,30;47,00')).toBe(true);
});

test('an operator adds a supplier and deactivates it: it leaves + Spesa', async ({ page }) => {
  await signIn(page, seedAccounts.operator.email);
  await page.goto('/impostazioni');
  await page
    .getByRole('region', { name: 'GESTIONE' })
    .getByRole('link', { name: /^Fornitori e persone/ })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fornitori e persone' })).toBeVisible();

  await page.getByRole('textbox', { name: 'Nome' }).fill(ENTITY);
  await page.getByRole('button', { name: 'Aggiungi' }).click();
  const suppliers = page.getByRole('region', { name: 'FORNITORI' });
  await expect(suppliers.getByRole('button', { name: new RegExp(`^${ENTITY}`) })).toBeVisible();

  await page.goto(`/cassa-giorno/${DAY}`);
  await page.getByRole('button', { name: 'Spesa', exact: true }).click();
  await expect(page.getByRole('option', { name: ENTITY })).toBeAttached();

  await page.goto('/impostazioni/voci-cassa');
  await suppliers.getByRole('button', { name: new RegExp(`^${ENTITY}`) }).click();
  await page.getByRole('button', { name: 'Disattiva', exact: true }).click();
  await expect(
    suppliers.getByRole('button', { name: new RegExp(`^${ENTITY}.*Disattivata`) }),
  ).toBeVisible();

  await page.goto(`/cassa-giorno/${DAY}`);
  await page.getByRole('button', { name: 'Spesa', exact: true }).click();
  await expect(page.getByRole('option', { name: 'Forno Prova' })).toBeAttached();
  await expect(page.getByRole('option', { name: ENTITY })).toHaveCount(0);
});

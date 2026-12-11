import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { buildXlsx, fakeReportRows } from '../../test/buildXlsx';
import { createTestCardReader } from '../../test/fakeCardReader';
import { createFakeCardsService } from '../../test/fakeCardsService';
import { createFakeCashService } from '../../test/fakeCashService';
import { createFakeCustomerService } from '../../test/fakeCustomerService';
import { createFakeExportService } from '../../test/fakeExportService';
import { createFakeKioskService } from '../../test/fakeKioskService';
import { createFakeLedgerService } from '../../test/fakeLedgerService';
import { createFakeOperatorsService } from '../../test/fakeOperatorsService';
import { createFakeRewardsService } from '../../test/fakeRewardsService';
import { createFakeSalesService } from '../../test/fakeSalesService';
import { createFakeSettingsService } from '../../test/fakeSettingsService';
import { renderApp, signedInFake } from '../../test/renderApp';
import type { SalesReport } from './types';

function open(
  path: string,
  sales = createFakeSalesService({ today: '2026-12-10' }),
  role: 'admin' | 'operator' = 'admin',
) {
  const customers = createFakeCustomerService();
  const rewards = createFakeRewardsService();
  const settings = createFakeSettingsService();
  const rendered = renderApp(
    path,
    signedInFake({ operator: { id: 'op-2', name: 'Marco Prova', role } }),
    settings,
    customers,
    rewards,
    createTestCardReader(),
    createFakeCardsService({ customers }),
    createFakeLedgerService({ customers, rewards, settings }),
    createFakeExportService(),
    createFakeKioskService(),
    createFakeOperatorsService(),
    createFakeCashService(),
    sales,
  );
  return { ...rendered, sales };
}

function report(day: string, totalCents: number, orders: number): SalesReport {
  return {
    day,
    totalCents,
    orders,
    departments: [
      {
        level: 'department',
        name: 'CAFFETTERIA',
        revenueCents: totalCents - 1000,
        items: 10,
        orders,
      },
      { level: 'department', name: 'DOLCI', revenueCents: 1000, items: 4, orders: 4 },
    ],
    payments: [
      { method: 'ELETTRONICO', transactions: 2, totalCents: 1000 },
      { method: 'TOTALE CONTANTI', transactions: orders - 2, totalCents: totalCents - 1000 },
    ],
    channels: [{ name: 'Banco', orders, revenueCents: totalCents }],
    products: [
      { position: 1, name: 'ESPRESSO\nPROVA', quantity: 40, revenueCents: totalCents - 1000 },
      { position: 2, name: 'BRIOCHE PROVA', quantity: 4, revenueCents: 1000 },
    ],
  };
}

async function excelFile(rows: (string | number | null)[][], name = 'statistiche.xls') {
  const bytes = await buildXlsx(rows);
  return new File([new Uint8Array(bytes)], name, { type: 'application/vnd.ms-excel' });
}

describe('Carica vendite for administrators only', () => {
  it('locks the upload page for an operator', async () => {
    open('/statistiche/carica', undefined, 'operator');
    expect(await screen.findByText('Solo per gli amministratori')).toBeInTheDocument();
    expect(screen.queryByLabelText('Scegli i file della cassa')).not.toBeInTheDocument();
  });

  it('gives an administrator the Statistiche shortcut in the home header; an operator has none', async () => {
    open('/');
    expect(await screen.findByRole('link', { name: 'Statistiche' })).toHaveAttribute(
      'href',
      '/statistiche',
    );
    expect(screen.getByRole('link', { name: 'Chiusura cassa' })).toBeInTheDocument();
  });

  it('keeps the home header of an operator as it was', async () => {
    open('/', undefined, 'operator');
    expect(await screen.findByRole('link', { name: 'Chiusura cassa' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Statistiche' })).not.toBeInTheDocument();
  });
});

describe('Carica vendite', () => {
  it('reads the till file, saves it once and asks before replacing a different one', async () => {
    const sales = createFakeSalesService({ today: '2026-12-10' });
    open('/statistiche/carica', sales);
    const input = await screen.findByLabelText('Scegli i file della cassa');

    await userEvent.upload(input, await excelFile(fakeReportRows()));
    expect(await screen.findByText('Caricato')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'File scelti' })).toHaveTextContent(
      'mercoledì 25 novembre 2026309,72 € · 87 scontrini · 3 prodotti',
    );
    expect(sales.days.get('2026-11-25')?.report.totalCents).toBe(30_972);

    await userEvent.upload(input, await excelFile(fakeReportRows()));
    expect(await screen.findByText('Già caricato, identico: nessun doppione')).toBeInTheDocument();

    const changed = fakeReportRows().map((row) =>
      row[0] === 'Vendite Totali' ? ['Vendite Totali', '€400,00'] : row,
    );
    await userEvent.upload(input, await excelFile(changed));
    expect(
      await screen.findByText('Questo giorno è già caricato con dati diversi.'),
    ).toBeInTheDocument();
    expect(sales.days.get('2026-11-25')?.report.totalCents).toBe(30_972);

    await userEvent.click(screen.getByRole('button', { name: 'Sostituisci con questo file' }));
    expect(await screen.findByText('Sostituito con questo file')).toBeInTheDocument();
    expect(sales.days.get('2026-11-25')?.report.totalCents).toBe(40_000);
  });

  it('explains a file that is not a sales report', async () => {
    open('/statistiche/carica');
    const input = await screen.findByLabelText('Scegli i file della cassa');
    await userEvent.upload(
      input,
      await excelFile([['Corrispettivi'], ['Fondo', '100']], 'altro.xlsx'),
    );
    expect(
      await screen.findByText('Non sembra un file «Statistiche Vendite» della cassa.'),
    ).toBeInTheDocument();
    await userEvent.upload(
      input,
      new File(['non excel'], 'foto.xls', { type: 'application/vnd.ms-excel' }),
    );
    expect(
      await screen.findByText(
        'Non è un file Excel delle statistiche: esporta di nuovo dalla cassa e riprova.',
      ),
    ).toBeInTheDocument();
  });

  it('lists the days already uploaded and the missing ones', async () => {
    const sales = createFakeSalesService({
      today: '2026-12-10',
      reports: [report('2026-12-09', 30_000, 60)],
    });
    open('/statistiche/carica', sales);
    await waitFor(() =>
      expect(
        screen.getByRole('link', { name: /martedì 8 dicembre 2026|mercoledì 9 dicembre 2026/ }),
      ).toBeInTheDocument(),
    );
  });
});

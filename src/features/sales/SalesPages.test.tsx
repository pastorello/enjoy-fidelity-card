import { screen, waitFor, within } from '@testing-library/react';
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

describe('Vendite for administrators only', () => {
  it('shows an operator the lock instead of the dashboard', async () => {
    open('/vendite', undefined, 'operator');
    expect(await screen.findByText('Solo per gli amministratori')).toBeInTheDocument();
    expect(screen.getByText('Le vendite le vedono gli amministratori.')).toBeInTheDocument();
  });

  it('locks the upload page for an operator', async () => {
    open('/vendite/carica', undefined, 'operator');
    expect(await screen.findByText('Solo per gli amministratori')).toBeInTheDocument();
    expect(screen.queryByLabelText('Scegli i file della cassa')).not.toBeInTheDocument();
  });

  it('gives an administrator the shortcut in the home header; an operator has none', async () => {
    open('/');
    expect(await screen.findByRole('link', { name: 'Vendite' })).toHaveAttribute(
      'href',
      '/vendite',
    );
    expect(screen.getByRole('link', { name: 'Chiusura cassa' })).toBeInTheDocument();
  });

  it('keeps the home header of an operator as it was', async () => {
    open('/', undefined, 'operator');
    expect(await screen.findByRole('link', { name: 'Chiusura cassa' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Vendite' })).not.toBeInTheDocument();
  });
});

describe('Dashboard vendite', () => {
  it('without any report asks for the till file', async () => {
    open('/vendite');
    expect(await screen.findByText('Ancora nessun file')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Carica file della cassa' })).toHaveAttribute(
      'href',
      '/vendite/carica',
    );
  });

  it('opens on the last day with a report, compared with the same weekday a week before', async () => {
    const sales = createFakeSalesService({
      today: '2026-12-10',
      reports: [report('2026-11-18', 20_000, 50), report('2026-11-25', 30_000, 60)],
    });
    open('/vendite', sales);

    expect(
      await screen.findByRole('heading', { name: 'mercoledì 25 novembre 2026' }),
    ).toBeInTheDocument();
    const label = await screen.findByText('Incasso', { selector: 'dt' });
    const tile = label.closest('div');
    if (!tile) throw new Error('no tile');
    expect(within(tile).getByText('300,00 €')).toBeInTheDocument();
    expect(within(tile).getByText(/\+50%/)).toBeInTheDocument();
    expect(
      screen.getByText('Scontrino medio', { selector: 'dt' }).closest('div'),
    ).toHaveTextContent('5,00 €');
    expect(screen.getByRole('list', { name: 'Incasso per reparto' })).toHaveTextContent(
      'CAFFETTERIA',
    );
    expect(screen.getByRole('list', { name: 'Prodotti più venduti' })).toHaveTextContent(
      'ESPRESSO / PROVA',
    );
    // The chart's columns carry their values for a screen reader.
    expect(screen.getByRole('button', { name: /^mer 25 nov: 300,00\s€$/ })).toBeInTheDocument();
  });

  it('switches to the month and moves between periods', async () => {
    const sales = createFakeSalesService({
      today: '2026-12-10',
      reports: [report('2026-10-30', 10_000, 20), report('2026-11-25', 30_000, 60)],
    });
    open('/vendite', sales);
    await screen.findByRole('heading', { name: 'mercoledì 25 novembre 2026' });

    await userEvent.click(screen.getByRole('button', { name: 'Mese' }));
    expect(await screen.findByRole('heading', { name: 'novembre 2026' })).toBeInTheDocument();
    expect(await screen.findByText('Dati di 1 giorno su 30', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Periodo dopo' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Periodo prima' }));
    expect(await screen.findByRole('heading', { name: 'ottobre 2026' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Periodo prima' })).toBeDisabled();
  });

  it('says when a period has no report', async () => {
    const sales = createFakeSalesService({
      today: '2026-12-10',
      reports: [report('2026-11-25', 30_000, 60)],
    });
    open('/vendite?vista=giorno&data=2026-11-24', sales);
    expect(await screen.findByText('Nessun file per questo periodo')).toBeInTheDocument();
  });
});

describe('Carica vendite', () => {
  it('reads the till file, saves it once and asks before replacing a different one', async () => {
    const sales = createFakeSalesService({ today: '2026-12-10' });
    open('/vendite/carica', sales);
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
    open('/vendite/carica');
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
    open('/vendite/carica', sales);
    await waitFor(() =>
      expect(
        screen.getByRole('link', { name: /martedì 8 dicembre 2026|mercoledì 9 dicembre 2026/ }),
      ).toBeInTheDocument(),
    );
  });
});

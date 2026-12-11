import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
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
import type { SalesReport } from '../sales/types';

const TODAY = '2026-12-10';

function open(
  path: string,
  options: {
    cash?: ReturnType<typeof createFakeCashService>;
    sales?: ReturnType<typeof createFakeSalesService>;
    role?: 'admin' | 'operator';
  } = {},
) {
  const customers = createFakeCustomerService();
  const rewards = createFakeRewardsService();
  const settings = createFakeSettingsService();
  return renderApp(
    path,
    signedInFake({
      operator: { id: 'op-2', name: 'Marco Prova', role: options.role ?? 'admin' },
    }),
    settings,
    customers,
    rewards,
    createTestCardReader(),
    createFakeCardsService({ customers }),
    createFakeLedgerService({ customers, rewards, settings }),
    createFakeExportService(),
    createFakeKioskService(),
    createFakeOperatorsService(),
    options.cash ?? createFakeCashService({ today: TODAY }),
    options.sales ?? createFakeSalesService({ today: TODAY }),
  );
}

function report(day: string, totalCents: number, electronicCents: number): SalesReport {
  return {
    day,
    totalCents,
    orders: 50,
    departments: [
      {
        level: 'department',
        name: 'CAFFETTERIA',
        revenueCents: totalCents - 1000,
        items: 10,
        orders: 40,
      },
      { level: 'department', name: 'DOLCI', revenueCents: 1000, items: 4, orders: 4 },
    ],
    payments: [
      { method: 'ELETTRONICO', transactions: 5, totalCents: electronicCents },
      { method: 'TOTALE CONTANTI', transactions: 45, totalCents: totalCents - electronicCents },
    ],
    channels: [{ name: 'Banco', orders: 50, revenueCents: totalCents }],
    products: [
      { position: 1, name: 'ESPRESSO\nPROVA', quantity: 40, revenueCents: totalCents - 1000 },
      { position: 2, name: 'BRIOCHE PROVA', quantity: 4, revenueCents: 1000 },
    ],
  };
}

let op = 0;
const nextOp = () => `00000000-0000-4000-8000-${String((op += 1)).padStart(12, '0')}`;

/** Fake closings: 24 and 25 November 2026, with expenses to a supplier, a person and Altro. */
async function cashWithClosings() {
  const cash = createFakeCashService({ today: TODAY });
  const day = async (d: string, fund: number, income: number, card: number) => {
    await cash.service.setDayValue(nextOp(), d, 'fund', fund);
    await cash.service.setDayValue(nextOp(), d, 'corrispettivi', income);
    await cash.service.setDayValue(nextOp(), d, 'card', card);
  };
  await day('2026-11-24', 10_000, 40_000, 10_000);
  await day('2026-11-25', 39_000, 30_000, 5_000);
  await cash.service.addExpense(nextOp(), '2026-11-24', {
    entityId: 'ce-1',
    description: null,
    amountCents: 2_000,
  });
  await cash.service.addExpense(nextOp(), '2026-11-25', {
    entityId: 'ce-1',
    description: null,
    amountCents: 3_000,
  });
  await cash.service.addExpense(nextOp(), '2026-11-25', {
    entityId: 'ce-4',
    description: null,
    amountCents: 5_000,
  });
  await cash.service.addExpense(nextOp(), '2026-11-25', {
    entityId: null,
    description: 'Lampadine',
    amountCents: 1_000,
  });
  return cash;
}

function tile(label: string): HTMLElement {
  const element = screen.getByText(label, { selector: 'dt' }).closest('div');
  if (!element) throw new Error(`no tile ${label}`);
  return element;
}

describe('Statistiche', () => {
  it('shows an operator the lock instead of the page', async () => {
    open('/statistiche', { role: 'operator' });
    expect(await screen.findByText('Solo per gli amministratori')).toBeInTheDocument();
    expect(screen.getByText('Le statistiche le vedono gli amministratori.')).toBeInTheDocument();
  });

  it('says when a period has no data, with the way to add some', async () => {
    open('/statistiche?vista=mese&data=2026-10-01');
    expect(await screen.findByText('Nessun dato per questo periodo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vai alla chiusura di cassa' })).toBeInTheDocument();
  });

  it('sums the month: takings, expenses, their difference and the facts to notice', async () => {
    const cash = await cashWithClosings();
    const sales = createFakeSalesService({
      today: TODAY,
      reports: [report('2026-11-25', 29_000, 5_000)],
    });
    open('/statistiche?vista=mese&data=2026-11-01', { cash, sales });

    expect(await screen.findByRole('heading', { name: 'novembre 2026' })).toBeInTheDocument();
    expect(await screen.findByText('Incasso', { selector: 'dt' })).toBeInTheDocument();
    expect(tile('Incasso')).toHaveTextContent('700,00 €');
    expect(tile('Incasso')).toHaveTextContent('350,00 € al giorno');
    expect(tile('Uscite di cassa')).toHaveTextContent('110,00 €');
    expect(tile('Uscite di cassa')).toHaveTextContent('16% dell’incasso');
    expect(tile('Incasso − uscite')).toHaveTextContent('590,00 €');
    expect(tile('Scontrino medio')).toHaveTextContent('5,80 €');

    const facts = screen.getByRole('region', { name: 'DA NOTARE' });
    expect(facts).toHaveTextContent('Le uscite di cassa sono il 16% dell’incasso.');
    expect(facts).toHaveTextContent('La spesa più alta è Barista Uno: 50,00 €');
    expect(facts).toHaveTextContent('In 1 giorno la chiusura non torna con il file della cassa');

    // Every chart has its numbers as a table.
    const chart = screen.getByRole('region', { name: 'INCASSO E USCITE' });
    expect(
      within(chart).getByRole('row', { name: /mar 24 400,00\s€ 20,00\s€ 380,00\s€/ }),
    ).toBeInTheDocument();
  });

  it('opens each tab: income with the till check, expenses by who was paid, products', async () => {
    const cash = await cashWithClosings();
    const sales = createFakeSalesService({
      today: TODAY,
      reports: [report('2026-11-25', 29_000, 5_000)],
    });
    open('/statistiche?vista=mese&data=2026-11-01', { cash, sales });
    await screen.findByText('Incasso', { selector: 'dt' });

    await userEvent.click(screen.getByRole('tab', { name: 'Entrate' }));
    expect(screen.getByRole('tab', { name: 'Entrate' })).toHaveAttribute('aria-selected', 'true');
    expect(tile('Pagato con carta')).toHaveTextContent('150,00 €');
    expect(tile('Contanti')).toHaveTextContent('550,00 €');
    // 25 Nov: 300 € in the closing, 290 € in the till's file; cards agree.
    const check = screen.getByRole('region', { name: 'QUADRATURA CON LA CASSA' });
    expect(within(check).getByRole('row', { name: /mer 25 10,00\s€ 0,00\s€/ })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'REPARTI' })).toHaveTextContent('CAFFETTERIA');

    await userEvent.click(screen.getByRole('tab', { name: 'Uscite' }));
    expect(tile('Fornitori')).toHaveTextContent('50,00 €');
    expect(tile('Personale')).toHaveTextContent('50,00 €');
    expect(tile('Altro')).toHaveTextContent('10,00 €');
    const suppliers = screen.getByRole('region', { name: 'FORNITORI' });
    expect(
      within(suppliers).getByRole('row', { name: /Forno Prova 50,00\s€ 2 25,00\s€/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'ALTRO' })).toHaveTextContent('Lampadine');

    await userEvent.click(screen.getByRole('tab', { name: 'Prodotti' }));
    expect(screen.getByRole('region', { name: 'PRODOTTI PIÙ VENDUTI' })).toHaveTextContent(
      'ESPRESSO / PROVA',
    );
  });

  it('walks the day from the morning fund to the cash expected in the evening', async () => {
    const cash = await cashWithClosings();
    open('/statistiche?vista=giorno&data=2026-11-25', { cash });
    expect(
      await screen.findByRole('heading', { name: 'mercoledì 25 novembre 2026' }),
    ).toBeInTheDocument();
    const flow = await screen.findByRole('region', { name: 'LA CASSA DEL GIORNO' });
    // 390 + 300 − 50 − 90 = 550 €.
    expect(
      within(flow).getByRole('row', { name: /Atteso in cassa 550,00\s€/ }),
    ).toBeInTheDocument();
    // Entrate B: 390 € found this morning − (100 + 400 − 100 − 20) € expected last night.
    expect(screen.getByRole('region', { name: 'DA NOTARE' })).toHaveTextContent(
      'Entrate B del giorno: 10,00 €',
    );
  });

  it('moves to the period before', async () => {
    const cash = await cashWithClosings();
    open('/statistiche?vista=mese&data=2026-12-01', { cash });
    expect(await screen.findByRole('heading', { name: 'dicembre 2026' })).toBeInTheDocument();
    await screen.findByText('Nessun dato per questo periodo');
    await userEvent.click(screen.getByRole('button', { name: 'Periodo prima' }));
    expect(await screen.findByRole('heading', { name: 'novembre 2026' })).toBeInTheDocument();
    expect(await screen.findByText('Incasso', { selector: 'dt' })).toBeInTheDocument();
  });
});

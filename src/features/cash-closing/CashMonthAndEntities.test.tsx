import { screen, waitFor, within } from '@testing-library/react';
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
import { createFakeSettingsService } from '../../test/fakeSettingsService';
import { parseCsv } from '../../test/parseCsv';
import { renderApp, signedInFake } from '../../test/renderApp';
import { BOM } from '../export/csv';
import { addDays, monthOf, romeToday } from './cashDates';

const TODAY = romeToday();
const MONTH = monthOf(TODAY);

function open(path: string, cash = createFakeCashService()) {
  const customers = createFakeCustomerService();
  const rewards = createFakeRewardsService();
  const settings = createFakeSettingsService();
  const exportService = createFakeExportService();
  const rendered = renderApp(
    path,
    signedInFake({ operator: { id: 'op-2', name: 'Marco Prova', role: 'operator' } }),
    settings,
    customers,
    rewards,
    createTestCardReader(),
    createFakeCardsService({ customers }),
    createFakeLedgerService({ customers, rewards, settings }),
    exportService,
    createFakeKioskService(),
    createFakeOperatorsService(),
    cash,
  );
  return { ...rendered, cash, exportService };
}

describe('Riepilogo del mese', () => {
  it('lists the days of the month and exports the CSV with the columns of the sheet', async () => {
    const cash = createFakeCashService();
    await cash.service.setDayValue('a', TODAY, 'corrispettivi', 44_310);
    await cash.service.setDayValue('b', TODAY, 'card', 24_480);
    await cash.service.setDayValue('c', TODAY, 'fund', 194_000);
    await cash.service.addExpense('d', TODAY, {
      entityId: 'ce-1',
      description: null,
      amountCents: 700,
    });
    const { router, exportService } = open(`/cassa-mese/${MONTH}`, cash);

    const days = await screen.findByRole('list', { name: 'Giorni del mese' });
    expect(within(days).getAllByRole('link')).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'Esporta CSV del mese' }));
    expect(exportService.downloads).toHaveLength(1);
    const file = exportService.downloads[0];
    expect(file?.fileName).toBe(`enjoy-chiusura-cassa-${MONTH}.csv`);
    const [header, row] = parseCsv(file?.content.slice(BOM.length) ?? '');
    expect(header?.slice(0, 4)).toEqual(['Data', 'Entrate B', 'Corrispettivi', 'Forno Prova']);
    expect(header?.at(-1)).toBe('Totale negativo');
    expect(row?.at(-2)).toBe('2131,30');

    await userEvent.click(within(days).getByRole('link'));
    expect(router.state.location.pathname).toBe(`/cassa-giorno/${TODAY}`);
  });

  it('opens the current month for a month after the one of tomorrow', async () => {
    const next = monthOf(addDays(`${MONTH}-28`, 40));
    const { router } = open(`/cassa-mese/${next}`);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/cassa-mese/${MONTH}`));
    expect(await screen.findByText('Nessuna chiusura nel mese')).toBeInTheDocument();
  });
});

describe('Fornitori e persone', () => {
  it('lets an operator add, rename and deactivate an entity', async () => {
    const { cash } = open('/impostazioni/voci-cassa');
    const people = await screen.findByRole('region', { name: 'PERSONE DEL BAR' });
    expect(within(people).getByRole('button', { name: /^Barista Uno/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'Persona del bar' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Nome' }), 'Barista Tre');
    await userEvent.click(screen.getByRole('button', { name: 'Aggiungi' }));
    expect(await within(people).findByRole('button', { name: /^Barista Tre/ })).toBeInTheDocument();

    await userEvent.type(screen.getByRole('textbox', { name: 'Nome' }), 'forno prova');
    await userEvent.click(screen.getByRole('button', { name: 'Aggiungi' }));
    expect(await screen.findByText('Esiste già una voce con questo nome.')).toBeInTheDocument();

    const suppliers = screen.getByRole('region', { name: 'FORNITORI' });
    await userEvent.click(within(suppliers).getByRole('button', { name: /^Forno Prova/ }));
    const name = screen.getByRole('textbox', { name: 'Nome' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Forno Nuovo');
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    expect(await within(suppliers).findByRole('button', { name: /^Forno Nuovo/ })).toBeVisible();

    await userEvent.click(within(suppliers).getByRole('button', { name: /^Forno Nuovo/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Disattiva' }));
    expect(
      await within(suppliers).findByRole('button', { name: /^Forno Nuovo.*Disattivata/ }),
    ).toBeInTheDocument();
    expect(cash.calls.map((call) => call.method)).toEqual([
      'createEntity',
      'createEntity',
      'renameEntity',
      'setEntityActive',
    ]);
  });
});

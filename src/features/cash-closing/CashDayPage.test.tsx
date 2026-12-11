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
import { renderApp, signedInFake } from '../../test/renderApp';
import { addDays, romeToday } from './cashDates';

const TODAY = romeToday();
const YESTERDAY = addDays(TODAY, -1);

/** The whole app at `path` with an operator (not an admin) signed in and `cash` as the backend. */
function open(path: string, cash = createFakeCashService({ operatorName: 'Marco Prova' })) {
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

/** Types `digits` on the keypad of the open editor, as on a POS (1-2-5-0 = 12,50 €). */
async function type(digits: string) {
  const keypad = screen.getByRole('group', { name: 'Tastierino numerico' });
  for (const digit of digits) {
    // oxlint-disable-next-line no-await-in-loop -- the keys are pressed one after the other.
    await userEvent.click(within(keypad).getByRole('button', { name: digit }));
  }
}

async function setValue(label: string, digits: string) {
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^${label}`) }));
  await type(digits);
  await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
  await waitFor(() =>
    expect(screen.queryByRole('group', { name: 'Tastierino numerico' })).not.toBeInTheDocument(),
  );
}

async function addExpense(choice: string, digits: string, description?: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Spesa' }));
  await waitFor(() => expect(screen.getByRole('option', { name: choice })).toBeInTheDocument());
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'A chi' }), choice);
  if (description !== undefined) {
    await userEvent.type(screen.getByRole('textbox', { name: 'Descrizione' }), description);
  }
  await type(digits);
  await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
  await waitFor(() =>
    expect(screen.queryByRole('group', { name: 'Tastierino numerico' })).not.toBeInTheDocument(),
  );
}

function total(name: string) {
  const term = screen.getByText(name, { selector: 'dt' });
  // formatCents puts a no-break space before €.
  return term.nextElementSibling?.textContent?.replaceAll(/\s/g, ' ');
}

describe('Chiusura cassa: the day page', () => {
  it('opens today from /cassa-giorno and from the home header', async () => {
    const { router } = open('/');
    await userEvent.click(await screen.findByRole('link', { name: 'Chiusura cassa' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/cassa-giorno/${TODAY}`));
    expect(await screen.findByRole('heading', { level: 1, name: 'Chiusura cassa' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Giorno dopo' })).toBeEnabled();
  });

  it("opens tomorrow, to set the next morning's Fondo the evening before", async () => {
    const tomorrow = addDays(TODAY, 1);
    const { router, cash } = open(`/cassa-giorno/${TODAY}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Giorno dopo' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/cassa-giorno/${tomorrow}`));
    expect(screen.getByRole('button', { name: 'Giorno dopo' })).toBeDisabled();

    await setValue('Fondo', '194000');
    expect(await screen.findByRole('button', { name: /^Fondo/ })).toHaveTextContent('1.940,00');
    expect(
      cash.calls.some((call) => call.method === 'setDayValue' && call.args[1] === tomorrow),
    ).toBe(true);
  });

  it('never opens a day after tomorrow or something that is not a day', async () => {
    const { router } = open(`/cassa-giorno/${addDays(TODAY, 2)}`);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/cassa-giorno/${TODAY}`));
    await router.navigate('/cassa-giorno/2026-02-30');
    await waitFor(() => expect(router.state.location.pathname).toBe(`/cassa-giorno/${TODAY}`));
  });

  it('records the success scenario of the spec and computes the totals', async () => {
    const { cash } = open(`/cassa-giorno/${TODAY}`);
    expect(await screen.findByRole('button', { name: /^Fondo/ })).toHaveTextContent('Da inserire');

    await setValue('Corrispettivi', '44310');
    await setValue('Carte', '24480');
    await setValue('Fondo', '194000');
    await addExpense('Forno Prova', '700');
    await addExpense('Barista Uno', '4400');

    const expenses = screen.getByRole('list', { name: 'Uscite del giorno' });
    expect(within(expenses).getAllByRole('listitem')).toHaveLength(2);
    expect(total('Totale uscite')).toBe('51,00 €');
    expect(total('Totale positivo')).toBe('2.087,30 €');
    // Nothing the day before: Entrate B stays empty.
    expect(total('Entrate B')).toBe('—');

    // Every write carried its own operation id.
    const ids = cash.calls.map((call) => call.args[0]);
    expect(new Set(ids).size).toBe(5);
    expect(screen.getByText('Spesa aggiunta: Barista Uno 44,00 €')).toBeInTheDocument();
  });

  it('computes Entrate B from the previous day', async () => {
    const cash = createFakeCashService();
    await cash.service.setDayValue('a', YESTERDAY, 'fund', 100_000);
    await cash.service.setDayValue('b', YESTERDAY, 'corrispettivi', 50_000);
    await cash.service.addExpense('c', YESTERDAY, {
      entityId: 'ce-1',
      description: null,
      amountCents: 5000,
    });
    await cash.service.setDayValue('d', TODAY, 'fund', 150_000);
    open(`/cassa-giorno/${TODAY}`, cash);
    await screen.findByRole('button', { name: /^Fondo/ });
    // 1.500,00 − (1.000,00 + 500,00 − 50,00)
    expect(total('Entrate B')).toBe('50,00 €');
  });

  it('asks a description for Altro and corrects an expense with its history', async () => {
    const { cash } = open(`/cassa-giorno/${YESTERDAY}`);
    await screen.findByRole('button', { name: /^Fondo/ });

    await userEvent.click(screen.getByRole('button', { name: 'Spesa' }));
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'A chi' }),
      'Altro (con descrizione)',
    );
    await type('250');
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    expect(screen.getByText('Scrivi una descrizione per la spesa Altro.')).toBeInTheDocument();
    expect(cash.calls).toHaveLength(0);
    await userEvent.type(screen.getByRole('textbox', { name: 'Descrizione' }), 'Ferramenta');
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    await screen.findByRole('button', { name: /^Ferramenta/ });

    await addExpense('Forno Prova', '4400');
    await userEvent.click(screen.getByRole('button', { name: /^Forno Prova/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancella ultima cifra' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancella ultima cifra' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancella ultima cifra' }));
    await type('000');
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    expect(await screen.findByText('Forno Prova: 44,00 € → 40,00 €')).toBeInTheDocument();
    expect(screen.getAllByText(/Marco Prova$/).length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: /^Ferramenta/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Togli' }));
    expect(await screen.findByText('Spesa tolta: Ferramenta 2,50 €')).toBeInTheDocument();
    expect(total('Totale uscite')).toBe('40,00 €');
  });

  it('keeps the operation id after no answer, so Salva again is the same operation', async () => {
    const { cash } = open(`/cassa-giorno/${TODAY}`);
    await screen.findByRole('button', { name: /^Fondo/ });
    await userEvent.click(screen.getByRole('button', { name: /^Fondo/ }));
    await type('100');
    cash.failNext('network');
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    expect(
      await screen.findByText('Nessuna risposta: controlla la connessione e tocca di nuovo Salva.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: 'Tastierino numerico' })).not.toBeInTheDocument(),
    );
    expect(cash.calls).toHaveLength(2);
    expect(cash.calls[0]?.args[0]).toBe(cash.calls[1]?.args[0]);
  });

  it('does not offer a deactivated entity in + Spesa', async () => {
    open(`/cassa-giorno/${TODAY}`);
    await screen.findByRole('button', { name: /^Fondo/ });
    await userEvent.click(screen.getByRole('button', { name: 'Spesa' }));
    await screen.findByRole('option', { name: 'Forno Prova' });
    expect(screen.queryByRole('option', { name: 'Spento Prova' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Fornitori' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Persone del bar' })).toBeInTheDocument();
  });

  it('creates a person from + Spesa and records the expense to it in one Salva', async () => {
    const { cash } = open(`/cassa-giorno/${TODAY}`);
    await screen.findByRole('button', { name: /^Fondo/ });
    await userEvent.click(screen.getByRole('button', { name: 'Spesa' }));
    await screen.findByRole('option', { name: 'Forno Prova' });
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'A chi' }),
      '+ Nuovo fornitore o persona',
    );
    await type('1500');
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    expect(screen.getByText('Scrivi il nome del fornitore.')).toBeInTheDocument();
    expect(cash.calls).toHaveLength(0);

    await userEvent.click(screen.getByRole('radio', { name: 'Persona del bar' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Nome' }), 'Barista Due');
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    await screen.findByRole('button', { name: /^Barista Due/ });
    expect(cash.calls.map((call) => call.method)).toEqual(['createEntity', 'addExpense']);
    expect(cash.calls[0]?.args[0]).toMatchObject({ kind: 'person', name: 'Barista Due' });
    expect(screen.getByText('Spesa aggiunta: Barista Due 15,00 €')).toBeInTheDocument();

    // From now on it is offered like the others, among the people of the bar.
    await userEvent.click(screen.getByRole('button', { name: 'Spesa' }));
    const people = await screen.findByRole('group', { name: 'Persone del bar' });
    expect(within(people).getByRole('option', { name: 'Barista Due' })).toBeInTheDocument();
  });

  it('refuses a name already taken and creates nothing', async () => {
    const { cash } = open(`/cassa-giorno/${TODAY}`);
    await screen.findByRole('button', { name: /^Fondo/ });
    await userEvent.click(screen.getByRole('button', { name: 'Spesa' }));
    await screen.findByRole('option', { name: 'Forno Prova' });
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'A chi' }),
      '+ Nuovo fornitore o persona',
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Nome' }), 'forno prova');
    await type('700');
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    expect(await screen.findByText('Esiste già una voce con questo nome.')).toBeInTheDocument();
    expect(cash.calls.map((call) => call.method)).toEqual(['createEntity']);
  });

  it('points to the new-entity choice when there is no supplier or person yet', async () => {
    open(`/cassa-giorno/${TODAY}`, createFakeCashService({ entities: [] }));
    await screen.findByRole('button', { name: /^Fondo/ });
    await userEvent.click(screen.getByRole('button', { name: 'Spesa' }));
    expect(
      await screen.findByText(/Non c’è ancora nessun fornitore né persona/),
    ).toBeInTheDocument();
  });
});

import { useCallback, useId, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { AppShell } from '../../app/AppShell';
import { formatCents, formatDate, formatTime } from '../../shared/format';
import { Button, ButtonLink } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { ListRow } from '../../shared/ui/ListRow';
import { StatusView } from '../../shared/ui/StatusView';
import { TextField } from '../../shared/ui/TextField';
import { loadErrorText } from '../customers/loadErrorText';
import { useAuth } from '../identity/AuthProvider';
import { AmountKeypad } from '../ledger/AmountKeypad';
import { addDays, formatDayLong, isDay, lastCashDay, monthOf, romeToday } from './cashDates';
import { entrateB, expensesTotal, positiveTotal } from './cashTotals';
import { cashErrorText, isRetryable, usePendingOperation } from './cashWrite';
import { useCashService, useLoad } from './CashServiceProvider';
import { sortEntities } from './sortEntities';
import type {
  CashAuditEntry,
  CashDay,
  CashDayWriteResult,
  CashEntity,
  CashEntityKind,
  CashExpense,
  CashField,
} from './types';
import styles from './CashDayPage.module.css';

const TITLE = 'Chiusura cassa';

const FIELDS: { field: CashField; label: string; hint: string }[] = [
  { field: 'fund', label: 'Fondo', hint: 'Contante in cassa all’apertura' },
  {
    field: 'corrispettivi',
    label: 'Corrispettivi',
    hint: 'Totale della chiusura del registratore',
  },
  { field: 'card', label: 'Carte', hint: 'Totale dei POS' },
];

const FIELD_LABEL: Record<CashField, string> = {
  fund: 'Fondo',
  corrispettivi: 'Corrispettivi',
  card: 'Carte',
};

const FIELD_VALUE = {
  fund: 'fundCents',
  corrispettivi: 'corrispettiviCents',
  card: 'cardCents',
} as const;

/** The Altro choice of the "+ Spesa" menu. */
const OTHER = 'altro';

/** The choice of the "+ Spesa" menu that creates a supplier or a person on the spot. */
const NEW_ENTITY = 'nuova-voce';

type Editor =
  { kind: 'value'; field: CashField } | { kind: 'new' } | { kind: 'expense'; expense: CashExpense };

function expenseLabel(expense: CashExpense): string {
  return expense.entityName ?? expense.description ?? 'Altro';
}

function expenseKind(expense: CashExpense): string {
  if (expense.entityKind === 'supplier') return 'Fornitore';
  if (expense.entityKind === 'person') return 'Persona del bar';
  return 'Altro';
}

function centsText(value: string | null): string {
  return value === null ? 'vuoto' : formatCents(Number(value));
}

/** One line of the history, in words. */
export function auditText(entry: CashAuditEntry): string {
  const label = entry.label ?? '';
  const change = `${centsText(entry.before)} → ${centsText(entry.after)}`;
  if (entry.field === 'expense_added') return `Spesa aggiunta: ${label} ${centsText(entry.after)}`;
  if (entry.field === 'expense_amount') return `${label}: ${change}`;
  if (entry.field === 'expense_description') {
    return `Descrizione: ${entry.before ?? ''} → ${entry.after ?? ''}`;
  }
  if (entry.field === 'expense_removed') return `Spesa tolta: ${label} ${centsText(entry.before)}`;
  return `${FIELD_LABEL[entry.field]}: ${change}`;
}

/** The figure being typed on the keypad. */
function AmountFigure({ label, cents }: { label: string; cents: number }) {
  return (
    <p className={styles.amount}>
      <span className={styles.amountLabel}>{label}</span>
      <output className={styles.amountFigure}>{formatCents(cents)}</output>
    </p>
  );
}

type EditorProps = {
  day: string;
  editor: Editor;
  entities: CashEntity[] | null;
  onDone: (day: CashDay) => void;
  onClose: () => void;
  onReload: () => void;
  /** A supplier or a person created from the editor: added to the list at once. */
  onEntityCreated: (entity: CashEntity) => void;
};

/** The box at the bottom of the screen: one value, a new expense or an expense to change. */
function DayEditor({
  day,
  editor,
  entities,
  onDone,
  onClose,
  onReload,
  onEntityCreated,
}: EditorProps) {
  const service = useCashService();
  const { reportNotEnabled } = useAuth();
  const operation = usePendingOperation();
  const descriptionId = useId();
  const initialCents =
    editor.kind === 'expense' ? editor.expense.amountCents : editor.kind === 'value' ? -1 : 0;
  const [cents, setCents] = useState(initialCents < 0 ? 0 : initialCents);
  const [choice, setChoice] = useState('');
  const [description, setDescription] = useState(
    editor.kind === 'expense' ? (editor.expense.description ?? '') : '',
  );
  const [newKind, setNewKind] = useState<CashEntityKind>('supplier');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const sending = useRef(false);
  // The new entity's id, generated once and kept until a save succeeds (a resend is recognised).
  const newEntityId = useRef<string | null>(null);

  const isNewEntity = editor.kind === 'new' && choice === NEW_ENTITY;
  const isOther =
    (editor.kind === 'new' && choice === OTHER) ||
    (editor.kind === 'expense' && editor.expense.entityId === null);

  async function run(send: (operationId: string) => Promise<CashDayWriteResult>) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = await send(operation.take());
      operation.settle(result.ok ? null : result.error);
      if (result.ok) {
        onDone(result.day);
        return;
      }
      if (result.error === 'forbidden') void reportNotEnabled();
      if (['entity-unavailable', 'expense-removed', 'not-found'].includes(result.error)) onReload();
      setMessage(cashErrorText(result.error));
    } catch {
      setMessage('Servizio non disponibile: riprova tra poco.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  function save() {
    if (editor.kind === 'value') {
      void run((id) => service.setDayValue(id, day, editor.field, cents));
      return;
    }
    if (editor.kind === 'new' && choice === '') {
      setMessage('Scegli a chi è andata la spesa.');
      return;
    }
    if (isNewEntity && newName.trim() === '') {
      setMessage(
        newKind === 'supplier' ? 'Scrivi il nome del fornitore.' : 'Scrivi il nome della persona.',
      );
      return;
    }
    if (isOther && description.trim() === '') {
      setMessage('Scrivi una descrizione per la spesa Altro.');
      return;
    }
    if (cents < 1) {
      setMessage('Inserisci l’importo della spesa.');
      return;
    }
    if (isNewEntity) {
      void run(async (id) => {
        newEntityId.current ??= crypto.randomUUID();
        const created = await service.createEntity({
          id: newEntityId.current,
          kind: newKind,
          name: newName.trim(),
        });
        if (!created.ok) {
          if (!isRetryable(created.error)) newEntityId.current = null;
          return created;
        }
        newEntityId.current = null;
        onEntityCreated(created.entity);
        // From here on the expense goes to the entity just created, also if it has to be resent.
        setChoice(created.entity.id);
        return service.addExpense(id, day, {
          entityId: created.entity.id,
          description: null,
          amountCents: cents,
        });
      });
      return;
    }
    if (editor.kind === 'new') {
      void run((id) =>
        service.addExpense(id, day, {
          entityId: choice === OTHER ? null : choice,
          description: choice === OTHER ? description.trim() : null,
          amountCents: cents,
        }),
      );
      return;
    }
    const { expense } = editor;
    void run((id) =>
      service.updateExpense(id, expense.id, {
        amountCents: cents,
        description: expense.entityId === null ? description.trim() : null,
      }),
    );
  }

  function remove() {
    if (editor.kind !== 'expense') return;
    const { expense } = editor;
    void run((id) => service.removeExpense(id, expense.id));
  }

  const active = sortEntities((entities ?? []).filter((entity) => entity.active));
  const noEntities = entities !== null && active.length === 0;
  let title: string;
  if (editor.kind === 'value') title = FIELD_LABEL[editor.field];
  else if (editor.kind === 'new') title = 'Nuova spesa';
  else title = expenseLabel(editor.expense);

  return (
    <section aria-labelledby={`${descriptionId}-title`} className={styles.editor}>
      <h2 id={`${descriptionId}-title`} className={styles.editorTitle}>
        {title}
      </h2>
      {editor.kind === 'new' && (
        <label className={styles.selectField}>
          <span className={styles.selectLabel}>A chi</span>
          <select
            className={styles.select}
            value={choice}
            onChange={(event) => {
              setChoice(event.target.value);
              setMessage(null);
            }}
          >
            <option value="">Scegli…</option>
            <optgroup label="Fornitori">
              {active
                .filter((entity) => entity.kind === 'supplier')
                .map((entity) => (
                  <option key={entity.id} value={entity.id}>
                    {entity.name}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Persone del bar">
              {active
                .filter((entity) => entity.kind === 'person')
                .map((entity) => (
                  <option key={entity.id} value={entity.id}>
                    {entity.name}
                  </option>
                ))}
            </optgroup>
            <option value={OTHER}>Altro (con descrizione)</option>
            <option value={NEW_ENTITY}>+ Nuovo fornitore o persona</option>
          </select>
        </label>
      )}
      {editor.kind === 'new' && noEntities && choice === '' && (
        <p className={styles.hint}>
          Non c’è ancora nessun fornitore né persona: scegli «+ Nuovo fornitore o persona» per
          aggiungerne uno.
        </p>
      )}
      {isNewEntity && (
        <>
          <fieldset className={styles.kinds}>
            <legend className={styles.legend}>Tipo</legend>
            {(['supplier', 'person'] as const).map((value) => (
              <label key={value} className={styles.kind}>
                <input
                  type="radio"
                  name={`${descriptionId}-kind`}
                  value={value}
                  checked={newKind === value}
                  onChange={() => {
                    setNewKind(value);
                    setMessage(null);
                  }}
                />
                {value === 'supplier' ? 'Fornitore' : 'Persona del bar'}
              </label>
            ))}
          </fieldset>
          <TextField
            label="Nome"
            hint="Resta nell’elenco per le prossime spese; si gestisce anche da Impostazioni."
            value={newName}
            onChange={setNewName}
            maxLength={60}
            autoComplete="off"
          />
        </>
      )}
      {isOther && (
        <TextField
          label="Descrizione"
          value={description}
          onChange={setDescription}
          maxLength={80}
          autoComplete="off"
        />
      )}
      <AmountFigure label={editor.kind === 'value' ? 'VALORE' : 'IMPORTO'} cents={cents} />
      <AmountKeypad value={cents} onChange={setCents} />
      <p className={styles.message} aria-live="polite">
        {message}
      </p>
      <div className={styles.editorActions}>
        {editor.kind === 'expense' && (
          <Button variant="danger-secondary" onClick={remove} disabled={busy}>
            Togli
          </Button>
        )}
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Annulla
        </Button>
        <Button onClick={save} busy={busy}>
          Salva
        </Button>
      </div>
    </section>
  );
}

function DayNavigation({ day, lastDay }: { day: string; lastDay: string }) {
  const navigate = useNavigate();
  const go = (next: string) => void navigate(`/cassa-giorno/${next}`);
  return (
    <nav aria-label="Giorno" className={styles.dayNav}>
      <button
        type="button"
        className={styles.navButton}
        aria-label="Giorno prima"
        onClick={() => go(addDays(day, -1))}
      >
        <Icon name="chevron-left" />
      </button>
      <div className={styles.dayLabel}>
        <h2 className={styles.dayTitle}>{formatDayLong(day)}</h2>
        <label className={styles.datePicker}>
          <span>Scegli il giorno</span>
          <input
            type="date"
            value={day}
            max={lastDay}
            onChange={(event) => {
              const next = event.target.value;
              if (isDay(next) && next <= lastDay) go(next);
            }}
          />
        </label>
      </div>
      <button
        type="button"
        className={styles.navButton}
        aria-label="Giorno dopo"
        disabled={day >= lastDay}
        onClick={() => go(addDays(day, 1))}
      >
        <Icon name="chevron-right" />
      </button>
    </nav>
  );
}

function money(cents: number | null): string {
  return cents === null ? '—' : formatCents(cents);
}

function DayContent({
  day,
  onEdit,
  editing,
}: {
  day: CashDay;
  onEdit: (editor: Editor) => void;
  editing: boolean;
}) {
  const outflow = expensesTotal(day.expenses);
  const positive = positiveTotal(day, outflow);
  const extra = entrateB(day.fundCents, day.previous);
  return (
    <>
      <section aria-labelledby="cash-values" className={styles.section}>
        <h2 id="cash-values" className={styles.sectionTitle}>
          VALORI DEL GIORNO
        </h2>
        <ul className={styles.list}>
          {FIELDS.map(({ field, label, hint }) => {
            const value = day[FIELD_VALUE[field]];
            return (
              <ListRow
                key={field}
                title={label}
                subtitle={hint}
                trailing={
                  <span className={value === null ? styles.missing : styles.value}>
                    {value === null ? 'Da inserire' : formatCents(value)}
                  </span>
                }
                {...(editing ? {} : { onClick: () => onEdit({ kind: 'value', field }) })}
              />
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="cash-expenses" className={styles.section}>
        <h2 id="cash-expenses" className={styles.sectionTitle}>
          USCITE
        </h2>
        {day.expenses.length === 0 ? (
          <p className={styles.empty}>Nessuna uscita registrata.</p>
        ) : (
          <ul className={styles.list} aria-label="Uscite del giorno">
            {day.expenses.map((expense) => (
              <ListRow
                key={expense.id}
                title={expenseLabel(expense)}
                subtitle={expenseKind(expense)}
                trailing={<span className={styles.value}>{formatCents(expense.amountCents)}</span>}
                {...(editing ? {} : { onClick: () => onEdit({ kind: 'expense', expense }) })}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="cash-totals" className={styles.section}>
        <h2 id="cash-totals" className={styles.sectionTitle}>
          TOTALI
        </h2>
        <dl className={styles.totals}>
          <div className={styles.total}>
            <dt>Totale uscite</dt>
            <dd>{formatCents(outflow)}</dd>
          </div>
          <div className={styles.total}>
            <dt>Totale positivo</dt>
            <dd className={styles.strong}>{formatCents(positive)}</dd>
          </div>
          <div className={styles.total}>
            <dt>Entrate B</dt>
            <dd>{money(extra)}</dd>
          </div>
        </dl>
        <p className={styles.note}>
          Totale positivo = Fondo + Corrispettivi − Carte − Totale uscite.{' '}
          {day.previous === null
            ? 'Entrate B resta vuota: il giorno prima non ha una chiusura.'
            : 'Entrate B = Fondo di oggi − Totale positivo del giorno prima.'}
        </p>
      </section>

      <ButtonLink variant="secondary" block to={`/cassa-mese/${monthOf(day.day)}`}>
        Riepilogo del mese
      </ButtonLink>

      <section aria-labelledby="cash-history" className={styles.section}>
        <h2 id="cash-history" className={styles.sectionTitle}>
          STORICO DELLE MODIFICHE
        </h2>
        {day.audit.length === 0 ? (
          <p className={styles.empty}>Nessuna modifica.</p>
        ) : (
          <ol className={styles.history}>
            {day.audit.map((entry) => (
              <li key={entry.id} className={styles.historyItem}>
                <span className={styles.historyText}>{auditText(entry)}</span>
                <span className={styles.historyMeta}>
                  {formatDate(entry.at)}, {formatTime(entry.at)} · {entry.operatorName}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

function DayScreen({ day, today }: { day: string; today: string }) {
  const service = useCashService();
  const fetchDay = useCallback(() => service.getDay(day), [service, day]);
  const fetchEntities = useCallback(() => service.listEntities(), [service]);
  const load = useLoad(fetchDay);
  const entities = useLoad(fetchEntities);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  function open(next: Editor) {
    setEditor(next);
    setEditorKey((key) => key + 1);
    if (next.kind === 'new') entities.reload();
  }

  let content;
  if (load.status === 'loading') {
    content = <StatusView kind="loading" />;
  } else if (load.status === 'error') {
    content = (
      <StatusView
        kind="error"
        title="Chiusura non caricata"
        description={loadErrorText(load.error)}
        onRetry={() => {
          load.reload();
          heading.current?.focus();
        }}
      />
    );
  } else {
    content = <DayContent day={load.value} onEdit={open} editing={editor !== null} />;
  }

  const actions =
    editor === null ? (
      <Button
        block
        icon="plus"
        onClick={() => open({ kind: 'new' })}
        disabled={load.status !== 'done'}
      >
        Spesa
      </Button>
    ) : (
      <DayEditor
        key={editorKey}
        day={day}
        editor={editor}
        entities={entities.status === 'done' ? entities.value : null}
        onDone={(saved) => {
          load.apply(saved);
          setEditor(null);
        }}
        onClose={() => setEditor(null)}
        onReload={load.reload}
        onEntityCreated={(created) => {
          const known = entities.status === 'done' ? entities.value : [];
          entities.apply(sortEntities([...known.filter((e) => e.id !== created.id), created]));
          // Also picks up the rest of the list if it was still loading.
          entities.reload();
        }}
      />
    );

  return (
    <AppShell
      width="narrow"
      title={TITLE}
      backTo="/"
      headingRef={heading}
      actions={actions}
      actionsTone={editor === null ? undefined : 'raised'}
    >
      <DayNavigation day={day} lastDay={addDays(today, 1)} />
      {content}
    </AppShell>
  );
}

/**
 * Chiusura cassa (`/cassa-giorno/:data`, SPEC-cash-closing point 2): the day's values, its expenses,
 * the computed totals and the history. Days up to tomorrow in Rome can be opened, so the evening
 * closing can already set the next morning's Fondo. Without a day, or with a later one or something
 * that is not a day, it opens today.
 */
export function CashDayPage() {
  const { data } = useParams();
  const today = romeToday();
  if (data === undefined || !isDay(data) || data > lastCashDay()) {
    return <Navigate to={`/cassa-giorno/${today}`} replace />;
  }
  return <DayScreen key={data} day={data} today={today} />;
}

import { useCallback, useRef, useState } from 'react';
import { AppShell } from '../../app/AppShell';
import { Button } from '../../shared/ui/Button';
import { ListRow } from '../../shared/ui/ListRow';
import { StatusView } from '../../shared/ui/StatusView';
import { TextField } from '../../shared/ui/TextField';
import { loadErrorText } from '../customers/loadErrorText';
import { useAuth } from '../identity/AuthProvider';
import { cashErrorText, isRetryable } from './cashWrite';
import { useCashService, useLoad } from './CashServiceProvider';
import { sortEntities } from './sortEntities';
import type { CashEntity, CashEntityKind, CashEntityWriteResult } from './types';
import styles from './CashEntitiesPage.module.css';

const TITLE = 'Fornitori e persone';

const GROUPS: { kind: CashEntityKind; title: string; id: string }[] = [
  { kind: 'supplier', title: 'FORNITORI', id: 'cash-suppliers' },
  { kind: 'person', title: 'PERSONE DEL BAR', id: 'cash-people' },
];

type FormProps = {
  editing: CashEntity | undefined;
  onSaved: (entity: CashEntity) => void;
  onCancel: () => void;
};

/** The box at the bottom: "Nuova voce", or "Modifica voce" for the entity tapped in the list. */
function EntityForm({ editing, onSaved, onCancel }: FormProps) {
  const service = useCashService();
  const { reportNotEnabled } = useAuth();
  const [kind, setKind] = useState<CashEntityKind>('supplier');
  const [name, setName] = useState(editing?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const sending = useRef(false);
  // The new entity's id, generated once and kept until a save succeeds (a resend is recognised).
  const newId = useRef<string | null>(null);

  async function run(send: () => Promise<CashEntityWriteResult>, keepId = false) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = await send();
      if (result.ok) {
        newId.current = null;
        setName('');
        onSaved(result.entity);
        return;
      }
      if (!keepId || !isRetryable(result.error)) newId.current = null;
      if (result.error === 'forbidden') void reportNotEnabled();
      setMessage(cashErrorText(result.error));
    } catch {
      setMessage('Servizio non disponibile: riprova tra poco.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  function save() {
    if (name.trim() === '') {
      setMessage('Scrivi il nome.');
      return;
    }
    if (editing) {
      void run(() => service.renameEntity(editing.id, name.trim()));
      return;
    }
    newId.current ??= crypto.randomUUID();
    const id = newId.current;
    void run(() => service.createEntity({ id, kind, name: name.trim() }), true);
  }

  return (
    <section aria-labelledby="cash-entity-form" className={styles.form}>
      <h2 id="cash-entity-form" className={styles.formTitle}>
        {editing ? 'Modifica voce' : 'Nuova voce'}
      </h2>
      {!editing && (
        <fieldset className={styles.kinds}>
          <legend className={styles.legend}>Tipo</legend>
          {(['supplier', 'person'] as const).map((value) => (
            <label key={value} className={styles.kind}>
              <input
                type="radio"
                name="cash-entity-kind"
                value={value}
                checked={kind === value}
                onChange={() => setKind(value)}
              />
              {value === 'supplier' ? 'Fornitore' : 'Persona del bar'}
            </label>
          ))}
        </fieldset>
      )}
      <TextField label="Nome" value={name} onChange={setName} maxLength={60} autoComplete="off" />
      <p className={styles.message} aria-live="polite">
        {message}
      </p>
      <div className={styles.actions}>
        {editing && (
          <>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void run(() => service.setEntityActive(editing.id, !editing.active))}
            >
              {editing.active ? 'Disattiva' : 'Riattiva'}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={onCancel}>
              Annulla
            </Button>
          </>
        )}
        <Button busy={busy} onClick={save}>
          {editing ? 'Salva' : 'Aggiungi'}
        </Button>
      </div>
    </section>
  );
}

/**
 * Fornitori e persone (`/impostazioni/voci-cassa`, SPEC-cash-closing point 5): the entities offered
 * by "+ Spesa". Every operator manages them (same rights for all). A deactivated entity is no longer
 * offered but stays in the history and the export; nothing is deleted.
 */
export function CashEntitiesPage() {
  const service = useCashService();
  const fetchEntities = useCallback(() => service.listEntities(), [service]);
  const load = useLoad(fetchEntities);
  const heading = useRef<HTMLHeadingElement>(null);
  const [editingId, setEditingId] = useState<string>();
  const [formKey, setFormKey] = useState(0);
  const entities = load.status === 'done' ? load.value : [];
  const editing = entities.find((entity) => entity.id === editingId);

  function saved(entity: CashEntity) {
    load.apply(sortEntities([...entities.filter((e) => e.id !== entity.id), entity]));
    setEditingId(undefined);
    setFormKey((key) => key + 1);
    load.reload();
  }

  function edit(id: string | undefined) {
    setEditingId(id);
    setFormKey((key) => key + 1);
  }

  let content;
  if (load.status === 'loading') content = <StatusView kind="loading" />;
  else if (load.status === 'error') {
    content = (
      <StatusView
        kind="error"
        title="Voci non caricate"
        description={loadErrorText(load.error)}
        onRetry={() => {
          load.reload();
          heading.current?.focus();
        }}
      />
    );
  } else {
    content = GROUPS.map((group) => {
      const items = entities.filter((entity) => entity.kind === group.kind);
      return (
        <section key={group.kind} aria-labelledby={group.id} className={styles.section}>
          <h2 id={group.id} className={styles.sectionTitle}>
            {group.title}
          </h2>
          {items.length === 0 ? (
            <p className={styles.empty}>Nessuna voce.</p>
          ) : (
            <ul className={styles.list}>
              {items.map((entity) => (
                <ListRow
                  key={entity.id}
                  title={entity.name}
                  subtitle={entity.active ? 'Attiva' : 'Disattivata: non compare in + Spesa'}
                  onClick={() => edit(entity.id)}
                />
              ))}
            </ul>
          )}
        </section>
      );
    });
  }

  return (
    <AppShell
      width="narrow"
      title={TITLE}
      backTo="/impostazioni"
      headingRef={heading}
      actionsTone="raised"
      actions={
        <EntityForm
          key={formKey}
          editing={editing}
          onSaved={saved}
          onCancel={() => edit(undefined)}
        />
      }
    >
      {content}
    </AppShell>
  );
}

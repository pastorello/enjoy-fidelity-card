import { useCallback, useId, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router';
import { AppShell } from '../../app/AppShell';
import { formatCents, formatInteger } from '../../shared/format';
import { AdminsOnly } from '../../shared/ui/AdminsOnly';
import { Button } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { StatusView } from '../../shared/ui/StatusView';
import { addDays, formatDayLong, romeToday } from '../cash-closing/cashDates';
import { useLoad } from '../cash-closing/CashServiceProvider';
import { loadErrorText } from '../customers/loadErrorText';
import { useCurrentOperator } from '../identity/AuthProvider';
import { parseSalesReport, SalesReportError } from './parseSalesReport';
import { readXlsxRows, XlsxError } from './readXlsx';
import { useSalesService } from './SalesServiceProvider';
import type { SalesImportResult, SalesRange, SalesReport } from './types';
import styles from './SalesUploadPage.module.css';

const TITLE = 'Carica vendite';

type Upload =
  | { id: string; fileName: string; state: 'working' }
  | { id: string; fileName: string; state: 'failed'; message: string }
  | {
      id: string;
      fileName: string;
      state: 'saved' | 'unchanged' | 'replaced' | 'exists' | 'replacing';
      report: SalesReport;
    }
  | { id: string; fileName: string; state: 'not-saved'; report: SalesReport; message: string };

/** Why a file could not be read, in the words of the screen. */
export function readErrorText(error: unknown): string {
  if (error instanceof XlsxError) {
    return error.reason === 'not-xlsx'
      ? 'Non è un file Excel delle statistiche: esporta di nuovo dalla cassa e riprova.'
      : 'Il file è rovinato o incompleto: esportalo di nuovo dalla cassa.';
  }
  if (error instanceof SalesReportError) {
    if (error.reason === 'not-one-day') {
      return 'Il file riguarda più giorni: esporta le statistiche di un giorno alla volta.';
    }
    return 'Non sembra un file «Statistiche Vendite» della cassa.';
  }
  return 'File non letto: riprova.';
}

function importErrorText(result: Extract<SalesImportResult, { ok: false }>): string {
  switch (result.error) {
    case 'future-day':
      return 'Il file è di un giorno futuro: controlla la data della cassa.';
    case 'forbidden':
      return 'Il tuo account non può caricare le vendite.';
    case 'invalid':
      return 'Il server ha rifiutato i dati del file: esportalo di nuovo dalla cassa.';
    case 'network':
      return 'Non salvato: controlla la connessione e riprova.';
    default:
      return 'Non salvato: riprova.';
  }
}

async function readReport(file: File): Promise<SalesReport> {
  const rows = await readXlsxRows(await file.arrayBuffer());
  return parseSalesReport(rows);
}

function UploadRow({
  upload,
  onReplace,
  onRetry,
}: {
  upload: Upload;
  onReplace: (upload: Upload) => void;
  onRetry: (upload: Upload) => void;
}) {
  const report = 'report' in upload ? upload.report : null;
  let status: string;
  let tone: 'ok' | 'warn' | 'error' | 'busy' = 'ok';
  switch (upload.state) {
    case 'working':
      status = 'Lettura e salvataggio…';
      tone = 'busy';
      break;
    case 'replacing':
      status = 'Sostituzione…';
      tone = 'busy';
      break;
    case 'saved':
      status = 'Caricato';
      break;
    case 'replaced':
      status = 'Sostituito con questo file';
      break;
    case 'unchanged':
      status = 'Già caricato, identico: nessun doppione';
      break;
    case 'exists':
      status = 'Questo giorno è già caricato con dati diversi.';
      tone = 'warn';
      break;
    case 'failed':
    case 'not-saved':
      status = upload.message;
      tone = 'error';
      break;
  }
  return (
    <li className={styles.upload} data-tone={tone}>
      <div className={styles.uploadHead}>
        <Icon
          name={
            tone === 'busy'
              ? 'loader-circle'
              : tone === 'error'
                ? 'circle-alert'
                : tone === 'warn'
                  ? 'triangle-alert'
                  : 'check'
          }
          size={20}
          className={tone === 'busy' ? styles.spinner : styles.statusIcon}
        />
        <div className={styles.uploadText}>
          <span className={styles.uploadTitle}>
            {report ? formatDayLong(report.day) : upload.fileName}
          </span>
          {report && (
            <span className={styles.uploadFigures}>
              {formatCents(report.totalCents)} · {formatInteger(report.orders)} scontrini ·{' '}
              {report.products.length} prodotti
            </span>
          )}
          <span className={styles.uploadStatus}>{status}</span>
        </div>
      </div>
      {upload.state === 'exists' && (
        <Button variant="secondary" block onClick={() => onReplace(upload)}>
          Sostituisci con questo file
        </Button>
      )}
      {upload.state === 'not-saved' && (
        <Button variant="secondary" block onClick={() => onRetry(upload)}>
          Riprova
        </Button>
      )}
    </li>
  );
}

function RecentDays({ range, today }: { range: SalesRange; today: string }) {
  const loaded = new Set(range.days.map((day) => day.day));
  const missing: string[] = [];
  for (let i = 30; i >= 1; i -= 1) {
    const day = addDays(today, -i);
    if (!loaded.has(day)) missing.push(day);
  }
  const recent = range.days.toReversed().slice(0, 10);
  return (
    <>
      <section aria-labelledby="sales-missing" className={styles.section}>
        <h2 id="sales-missing" className={styles.sectionTitle}>
          ULTIMI 30 GIORNI
        </h2>
        {missing.length === 0 ? (
          <p className={styles.note}>Tutti i giorni sono caricati.</p>
        ) : (
          <>
            <p className={styles.note}>
              {missing.length === 1 ? 'Manca 1 giorno' : `Mancano ${missing.length} giorni`} (o il
              bar era chiuso):
            </p>
            <ul className={styles.missing}>
              {missing.map((day) => (
                <li key={day}>{formatDayLong(day)}</li>
              ))}
            </ul>
          </>
        )}
      </section>
      {recent.length > 0 && (
        <section aria-labelledby="sales-recent" className={styles.section}>
          <h2 id="sales-recent" className={styles.sectionTitle}>
            ULTIMI CARICATI
          </h2>
          <ul className={styles.recent}>
            {recent.map((day) => (
              <li key={day.day}>
                <Link to={`/statistiche?vista=giorno&data=${day.day}`} className={styles.recentRow}>
                  <span className={styles.recentText}>
                    <span>{formatDayLong(day.day)}</span>
                    <span className={styles.recentWho}>Caricato da {day.uploadedBy}</span>
                  </span>
                  <span className={styles.recentTotal}>{formatCents(day.totalCents)}</span>
                  <Icon name="chevron-right" size={20} className={styles.chevron} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/**
 * Carica vendite (`/statistiche/carica`, SPEC-sales point 2): one or more "Statistiche Vendite" files
 * exported from the till, read on the phone and saved one day each. The same file again is
 * recognised and changes nothing; a different file for a stored day asks before replacing it.
 * Administrators only (owner decision 2026-12-10).
 */
export function SalesUploadPage() {
  const operator = useCurrentOperator();
  if (operator.role !== 'admin') {
    return (
      <AdminsOnly
        title={TITLE}
        description="I file delle vendite li caricano gli amministratori."
      />
    );
  }
  return <SalesUpload />;
}

function SalesUpload() {
  const service = useSalesService();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const today = romeToday();
  const fetchRecent = useCallback(
    () => service.getRange(addDays(today, -59), today),
    [service, today],
  );
  const recent = useLoad(fetchRecent);
  const next = useRef(0);

  const update = (id: string, change: Upload) =>
    setUploads((list) => list.map((item) => (item.id === id ? change : item)));

  async function save(id: string, fileName: string, report: SalesReport, replace: boolean) {
    let result: SalesImportResult;
    try {
      result = await service.importReport(report, fileName, replace);
    } catch (error) {
      update(id, { id, fileName, state: 'not-saved', report, message: loadErrorText(error) });
      return;
    }
    if (!result.ok) {
      update(id, { id, fileName, state: 'not-saved', report, message: importErrorText(result) });
      return;
    }
    const state =
      result.status === 'created'
        ? 'saved'
        : result.status === 'replaced'
          ? 'replaced'
          : result.status;
    update(id, { id, fileName, state, report });
    if (result.status === 'created' || result.status === 'replaced') recent.reload();
  }

  async function handle(file: File) {
    next.current += 1;
    const id = `upload-${next.current}`;
    setUploads((list) => [{ id, fileName: file.name, state: 'working' }, ...list]);
    let report: SalesReport;
    try {
      report = await readReport(file);
    } catch (error) {
      update(id, { id, fileName: file.name, state: 'failed', message: readErrorText(error) });
      return;
    }
    await save(id, file.name, report, false);
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    // One after the other: two files of the same day never race.
    void files.reduce<Promise<void>>(
      (chain, file) => chain.then(() => handle(file)),
      Promise.resolve(),
    );
  }

  function replaceDay(upload: Upload) {
    if (!('report' in upload)) return;
    update(upload.id, { ...upload, state: 'replacing' });
    void save(upload.id, upload.fileName, upload.report, true);
  }

  function retry(upload: Upload) {
    if (!('report' in upload)) return;
    update(upload.id, { id: upload.id, fileName: upload.fileName, state: 'working' });
    void save(upload.id, upload.fileName, upload.report, false);
  }

  return (
    <AppShell title={TITLE} backTo="/statistiche">
      <p className={styles.intro}>
        Dalla cassa esporta le <strong>Statistiche Vendite</strong> di un giorno (file .xls) e
        sceglile qui. Puoi caricarne più di una insieme; un file già caricato non crea doppioni.
      </p>
      <label htmlFor={inputId} className={styles.picker}>
        <Icon name="upload" />
        Scegli i file della cassa
      </label>
      <input
        ref={input}
        id={inputId}
        type="file"
        accept=".xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        multiple
        className={styles.input}
        onChange={choose}
      />
      {uploads.length > 0 && (
        <ul className={styles.uploads} aria-label="File scelti" aria-live="polite">
          {uploads.map((upload) => (
            <UploadRow key={upload.id} upload={upload} onReplace={replaceDay} onRetry={retry} />
          ))}
        </ul>
      )}
      {recent.status === 'loading' && <StatusView kind="loading" />}
      {recent.status === 'error' && (
        <StatusView
          kind="error"
          title="Giorni caricati non letti"
          description={loadErrorText(recent.error)}
          onRetry={recent.reload}
        />
      )}
      {recent.status === 'done' && <RecentDays range={recent.value} today={today} />}
    </AppShell>
  );
}

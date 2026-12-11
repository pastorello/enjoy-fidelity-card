import { useCallback, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { AppShell } from '../../app/AppShell';
import { formatCents } from '../../shared/format';
import { Button, ButtonLink } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { StatusView } from '../../shared/ui/StatusView';
import { loadErrorText } from '../customers/loadErrorText';
import { useExportDownload } from '../export/ExportServiceProvider';
import {
  addMonths,
  formatDayShort,
  formatMonth,
  isMonth,
  lastCashDay,
  monthOf,
  romeToday,
} from './cashDates';
import { buildCashMonthCsv, cashMonthFileName } from './cashCsv';
import { monthSummary } from './cashTotals';
import { useCashService, useLoad } from './CashServiceProvider';
import type { CashMonth } from './types';
import styles from './CashMonthPage.module.css';

const TITLE = 'Riepilogo del mese';

function MonthTable({ month }: { month: CashMonth }) {
  const { rows, totals } = monthSummary(month);
  if (rows.length === 0) {
    return (
      <StatusView
        kind="empty"
        icon="search"
        title="Nessuna chiusura nel mese"
        description="Le chiusure registrate compaiono qui."
      />
    );
  }
  return (
    <>
      <ul className={styles.days} aria-label="Giorni del mese">
        {rows.map((row) => (
          <li key={row.day}>
            <Link to={`/cassa-giorno/${row.day}`} className={styles.day}>
              <span className={styles.dayName}>{formatDayShort(row.day)}</span>
              <span className={styles.figures}>
                <span>Corrisp. {formatCents(row.corrispettiviCents ?? 0)}</span>
                <span>Carte {formatCents(row.cardCents ?? 0)}</span>
                <span>Uscite {formatCents(row.expensesCents)}</span>
              </span>
              <span className={styles.positive}>{formatCents(row.positiveCents)}</span>
              <Icon name="chevron-right" size={20} className={styles.chevron} />
            </Link>
          </li>
        ))}
      </ul>
      <dl className={styles.totals} aria-label="Totali del mese">
        <div className={styles.total}>
          <dt>Corrispettivi</dt>
          <dd>{formatCents(totals.corrispettiviCents)}</dd>
        </div>
        <div className={styles.total}>
          <dt>Carte</dt>
          <dd>{formatCents(totals.cardCents)}</dd>
        </div>
        <div className={styles.total}>
          <dt>Totale uscite</dt>
          <dd>{formatCents(totals.expensesCents)}</dd>
        </div>
      </dl>
      <p className={styles.note}>
        Per ogni giorno, a destra, il Totale positivo. Tocca un giorno per aprirlo.
      </p>
    </>
  );
}

function MonthScreen({ month, current }: { month: string; current: string }) {
  const service = useCashService();
  const download = useExportDownload();
  const fetchMonth = useCallback(() => service.getMonth(month), [service, month]);
  const load = useLoad(fetchMonth);
  const heading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function exportCsv() {
    if (load.status !== 'done') return;
    download(cashMonthFileName(month), buildCashMonthCsv(load.value));
    setNotice('File scaricato: si apre con Excel o Google Fogli.');
  }

  let content;
  if (load.status === 'loading') content = <StatusView kind="loading" />;
  else if (load.status === 'error') {
    content = (
      <StatusView
        kind="error"
        title="Riepilogo non caricato"
        description={loadErrorText(load.error)}
        onRetry={() => {
          load.reload();
          heading.current?.focus();
        }}
      />
    );
  } else content = <MonthTable month={load.value} />;

  return (
    <AppShell
      width="narrow"
      title={TITLE}
      backTo={`/cassa-giorno/${month === current ? romeToday() : `${month}-01`}`}
      headingRef={heading}
      actions={
        <Button
          block
          variant="secondary"
          icon="download"
          onClick={exportCsv}
          disabled={load.status !== 'done'}
        >
          Esporta CSV del mese
        </Button>
      }
    >
      <nav aria-label="Mese" className={styles.monthNav}>
        <ButtonLink
          variant="secondary"
          to={`/cassa-mese/${addMonths(month, -1)}`}
          aria-label="Mese prima"
        >
          <Icon name="chevron-left" />
        </ButtonLink>
        <h2 className={styles.monthTitle}>{formatMonth(month)}</h2>
        {month < current ? (
          <ButtonLink
            variant="secondary"
            to={`/cassa-mese/${addMonths(month, 1)}`}
            aria-label="Mese dopo"
          >
            <Icon name="chevron-right" />
          </ButtonLink>
        ) : (
          <span className={styles.navSpacer} />
        )}
      </nav>
      <p className={styles.notice} aria-live="polite">
        {notice}
      </p>
      {content}
    </AppShell>
  );
}

/**
 * Riepilogo del mese (`/cassa-mese/:mese`, SPEC-cash-closing points 6 and 7): the days with a closing
 * and the month's totals, and the CSV with the columns of the sheet. A month after the one of
 * tomorrow (the last day a closing can be written), or not a month, opens the current one.
 */
export function CashMonthPage() {
  const { mese } = useParams();
  const current = monthOf(romeToday());
  if (mese === undefined || !isMonth(mese) || mese > monthOf(lastCashDay())) {
    return <Navigate to={`/cassa-mese/${current}`} replace />;
  }
  return <MonthScreen key={mese} month={mese} current={current} />;
}

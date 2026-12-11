import { useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { AppShell } from '../../app/AppShell';
import { AdminsOnly } from '../../shared/ui/AdminsOnly';
import { ButtonLink } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { StatusView } from '../../shared/ui/StatusView';
import { addDays, isDay, romeToday } from '../cash-closing/cashDates';
import { useCashService, useLoad } from '../cash-closing/CashServiceProvider';
import { loadErrorText } from '../customers/loadErrorText';
import { useCurrentOperator } from '../identity/AuthProvider';
import {
  comparisonPeriod,
  periodLabel,
  periodOf,
  shiftPeriod,
  type PeriodKind,
} from '../sales/salesStats';
import { useSalesService } from '../sales/SalesServiceProvider';
import { derive, type StatisticsData } from './statisticsData';
import { ExpensesTab, IncomeTab, OverviewTab, ProductsTab } from './StatisticsTabs';
import { Toggle } from './StatisticsParts';
import styles from './StatisticsPage.module.css';

const TITLE = 'Statistiche';

const KINDS: { kind: PeriodKind; param: string; label: string }[] = [
  { kind: 'day', param: 'giorno', label: 'Giorno' },
  { kind: 'week', param: 'settimana', label: 'Settimana' },
  { kind: 'month', param: 'mese', label: 'Mese' },
  { kind: 'year', param: 'anno', label: 'Anno' },
];

type Tab = 'panoramica' | 'entrate' | 'uscite' | 'prodotti';

const TABS: { tab: Tab; label: string }[] = [
  { tab: 'panoramica', label: 'Panoramica' },
  { tab: 'entrate', label: 'Entrate' },
  { tab: 'uscite', label: 'Uscite' },
  { tab: 'prodotti', label: 'Prodotti' },
];

function kindOf(param: string | null): PeriodKind {
  return KINDS.find((k) => k.param === param)?.kind ?? 'month';
}

function paramOf(kind: PeriodKind): string {
  return KINDS.find((k) => k.kind === kind)?.param ?? 'mese';
}

function tabOf(param: string | null): Tab {
  return TABS.find((t) => t.tab === param)?.tab ?? 'panoramica';
}

type Loaded = StatisticsData & {
  /** The first day with a closing or a till file, for the "before" arrow. */
  first: string | null;
};

function earliest(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a < b ? a : b;
}

function Screen({ kind, day, tab }: { kind: PeriodKind; day: string; tab: Tab }) {
  const cash = useCashService();
  const sales = useSalesService();
  const period = useMemo(() => periodOf(kind, day), [kind, day]);
  const today = romeToday();
  const [, setParams] = useSearchParams();
  const heading = useRef<HTMLHeadingElement>(null);

  const fetchData = useCallback(async (): Promise<Loaded> => {
    const compared = comparisonPeriod(period);
    const contextFrom = addDays(period.from, -13);
    const oneDay = period.kind === 'day';
    const [bounds, cashNow, cashBefore, cashContext, salesNow, salesBefore, salesContext] =
      await Promise.all([
        sales.getBounds(),
        cash.getRange(period.from, period.to),
        cash.getRange(compared.from, compared.to),
        oneDay ? cash.getRange(contextFrom, period.from) : Promise.resolve(null),
        sales.getRange(period.from, period.to),
        sales.getRange(compared.from, compared.to),
        oneDay ? sales.getRange(contextFrom, period.from) : Promise.resolve(null),
      ]);
    return {
      period,
      first: earliest(cashNow.first, bounds?.first),
      cash: { current: cashNow, previous: cashBefore, context: cashContext },
      sales: { current: salesNow, previous: salesBefore, context: salesContext },
    };
  }, [cash, sales, period]);
  const load = useLoad(fetchData);

  const set = (next: { kind?: PeriodKind; from?: string; tab?: Tab }) => {
    setParams(
      {
        vista: paramOf(next.kind ?? period.kind),
        data: next.from ?? period.from,
        sezione: next.tab ?? tab,
      },
      { replace: next.tab !== undefined },
    );
  };
  const choose = (chosen: PeriodKind) => {
    // The new view holds the day shown, never past today.
    const shown = period.to < today ? period.to : today;
    set({ kind: chosen, from: periodOf(chosen, shown < period.from ? period.from : shown).from });
  };
  const previous = shiftPeriod(period, -1);
  const next = shiftPeriod(period, 1);
  const first = load.status === 'done' ? load.value.first : null;
  const hasPrevious = first === null || previous.to >= first;
  const hasNext = next.from <= today;

  const derived = useMemo(
    () => (load.status === 'done' ? derive(load.value, today) : null),
    [load, today],
  );

  let content;
  if (load.status === 'loading') content = <StatusView kind="loading" />;
  else if (load.status === 'error') {
    content = (
      <StatusView
        kind="error"
        title="Statistiche non caricate"
        description={loadErrorText(load.error)}
        onRetry={() => {
          load.reload();
          heading.current?.focus();
        }}
      />
    );
  } else if (derived && derived.rows.length === 0 && load.value.sales.current.days.length === 0) {
    content = (
      <>
        <StatusView
          kind="empty"
          icon="chart-column"
          title="Nessun dato per questo periodo"
          description="Le statistiche nascono dalle chiusure di cassa e dai file delle vendite esportati dalla cassa."
        />
        <div className={styles.links}>
          <ButtonLink block variant="secondary" to="/cassa-giorno">
            Vai alla chiusura di cassa
          </ButtonLink>
          <ButtonLink block variant="secondary" icon="upload" to="/statistiche/carica">
            Carica file della cassa
          </ButtonLink>
        </div>
      </>
    );
  } else if (derived) {
    const data = load.value;
    content = (
      <>
        <div role="tablist" aria-label="Sezioni" className={styles.tabs}>
          {TABS.map((t) => (
            <button
              key={t.tab}
              type="button"
              role="tab"
              id={`tab-${t.tab}`}
              aria-selected={t.tab === tab}
              aria-controls="statistiche-pannello"
              className={styles.tab}
              onClick={() => set({ tab: t.tab })}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id="statistiche-pannello" aria-labelledby={`tab-${tab}`}>
          {derived.multi && (
            <p className={styles.coverage}>
              {derived.rows.length === 1 ? '1 chiusura' : `${derived.rows.length} chiusure`} e{' '}
              {derived.salesNow.days === 1 ? '1 file' : `${derived.salesNow.days} file`} della cassa
              nel periodo; i confronti usano la media al giorno.
            </p>
          )}
          {tab === 'panoramica' && <OverviewTab d={derived} />}
          {tab === 'entrate' && <IncomeTab d={derived} data={data} />}
          {tab === 'uscite' && <ExpensesTab d={derived} />}
          {tab === 'prodotti' && <ProductsTab d={derived} data={data} />}
        </div>
      </>
    );
  }

  return (
    <AppShell
      title={TITLE}
      backTo="/"
      headingRef={heading}
      actions={
        <ButtonLink block variant="secondary" icon="upload" to="/statistiche/carica">
          Carica file della cassa
        </ButtonLink>
      }
    >
      <Toggle
        label="Periodo"
        options={KINDS.map((k) => ({ value: k.kind, label: k.label }))}
        value={period.kind}
        onChange={choose}
      />
      <nav aria-label="Periodo" className={styles.periodNav}>
        <button
          type="button"
          className={styles.navButton}
          aria-label="Periodo prima"
          disabled={!hasPrevious}
          onClick={() => set({ from: previous.from })}
        >
          <Icon name="chevron-left" />
        </button>
        <h2 className={styles.periodTitle}>{periodLabel(period)}</h2>
        <button
          type="button"
          className={styles.navButton}
          aria-label="Periodo dopo"
          disabled={!hasNext}
          onClick={() => set({ from: next.from })}
        >
          <Icon name="chevron-right" />
        </button>
      </nav>
      {content}
    </AppShell>
  );
}

/**
 * "Statistiche" (`/statistiche`, SPEC-statistics): the cash closings and the till's daily files
 * together, by day, week, month or year (`?vista=mese&data=2026-12-01&sezione=uscite`), compared
 * with the period before. Opens on this month. Administrators only (owner decision 2026-12-10).
 */
export function StatisticsPage() {
  const operator = useCurrentOperator();
  const [params] = useSearchParams();
  if (operator.role !== 'admin') {
    return <AdminsOnly title={TITLE} description="Le statistiche le vedono gli amministratori." />;
  }
  const kind = kindOf(params.get('vista'));
  const date = params.get('data');
  const today = romeToday();
  const anchor = date !== null && isDay(date) && date <= today ? date : today;
  const day = periodOf(kind, anchor).from;
  return <Screen key={`${kind}:${day}`} kind={kind} day={day} tab={tabOf(params.get('sezione'))} />;
}

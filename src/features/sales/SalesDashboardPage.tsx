import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { AppShell } from '../../app/AppShell';
import { formatCents, formatInteger } from '../../shared/format';
import { AdminsOnly } from '../../shared/ui/AdminsOnly';
import { ButtonLink } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { StatusView } from '../../shared/ui/StatusView';
import { addDays, isDay } from '../cash-closing/cashDates';
import { useLoad } from '../cash-closing/CashServiceProvider';
import { loadErrorText } from '../customers/loadErrorText';
import { useCurrentOperator } from '../identity/AuthProvider';
import { ColumnChart, Delta, RankedBars, SplitBar, StatTile, type Column } from './SalesCharts';
import {
  change,
  comparisonPeriod,
  departmentTotals,
  paretoCount,
  periodLabel,
  periodOf,
  productMoves,
  shiftPeriod,
  summarize,
  topProducts,
  trendSeries,
  weekdayAverages,
  type Period,
  type PeriodKind,
  type SeriesPoint,
} from './salesStats';
import { useSalesService } from './SalesServiceProvider';
import type { SalesBounds, SalesRange } from './types';
import styles from './SalesDashboardPage.module.css';

const TITLE = 'Vendite';

const KINDS: { kind: PeriodKind; param: string; label: string }[] = [
  { kind: 'day', param: 'giorno', label: 'Giorno' },
  { kind: 'week', param: 'settimana', label: 'Settimana' },
  { kind: 'month', param: 'mese', label: 'Mese' },
  { kind: 'year', param: 'anno', label: 'Anno' },
];

type Metric = 'total' | 'orders' | 'ticket';

const METRICS: { metric: Metric; label: string }[] = [
  { metric: 'total', label: 'Incasso' },
  { metric: 'orders', label: 'Scontrini' },
  { metric: 'ticket', label: 'Scontrino medio' },
];

/** "1.234 €" on an axis: euros without cents. */
function axisEuros(cents: number): string {
  return `${formatInteger(Math.round(cents / 100))} €`;
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function quantityText(quantity: number): string {
  return Number.isInteger(quantity)
    ? formatInteger(quantity)
    : quantity.toLocaleString('it-IT', { maximumFractionDigits: 3 });
}

const shortDay = new Intl.DateTimeFormat('it-IT', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const monthYear = new Intl.DateTimeFormat('it-IT', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "mar 25 nov" for a day, "novembre 2026" for a month key. */
function slotName(key: string): string {
  return key.length === 7
    ? monthYear.format(new Date(`${key}-01T00:00:00Z`))
    : shortDay.format(new Date(`${key}T00:00:00Z`));
}

/** What the KPIs are compared with, in words. */
function comparisonText(period: Period, compared: Period): string {
  if (period.kind === 'day') return `vs ${slotName(compared.from)}`;
  if (period.kind === 'week') return 'vs settimana prima';
  if (period.kind === 'month') return 'vs mese prima';
  return 'vs anno prima';
}

type DashboardData = {
  current: SalesRange;
  previous: SalesRange;
  /** Day view: the 14 days up to the day, for the context chart. */
  context: SalesRange | null;
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `sales-${title.toLowerCase().replaceAll(/[^a-z]+/g, '-')}`;
  return (
    <section aria-labelledby={id} className={styles.section}>
      <h2 id={id} className={styles.sectionTitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Toggle<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className={styles.toggle}>
      <legend className={styles.visuallyHidden}>{label}</legend>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          className={styles.toggleButton}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

function metricValue(point: SeriesPoint, metric: Metric): number | null {
  if (metric === 'total') return point.totalCents;
  if (metric === 'orders') return point.orders;
  return point.ticketCents;
}

function metricText(value: number, metric: Metric): string {
  return metric === 'orders' ? `${formatInteger(value)} scontrini` : formatCents(value);
}

function TrendSection({ period, data }: { period: Period; data: DashboardData }) {
  const [metric, setMetric] = useState<Metric>('total');
  const contextPeriod: Period =
    period.kind === 'day'
      ? { kind: 'month', from: addDays(period.from, -13), to: period.from }
      : period;
  const series = trendSeries(contextPeriod, data.context?.days ?? data.current.days);
  const columns: Column[] = series.map((point) => ({
    key: point.key,
    label: point.label,
    value: metricValue(point, metric),
    highlight: period.kind === 'day' && point.key === period.from,
  }));
  const metricLabel = METRICS.find((m) => m.metric === metric)?.label ?? '';
  const title =
    period.kind === 'day'
      ? `${metricLabel}, ultimi 14 giorni`
      : period.kind === 'year'
        ? `${metricLabel} mese per mese`
        : `${metricLabel} giorno per giorno`;
  return (
    <Section title="ANDAMENTO">
      <Toggle
        label="Valore del grafico"
        options={METRICS.map((m) => ({ value: m.metric, label: m.label }))}
        value={metric}
        onChange={setMetric}
      />
      <ColumnChart
        title={title}
        columns={columns}
        format={(value) => metricText(value, metric)}
        axisFormat={metric === 'orders' ? formatInteger : axisEuros}
        describe={(column) =>
          `${slotName(column.key)}: ${column.value === null ? 'file non caricato' : metricText(column.value, metric)}`
        }
      />
    </Section>
  );
}

function ProductsSection({ data }: { data: DashboardData }) {
  const [by, setBy] = useState<'revenue' | 'quantity'>('revenue');
  const products = data.current.products;
  const top = topProducts(products, by, 10);
  const pareto = paretoCount(products);
  return (
    <Section title="PRODOTTI PIÙ VENDUTI">
      <Toggle
        label="Ordina i prodotti per"
        options={[
          { value: 'revenue', label: 'Incasso' },
          { value: 'quantity', label: 'Quantità' },
        ]}
        value={by}
        onChange={setBy}
      />
      <RankedBars
        label="Prodotti più venduti"
        rows={top.map((product) => ({
          key: product.name,
          label: product.label,
          value: by === 'revenue' ? product.revenueCents : product.quantity,
          valueText:
            by === 'revenue' ? formatCents(product.revenueCents) : quantityText(product.quantity),
          detail:
            by === 'revenue'
              ? `${quantityText(product.quantity)} venduti${product.averageCents === null ? '' : ` · media ${formatCents(product.averageCents)}`}`
              : `${formatCents(product.revenueCents)}${product.averageCents === null ? '' : ` · media ${formatCents(product.averageCents)}`}`,
        }))}
      />
      {pareto > 0 && (
        <p className={styles.note}>
          {pareto === 1 ? '1 prodotto fa' : `${pareto} prodotti fanno`} l’80% dell’incasso dei
          prodotti, su {products.length} venduti.
        </p>
      )}
    </Section>
  );
}

function MovesSection({ data, compared }: { data: DashboardData; compared: string }) {
  const { up, down } = productMoves(data.current, data.previous);
  if (up.length === 0 && down.length === 0) return null;
  const list = (moves: typeof up, title: string) =>
    moves.length > 0 && (
      <div className={styles.moves}>
        <h3 className={styles.subTitle}>{title}</h3>
        <ul className={styles.moveList}>
          {moves.map((move) => (
            <li key={move.label} className={styles.move}>
              <span className={styles.moveName}>{move.label}</span>
              <span
                className={styles.moveValue}
                data-direction={move.deltaCents > 0 ? 'up' : 'down'}
              >
                <span aria-hidden="true">{move.deltaCents > 0 ? '▲ ' : '▼ '}</span>
                {move.deltaCents > 0 ? '+' : ''}
                {formatCents(move.deltaCents)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <Section title="IN CRESCITA E IN CALO">
      <p className={styles.note}>Incasso dei prodotti {compared}, a parità di giorni caricati.</p>
      {list(up, 'In crescita')}
      {list(down, 'In calo')}
    </Section>
  );
}

function Dashboard({ period, data }: { period: Period; data: DashboardData }) {
  const now = summarize(data.current.days);
  const before = summarize(data.previous.days);
  const compared = comparisonPeriod(period);
  const versus = comparisonText(period, compared);
  const multi = period.kind !== 'day';
  const totalDays = Math.round(
    (Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86400000 + 1,
  );

  if (now.days === 0) {
    return (
      <>
        <StatusView
          kind="empty"
          icon="search"
          title="Nessun file per questo periodo"
          description="Carica il file delle vendite esportato dalla cassa per vedere i grafici."
        />
        {data.context && data.context.days.length > 0 && (
          <TrendSection period={period} data={data} />
        )}
      </>
    );
  }

  const departments = departmentTotals(data.current.days, data.previous.days);
  const channels = new Map<string, { orders: number; revenueCents: number }>();
  for (const day of data.current.days) {
    for (const channel of day.channels) {
      const found = channels.get(channel.name) ?? { orders: 0, revenueCents: 0 };
      found.orders += channel.orders;
      found.revenueCents += channel.revenueCents;
      channels.set(channel.name, found);
    }
  }
  const weekdays = weekdayAverages(data.current.days);
  const paid = now.cashCents + now.electronicCents;

  return (
    <>
      {multi && (
        <p className={styles.coverage}>
          Dati di {now.days} {now.days === 1 ? 'giorno' : 'giorni'} su {totalDays}
          {before.days > 0 ? '; i confronti usano la media al giorno.' : '.'}
        </p>
      )}
      <dl className={styles.tiles}>
        <StatTile
          label={multi ? 'Incasso totale' : 'Incasso'}
          value={formatCents(now.totalCents)}
          note={
            multi && now.dailyCents !== null
              ? `${formatCents(now.dailyCents)} al giorno`
              : undefined
          }
        >
          <Delta
            value={
              multi
                ? change(now.dailyCents, before.dailyCents)
                : change(now.totalCents, before.days > 0 ? before.totalCents : null)
            }
            suffix={versus}
          />
        </StatTile>
        <StatTile
          label="Scontrini"
          value={formatInteger(now.orders)}
          note={multi ? `${formatInteger(Math.round(now.orders / now.days))} al giorno` : undefined}
        >
          <Delta
            value={
              multi
                ? change(
                    now.orders / now.days,
                    before.days > 0 ? before.orders / before.days : null,
                  )
                : change(now.orders, before.days > 0 ? before.orders : null)
            }
            suffix={versus}
          />
        </StatTile>
        <StatTile
          label="Scontrino medio"
          value={now.ticketCents === null ? '—' : formatCents(now.ticketCents)}
        >
          <Delta value={change(now.ticketCents, before.ticketCents)} suffix={versus} />
        </StatTile>
        <StatTile
          label="Pagato con carta"
          value={now.electronicShare === null ? '—' : percent(now.electronicShare)}
          note={formatCents(now.electronicCents)}
        />
      </dl>

      <TrendSection period={period} data={data} />

      {departments.length > 0 && (
        <Section title="REPARTI">
          <RankedBars
            label="Incasso per reparto"
            rows={departments.map((department) => ({
              key: department.name,
              label: department.name,
              value: department.revenueCents,
              valueText: formatCents(department.revenueCents),
              detail: (
                <>
                  {percent(department.share)} dell’incasso · {quantityText(department.items)}{' '}
                  prodotti
                  {department.previousCents !== null && department.previousCents > 0 && (
                    <>
                      {' · '}
                      <Delta
                        value={
                          multi && before.days > 0
                            ? change(
                                department.revenueCents / now.days,
                                department.previousCents / before.days,
                              )
                            : change(department.revenueCents, department.previousCents)
                        }
                      />
                    </>
                  )}
                </>
              ),
            }))}
          />
        </Section>
      )}

      {data.current.products.length > 0 && <ProductsSection data={data} />}

      <MovesSection data={data} compared={versus} />

      {(period.kind === 'month' || period.kind === 'year') && now.days >= 7 && (
        <Section title="GIORNI DELLA SETTIMANA">
          <ColumnChart
            title="Incasso medio per giorno della settimana"
            columns={weekdays.map((day) => ({
              key: day.label,
              label: day.label,
              value: day.averageCents,
            }))}
            format={formatCents}
            axisFormat={axisEuros}
            describe={(column) =>
              `${column.label}: ${column.value === null ? 'nessun dato' : `${formatCents(column.value)} di media`}`
            }
          />
        </Section>
      )}

      {paid > 0 && (
        <Section title="PAGAMENTI">
          <SplitBar
            label={`Contanti ${percent(now.cashCents / paid)}, carta ${percent(now.electronicCents / paid)}`}
            parts={[
              {
                name: 'Contanti',
                value: now.cashCents,
                valueText: formatCents(now.cashCents),
                detail: `${percent(now.cashCents / paid)} dell’incasso`,
              },
              {
                name: 'Carta e altri elettronici',
                value: now.electronicCents,
                valueText: formatCents(now.electronicCents),
                detail: `${percent(now.electronicCents / paid)} dell’incasso`,
              },
            ]}
          />
        </Section>
      )}

      {channels.size > 1 && (
        <Section title="TIPO DI VENDITA">
          <RankedBars
            label="Incasso per tipo di vendita"
            rows={[...channels.entries()]
              .toSorted((a, b) => b[1].revenueCents - a[1].revenueCents)
              .map(([name, channel]) => ({
                key: name,
                label: name,
                value: channel.revenueCents,
                valueText: formatCents(channel.revenueCents),
                detail: `${formatInteger(channel.orders)} scontrini`,
              }))}
          />
        </Section>
      )}
    </>
  );
}

function kindOf(param: string | null): PeriodKind {
  return KINDS.find((k) => k.param === param)?.kind ?? 'day';
}

function paramOf(kind: PeriodKind): string {
  return KINDS.find((k) => k.kind === kind)?.param ?? 'giorno';
}

function PeriodScreen({
  kind,
  day,
  bounds,
}: {
  kind: PeriodKind;
  day: string;
  bounds: NonNullable<SalesBounds>;
}) {
  const service = useSalesService();
  const period = useMemo(() => periodOf(kind, day), [kind, day]);
  const [, setParams] = useSearchParams();
  const heading = useRef<HTMLHeadingElement>(null);
  const fetchData = useCallback(async (): Promise<DashboardData> => {
    const compared = comparisonPeriod(period);
    const [current, previous, context] = await Promise.all([
      service.getRange(period.from, period.to),
      service.getRange(compared.from, compared.to),
      period.kind === 'day'
        ? service.getRange(addDays(period.from, -13), period.from)
        : Promise.resolve(null),
    ]);
    return { current, previous, context };
  }, [service, period]);
  const load = useLoad(fetchData);

  const go = (next: Period) => {
    setParams({ vista: paramOf(next.kind), data: next.from });
  };
  const choose = (chosen: PeriodKind) => {
    // The new view holds the day shown (or the last day with data, if the period ends later).
    const last = period.to < bounds.last ? period.to : bounds.last;
    const shown = period.from > last ? period.from : last;
    setParams({ vista: paramOf(chosen), data: periodOf(chosen, shown).from });
  };
  const previous = shiftPeriod(period, -1);
  const next = shiftPeriod(period, 1);
  const hasNext = next.from <= bounds.last;
  const hasPrevious = previous.to >= bounds.first;

  let content;
  if (load.status === 'loading') content = <StatusView kind="loading" />;
  else if (load.status === 'error') {
    content = (
      <StatusView
        kind="error"
        title="Vendite non caricate"
        description={loadErrorText(load.error)}
        onRetry={() => {
          load.reload();
          heading.current?.focus();
        }}
      />
    );
  } else content = <Dashboard period={period} data={load.value} />;

  return (
    <AppShell
      title={TITLE}
      backTo="/"
      headingRef={heading}
      actions={
        <ButtonLink block variant="secondary" icon="upload" to="/vendite/carica">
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
          onClick={() => go(previous)}
        >
          <Icon name="chevron-left" />
        </button>
        <h2 className={styles.periodTitle}>{periodLabel(period)}</h2>
        <button
          type="button"
          className={styles.navButton}
          aria-label="Periodo dopo"
          disabled={!hasNext}
          onClick={() => go(next)}
        >
          <Icon name="chevron-right" />
        </button>
      </nav>
      {content}
    </AppShell>
  );
}

/**
 * Dashboard "Vendite" (`/vendite`, SPEC-sales point 3): the till's daily reports by day, week,
 * month or year (`?vista=giorno&data=2026-11-25`), compared with the period before. Without a
 * date it opens the last day with a report. Administrators only (owner decision 2026-12-10).
 */
export function SalesDashboardPage() {
  const operator = useCurrentOperator();
  if (operator.role !== 'admin') {
    return <AdminsOnly title={TITLE} description="Le vendite le vedono gli amministratori." />;
  }
  return <SalesDashboard />;
}

function SalesDashboard() {
  const service = useSalesService();
  const [params] = useSearchParams();
  const fetchBounds = useCallback(() => service.getBounds(), [service]);
  const bounds = useLoad(fetchBounds);

  if (bounds.status === 'loading') {
    return (
      <AppShell title={TITLE} backTo="/">
        <StatusView kind="loading" />
      </AppShell>
    );
  }
  if (bounds.status === 'error') {
    return (
      <AppShell title={TITLE} backTo="/">
        <StatusView
          kind="error"
          title="Vendite non caricate"
          description={loadErrorText(bounds.error)}
          onRetry={bounds.reload}
        />
      </AppShell>
    );
  }
  if (bounds.value === null) {
    return (
      <AppShell
        title={TITLE}
        backTo="/"
        actions={
          <ButtonLink block icon="upload" to="/vendite/carica">
            Carica file della cassa
          </ButtonLink>
        }
      >
        <StatusView
          kind="empty"
          icon="receipt"
          title="Ancora nessun file"
          description="Esporta dalla cassa le statistiche vendite del giorno e caricale qui: la dashboard si riempie da sola."
        />
      </AppShell>
    );
  }

  const view = kindOf(params.get('vista'));
  const date = params.get('data');
  const anchor = date !== null && isDay(date) ? date : bounds.value.last;
  return <PeriodScreen key={`${view}:${anchor}`} kind={view} day={anchor} bounds={bounds.value} />;
}

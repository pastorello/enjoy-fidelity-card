import { useMemo, useState } from 'react';
import { formatCents, formatInteger } from '../../shared/format';
import { ButtonLink } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { StatusView } from '../../shared/ui/StatusView';
import { formatDayShort } from '../cash-closing/cashDates';
import {
  change,
  departmentTotals,
  paretoCount,
  productMoves,
  topProducts,
} from '../sales/salesStats';
import { dayFlow, type ExpenseTotal } from './cashStats';
import {
  calendarOption,
  dayFlowOption,
  divergingOption,
  donutOption,
  euros,
  groupedOption,
  incomeExpensesOption,
  lineOption,
  rankedHeight,
  rankedOption,
  stackedOption,
  SERIES_COLORS,
} from './chartOptions';
import { insights } from './insights';
import { ChartFigure, Delta, Section, StatTile, Toggle, type Table } from './StatisticsParts';
import { slotName, type Derived, type StatisticsData } from './statisticsData';
import styles from './StatisticsPage.module.css';

// The four tabs of Statistiche (SPEC-statistics point 3). Each reads the period's Derived numbers;
// every chart comes with its table.

function percent(share: number | null): string {
  return share === null ? '—' : `${Math.round(share * 100)}%`;
}

function money(cents: number | null): string {
  return cents === null ? '—' : formatCents(cents);
}

function quantityText(quantity: number): string {
  return Number.isInteger(quantity)
    ? formatInteger(quantity)
    : quantity.toLocaleString('it-IT', { maximumFractionDigits: 3 });
}

/** Per day with data for a multi-day period (fair with fewer closings), the total for a day. */
function compare(d: Derived, now: number | null, before: number | null, days: [number, number]) {
  if (!d.multi) return change(now, before);
  if (now === null || before === null || days[0] === 0 || days[1] === 0) return null;
  return change(now / days[0], before / days[1]);
}

// Overview --------------------------------------------------------------------------------------

export function OverviewTab({ d }: { d: Derived }) {
  const { now, before, multi } = d;
  const incomeDays: [number, number] = [now.incomeDays, before.incomeDays];
  const allDays: [number, number] = [now.days, before.days];
  const facts = insights({
    multi,
    rows: d.rows,
    now,
    before,
    expenses: d.expenses,
    weekdays: d.weekdays,
    toReview: d.toReview,
    missing: d.missing,
    withoutFile: d.withoutFile,
  });
  const row = d.rows[0];
  const flow = !multi && row ? dayFlow(row) : null;
  const seriesOption = useMemo(() => incomeExpensesOption(d.series), [d.series]);
  const flowOption = useMemo(() => (flow ? dayFlowOption(flow) : null), [flow]);
  const calendar = useMemo(
    () =>
      d.period.kind === 'month'
        ? calendarOption(
            d.period.from.slice(0, 7),
            d.rows.map((r) => ({ day: r.day, incomeCents: r.incomeCents })),
          )
        : null,
    [d.period, d.rows],
  );

  return (
    <>
      <dl className={styles.tiles}>
        <StatTile
          label="Incasso"
          value={formatCents(now.incomeCents)}
          note={
            multi && now.dailyIncomeCents !== null
              ? `${formatCents(now.dailyIncomeCents)} al giorno`
              : undefined
          }
        >
          <Delta
            value={compare(
              d,
              now.incomeCents,
              before.incomeDays > 0 ? before.incomeCents : null,
              incomeDays,
            )}
            suffix={d.versus}
          />
        </StatTile>
        <StatTile
          label="Uscite di cassa"
          value={formatCents(now.expensesCents)}
          note={`${percent(now.expenseShare)} dell’incasso`}
        >
          <Delta
            good="down"
            value={compare(
              d,
              now.expensesCents,
              before.days > 0 ? before.expensesCents : null,
              allDays,
            )}
            suffix={d.versus}
          />
        </StatTile>
        <StatTile
          label="Incasso − uscite"
          value={formatCents(now.netCents)}
          note="prima di fatture e costi fissi"
        >
          <Delta
            value={compare(d, now.netCents, before.days > 0 ? before.netCents : null, allDays)}
            suffix={d.versus}
          />
        </StatTile>
        <StatTile
          label="Scontrino medio"
          value={money(d.salesNow.ticketCents)}
          note={
            d.salesNow.days > 0
              ? `${formatInteger(d.salesNow.orders)} scontrini`
              : 'dal file della cassa'
          }
        >
          <Delta
            value={change(d.salesNow.ticketCents, d.salesBefore.ticketCents)}
            suffix={d.versus}
          />
        </StatTile>
      </dl>

      {facts.length > 0 && (
        <Section title="DA NOTARE">
          <ul className={styles.insights}>
            {facts.map((fact) => (
              <li key={fact.key} className={styles.insight} data-tone={fact.tone}>
                <Icon
                  name={fact.tone === 'warning' ? 'triangle-alert' : 'chart-column'}
                  size={18}
                  className={styles.insightIcon}
                />
                <span>
                  {fact.tone === 'warning' && (
                    <span className={styles.visuallyHidden}>Attenzione: </span>
                  )}
                  {fact.text}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {flow && flowOption && (
        <Section title="LA CASSA DEL GIORNO">
          <ChartFigure
            title="Dal fondo del mattino alla cassa attesa la sera"
            note="Fondo + incasso − carta − uscite: i contanti che dovrebbero essere in cassa."
            option={flowOption}
            height={240}
            table={{
              head: ['Voce', 'Importo'],
              rows: flow.map((step) => ({
                key: step.key,
                cells: [step.label, formatCents(step.cents)],
              })),
            }}
          />
        </Section>
      )}

      <Section title="INCASSO E USCITE">
        <ChartFigure
          title={`Incasso e uscite di cassa ${d.seriesTitle}`}
          option={seriesOption}
          height={240}
          table={seriesTable(d)}
        />
      </Section>

      {calendar && d.rows.some((r) => r.incomeCents !== null) && (
        <Section title="CALENDARIO DELL’INCASSO">
          <ChartFigure
            title="Incasso di ogni giorno del mese"
            note="Più scuro, più incasso. I giorni vuoti non hanno la chiusura."
            option={calendar}
            height={300}
            table={{
              head: ['Giorno', 'Incasso'],
              rows: d.rows.map((r) => ({
                key: r.day,
                cells: [formatDayShort(r.day), money(r.incomeCents)],
              })),
            }}
          />
        </Section>
      )}
    </>
  );
}

function seriesTable(d: Derived): Table {
  return {
    head: [d.period.kind === 'year' ? 'Mese' : 'Giorno', 'Incasso', 'Uscite', 'Differenza'],
    rows: d.series
      .filter((p) => p.incomeCents !== null || p.expensesCents !== null)
      .map((p) => ({
        key: p.key,
        cells: [slotName(p.key), money(p.incomeCents), money(p.expensesCents), money(p.netCents)],
      })),
  };
}

// Income ----------------------------------------------------------------------------------------

export function IncomeTab({ d, data }: { d: Derived; data: StatisticsData }) {
  const { now, before, multi } = d;
  const cashCard = useMemo(
    () =>
      stackedOption(
        d.series.map((p) => p.label),
        [
          {
            name: 'Contanti',
            color: SERIES_COLORS.income,
            values: d.series.map((p) => p.cashCents),
          },
          { name: 'Carta', color: SERIES_COLORS.third, values: d.series.map((p) => p.cardCents) },
        ],
      ),
    [d.series],
  );
  const ticket = useMemo(
    () =>
      lineOption(
        d.salesSeries.map((p) => p.label),
        'Scontrino medio',
        d.salesSeries.map((p) => p.ticketCents),
        (value) => formatCents(Math.round(value)),
      ),
    [d.salesSeries],
  );
  const weekdays = useMemo(
    () =>
      groupedOption(
        d.weekdays.map((w) => w.label),
        [
          {
            name: 'Incasso medio',
            color: SERIES_COLORS.income,
            values: d.weekdays.map((w) => w.incomeCents),
          },
          {
            name: 'Uscite medie',
            color: SERIES_COLORS.expenses,
            values: d.weekdays.map((w) => w.expensesCents),
          },
        ],
      ),
    [d.weekdays],
  );
  const entrateB = useMemo(
    () =>
      divergingOption(
        d.series.map((p) => p.label),
        d.series.map((p) => p.entrateBCents),
      ),
    [d.series],
  );
  const departments = useMemo(
    () => departmentTotals(data.sales.current.days, data.sales.previous.days),
    [data.sales.current.days, data.sales.previous.days],
  );
  const departmentsOption = useMemo(
    () =>
      rankedOption(
        departments.map((dep) => ({
          label: dep.name,
          value: dep.revenueCents,
          valueText: `${euros(dep.revenueCents)} · ${percent(dep.share)}`,
        })),
        SERIES_COLORS.income,
      ),
    [departments],
  );
  const channels = new Map<string, { orders: number; revenueCents: number }>();
  for (const day of data.sales.current.days) {
    for (const channel of day.channels) {
      const found = channels.get(channel.name) ?? { orders: 0, revenueCents: 0 };
      found.orders += channel.orders;
      found.revenueCents += channel.revenueCents;
      channels.set(channel.name, found);
    }
  }
  const channelRows = [...channels.entries()].toSorted(
    (a, b) => b[1].revenueCents - a[1].revenueCents,
  );
  const hasEntrateB = d.series.some((p) => p.entrateBCents !== null);

  return (
    <>
      <dl className={styles.tiles}>
        <StatTile label="Contanti" value={formatCents(now.cashCents)} note="incasso meno carta" />
        <StatTile
          label="Pagato con carta"
          value={formatCents(now.cardCents)}
          note={`${percent(now.cardShare)} dell’incasso`}
        >
          <Delta value={change(now.cardShare, before.cardShare)} suffix={d.versus} />
        </StatTile>
        <StatTile
          label="Entrate B"
          value={formatCents(now.entrateBCents)}
          note="fondo del mattino − cassa attesa"
        />
        <StatTile
          label="Scontrini"
          value={d.salesNow.days > 0 ? formatInteger(d.salesNow.orders) : '—'}
          note={
            multi && d.salesNow.days > 0
              ? `${formatInteger(Math.round(d.salesNow.orders / d.salesNow.days))} al giorno`
              : 'dal file della cassa'
          }
        />
      </dl>

      {multi && (
        <Section title="CONTANTI E CARTA">
          <ChartFigure
            title={`Incasso in contanti e con carta ${d.seriesTitle}`}
            option={cashCard}
            height={240}
            table={{
              head: [d.period.kind === 'year' ? 'Mese' : 'Giorno', 'Contanti', 'Carta'],
              rows: d.series
                .filter((p) => p.incomeCents !== null)
                .map((p) => ({
                  key: p.key,
                  cells: [slotName(p.key), money(p.cashCents), money(p.cardCents)],
                })),
            }}
          />
        </Section>
      )}

      {d.salesSeries.filter((p) => p.ticketCents !== null).length >= 2 && (
        <Section title="SCONTRINO MEDIO">
          <ChartFigure
            title={`Scontrino medio ${d.seriesTitle}`}
            note="Dai file della cassa: incasso diviso per il numero di scontrini."
            option={ticket}
            height={200}
            table={{
              head: [d.period.kind === 'year' ? 'Mese' : 'Giorno', 'Scontrino medio', 'Scontrini'],
              rows: d.salesSeries
                .filter((p) => p.ticketCents !== null)
                .map((p) => ({
                  key: p.key,
                  cells: [slotName(p.key), money(p.ticketCents), formatInteger(p.orders ?? 0)],
                })),
            }}
          />
        </Section>
      )}

      {(d.period.kind === 'month' || d.period.kind === 'year') && d.rows.length >= 7 && (
        <Section title="GIORNI DELLA SETTIMANA">
          <ChartFigure
            title="Incasso e uscite medi per giorno della settimana"
            option={weekdays}
            height={220}
            table={{
              head: ['Giorno', 'Incasso medio', 'Uscite medie', 'Chiusure'],
              rows: d.weekdays.map((w) => ({
                key: w.label,
                cells: [w.label, money(w.incomeCents), money(w.expensesCents), String(w.days)],
              })),
            }}
          />
        </Section>
      )}

      {multi && hasEntrateB && (
        <Section title="ENTRATE B">
          <ChartFigure
            title={`Entrate B ${d.seriesTitle}`}
            note="Fondo trovato al mattino meno la cassa attesa la sera prima: sopra lo zero c’è più del previsto."
            option={entrateB}
            height={200}
            table={{
              head: [d.period.kind === 'year' ? 'Mese' : 'Giorno', 'Entrate B'],
              rows: d.series
                .filter((p) => p.entrateBCents !== null)
                .map((p) => ({ key: p.key, cells: [slotName(p.key), money(p.entrateBCents)] })),
            }}
          />
        </Section>
      )}

      {departments.length > 0 && (
        <Section title="REPARTI">
          <ChartFigure
            title="Incasso per reparto"
            note="Dai file della cassa."
            option={departmentsOption}
            height={rankedHeight(departments.length)}
            table={{
              head: ['Reparto', 'Incasso', 'Quota', 'Prodotti'],
              rows: departments.map((dep) => ({
                key: dep.name,
                cells: [
                  dep.name,
                  formatCents(dep.revenueCents),
                  percent(dep.share),
                  quantityText(dep.items),
                ],
              })),
            }}
          />
        </Section>
      )}

      {channelRows.length > 1 && (
        <Section title="TIPO DI VENDITA">
          <ul className={styles.list}>
            {channelRows.map(([name, channel]) => (
              <li key={name} className={styles.listRow}>
                <span className={styles.listName}>
                  {name}
                  <span className={styles.listDetail}>
                    {formatInteger(channel.orders)} scontrini
                  </span>
                </span>
                <span className={styles.listValue}>{formatCents(channel.revenueCents)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="QUADRATURA CON LA CASSA">
        {d.checks.length === 0 ? (
          <p className={styles.note}>
            Per confrontare la chiusura con la cassa servono, per lo stesso giorno, la chiusura e il
            file delle vendite.
          </p>
        ) : d.toReview.length === 0 ? (
          <p className={styles.note}>
            {d.checks.length === 1
              ? 'Il giorno con chiusura e file torna: incasso e carta coincidono.'
              : `Tutti i ${d.checks.length} giorni con chiusura e file tornano: incasso e carta coincidono.`}
          </p>
        ) : (
          <>
            <p className={styles.note}>
              Giorni in cui la chiusura e il file della cassa differiscono di almeno 1 €, su{' '}
              {d.checks.length} confrontati. Positivo: nella chiusura c’è di più.
            </p>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Giorno</th>
                  <th scope="col">Incasso</th>
                  <th scope="col">Carta</th>
                </tr>
              </thead>
              <tbody>
                {d.toReview.map((check) => (
                  <tr key={check.day}>
                    <th scope="row">{formatDayShort(check.day)}</th>
                    <td>{money(check.incomeGapCents)}</td>
                    <td>{money(check.cardGapCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Section>
    </>
  );
}

// Expenses --------------------------------------------------------------------------------------

const KIND_NAME = { supplier: 'Fornitori', person: 'Personale', other: 'Altro' } as const;

function expenseTable(rows: ExpenseTotal[], first: string): Table {
  return {
    head: [first, 'Totale', 'Pagamenti', 'Media', 'Periodo prima'],
    rows: rows.map((row) => ({
      key: row.key,
      cells: [
        row.name,
        formatCents(row.totalCents),
        String(row.count),
        formatCents(row.averageCents),
        money(row.previousCents),
      ],
    })),
  };
}

function ExpenseRanking({
  title,
  rows,
  color,
  first,
}: {
  title: string;
  rows: ExpenseTotal[];
  color: string;
  first: string;
}) {
  const option = useMemo(
    () =>
      rankedOption(
        rows.map((row) => ({
          label: row.name,
          value: row.totalCents,
          valueText: `${euros(row.totalCents)} · ${row.count}×`,
        })),
        color,
      ),
    [rows, color],
  );
  return (
    <ChartFigure
      title={title}
      note="Totale del periodo e numero di pagamenti."
      option={option}
      height={rankedHeight(rows.length)}
      table={expenseTable(rows, first)}
    />
  );
}

export function ExpensesTab({ d }: { d: Derived }) {
  const { now, before, multi } = d;
  const slices = useMemo(
    () =>
      [
        { name: KIND_NAME.supplier, color: SERIES_COLORS.expenses, cents: now.suppliersCents },
        { name: KIND_NAME.person, color: SERIES_COLORS.third, cents: now.peopleCents },
        { name: KIND_NAME.other, color: SERIES_COLORS.other, cents: now.otherCents },
      ].filter((slice) => slice.cents > 0),
    [now],
  );
  const donut = useMemo(
    () => donutOption(slices, euros(now.expensesCents)),
    [slices, now.expensesCents],
  );
  const stacked = useMemo(
    () =>
      stackedOption(
        d.series.map((p) => p.label),
        [
          {
            name: KIND_NAME.supplier,
            color: SERIES_COLORS.expenses,
            values: d.series.map((p) => p.suppliersCents),
          },
          {
            name: KIND_NAME.person,
            color: SERIES_COLORS.third,
            values: d.series.map((p) => p.peopleCents),
          },
          {
            name: KIND_NAME.other,
            color: SERIES_COLORS.other,
            values: d.series.map((p) => p.otherCents),
          },
        ],
      ),
    [d.series],
  );
  const suppliers = d.expenses.filter((e) => e.kind === 'supplier');
  const people = d.expenses.filter((e) => e.kind === 'person');
  const others = d.expenses.filter((e) => e.kind === 'other');
  const allDays: [number, number] = [now.days, before.days];

  if (now.expensesCents === 0) {
    return (
      <StatusView
        kind="empty"
        icon="receipt"
        title="Nessuna uscita nel periodo"
        description="Le uscite pagate dalla cassa si registrano nella chiusura di cassa del giorno."
      />
    );
  }

  return (
    <>
      <dl className={styles.tiles}>
        <StatTile
          label="Uscite di cassa"
          value={formatCents(now.expensesCents)}
          note={`${percent(now.expenseShare)} dell’incasso`}
        >
          <Delta
            good="down"
            value={compare(
              d,
              now.expensesCents,
              before.days > 0 ? before.expensesCents : null,
              allDays,
            )}
            suffix={d.versus}
          />
        </StatTile>
        <StatTile
          label="Fornitori"
          value={formatCents(now.suppliersCents)}
          note={`${percent(now.expensesCents > 0 ? now.suppliersCents / now.expensesCents : null)} delle uscite`}
        />
        <StatTile
          label="Personale"
          value={formatCents(now.peopleCents)}
          note={`${percent(now.expensesCents > 0 ? now.peopleCents / now.expensesCents : null)} delle uscite`}
        />
        <StatTile
          label="Altro"
          value={formatCents(now.otherCents)}
          note={`${percent(now.expensesCents > 0 ? now.otherCents / now.expensesCents : null)} delle uscite`}
        />
      </dl>

      <Section title="DOVE VANNO LE USCITE">
        <ChartFigure
          title="Uscite per tipo"
          option={donut}
          height={260}
          table={{
            head: ['Tipo', 'Totale', 'Quota'],
            rows: slices.map((slice) => ({
              key: slice.name,
              cells: [
                slice.name,
                formatCents(slice.cents),
                percent(slice.cents / now.expensesCents),
              ],
            })),
          }}
        />
      </Section>

      {multi && (
        <Section title="USCITE NEL TEMPO">
          <ChartFigure
            title={`Uscite per tipo ${d.seriesTitle}`}
            option={stacked}
            height={240}
            table={{
              head: [
                d.period.kind === 'year' ? 'Mese' : 'Giorno',
                'Fornitori',
                'Personale',
                'Altro',
              ],
              rows: d.series
                .filter((p) => (p.expensesCents ?? 0) > 0)
                .map((p) => ({
                  key: p.key,
                  cells: [
                    slotName(p.key),
                    money(p.suppliersCents),
                    money(p.peopleCents),
                    money(p.otherCents),
                  ],
                })),
            }}
          />
        </Section>
      )}

      {suppliers.length > 0 && (
        <Section title="FORNITORI">
          <ExpenseRanking
            title="Quanto va a ogni fornitore"
            rows={suppliers}
            color={SERIES_COLORS.expenses}
            first="Fornitore"
          />
        </Section>
      )}

      {people.length > 0 && (
        <Section title="PERSONALE">
          <ExpenseRanking
            title="Quanto va a ogni persona"
            rows={people}
            color={SERIES_COLORS.third}
            first="Persona"
          />
        </Section>
      )}

      {others.length > 0 && (
        <Section title="ALTRO">
          <ul className={styles.list}>
            {others.map((row) => (
              <li key={row.key} className={styles.listRow}>
                <span className={styles.listName}>
                  {row.name}
                  {row.count > 1 && <span className={styles.listDetail}>{row.count} volte</span>}
                </span>
                <span className={styles.listValue}>{formatCents(row.totalCents)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

// Products --------------------------------------------------------------------------------------

export function ProductsTab({ d, data }: { d: Derived; data: StatisticsData }) {
  const [by, setBy] = useState<'revenue' | 'quantity'>('revenue');
  const products = data.sales.current.products;
  const top = useMemo(() => topProducts(products, by, 10), [products, by]);
  const option = useMemo(
    () =>
      rankedOption(
        top.map((p) => ({
          label: p.label,
          value: by === 'revenue' ? p.revenueCents : p.quantity,
          valueText: by === 'revenue' ? euros(p.revenueCents) : quantityText(p.quantity),
        })),
        SERIES_COLORS.income,
      ),
    [top, by],
  );
  const moves = productMoves(data.sales.current, data.sales.previous);
  const pareto = paretoCount(products);

  if (products.length === 0) {
    return (
      <>
        <StatusView
          kind="empty"
          icon="receipt"
          title="Nessun file della cassa nel periodo"
          description="I prodotti arrivano dal file delle vendite esportato dalla cassa."
        />
        <div className={styles.links}>
          <ButtonLink block icon="upload" to="/statistiche/carica">
            Carica file della cassa
          </ButtonLink>
        </div>
      </>
    );
  }

  const list = (title: string, rows: typeof moves.up) =>
    rows.length > 0 && (
      <>
        <h3 className={styles.figureTitle}>{title}</h3>
        <ul className={styles.list}>
          {rows.map((move) => (
            <li key={move.label} className={styles.listRow}>
              <span className={styles.listName}>{move.label}</span>
              <span className={styles.listValue}>
                <Delta value={move.beforeCents > 0 ? move.deltaCents / move.beforeCents : null} />{' '}
                {move.deltaCents > 0 ? '+' : ''}
                {formatCents(move.deltaCents)}
              </span>
            </li>
          ))}
        </ul>
      </>
    );

  return (
    <>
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
        <ChartFigure
          title={
            by === 'revenue' ? 'I 10 prodotti che incassano di più' : 'I 10 prodotti più venduti'
          }
          note={
            pareto > 0
              ? `${pareto === 1 ? '1 prodotto fa' : `${pareto} prodotti fanno`} l’80% dell’incasso, su ${products.length} venduti.`
              : undefined
          }
          option={option}
          height={rankedHeight(top.length)}
          table={{
            head: ['Prodotto', 'Incasso', 'Quantità', 'Prezzo medio'],
            rows: top.map((p) => ({
              key: p.name,
              cells: [
                p.label,
                formatCents(p.revenueCents),
                quantityText(p.quantity),
                money(p.averageCents),
              ],
            })),
          }}
        />
      </Section>

      {(moves.up.length > 0 || moves.down.length > 0) && (
        <Section title="IN CRESCITA E IN CALO">
          <p className={styles.note}>
            Incasso dei prodotti {d.versus}, a parità di giorni con il file.
          </p>
          {list('In crescita', moves.up)}
          {list('In calo', moves.down)}
        </Section>
      )}
    </>
  );
}

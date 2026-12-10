import { useId, useState, type ReactNode } from 'react';
import styles from './SalesCharts.module.css';

// The dashboard's charts, in plain HTML and CSS (no chart library): columns over time, ranked
// horizontal bars, a two-part split bar and the stat tiles. One series each, in the accent green;
// every chart has its numbers in text too (the selected column's caption, a table view, labels).

/** Rounded steps for the value axis: 3 to 5 lines from 0 to a little above `max`. */
export function axisTicks(max: number): number[] {
  if (max <= 0) return [0];
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ?? rough;
  const ticks: number[] = [];
  for (let value = 0; value < max + step; value += step) {
    ticks.push(value);
    if (value >= max) break;
  }
  return ticks;
}

export type Column = {
  key: string;
  /** Under the column: "25", "Mar", "nov". */
  label: string;
  /** null: no data for that slot (an empty slot, not a zero). */
  value: number | null;
  /** The column the period is about (the selected day among the last 14). */
  highlight?: boolean;
};

/**
 * Columns over time. Tapping a column shows its value in the caption under the chart; the same
 * values are in the table under "Mostra i numeri".
 */
export function ColumnChart({
  title,
  columns,
  format,
  axisFormat = format,
  describe,
  empty = 'Nessun dato',
}: {
  title: string;
  columns: Column[];
  format: (value: number) => string;
  axisFormat?: (value: number) => string;
  /** The caption of a column: its full date and value. */
  describe: (column: Column) => string;
  empty?: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const tableId = useId();
  const values = columns.map((c) => c.value).filter((v): v is number => v !== null);
  const ticks = axisTicks(Math.max(0, ...values));
  const top = ticks[ticks.length - 1] ?? 0;
  const chosen =
    columns.find((c) => c.key === selected) ??
    columns.find((c) => c.highlight && c.value !== null) ??
    null;
  // A label under every column only when there is room; otherwise every few.
  const labelEvery = columns.length > 16 ? 5 : 1;

  return (
    <figure className={styles.figure}>
      <figcaption className={styles.chartTitle}>{title}</figcaption>
      {values.length === 0 ? (
        <p className={styles.empty}>{empty}</p>
      ) : (
        <>
          <div className={styles.plot}>
            <div className={styles.grid} aria-hidden="true">
              {ticks.map((tick) => (
                <div
                  key={tick}
                  className={styles.gridLine}
                  style={{ bottom: `${top > 0 ? (tick / top) * 100 : 0}%` }}
                >
                  <span className={styles.tick}>{axisFormat(tick)}</span>
                </div>
              ))}
            </div>
            <div
              className={styles.columns}
              data-focus={columns.some((c) => c.highlight) || selected !== null || undefined}
            >
              {columns.map((column, index) => {
                const height = column.value === null || top <= 0 ? 0 : (column.value / top) * 100;
                const isChosen = chosen?.key === column.key;
                return (
                  <button
                    key={column.key}
                    type="button"
                    className={styles.slot}
                    aria-label={describe(column)}
                    aria-pressed={isChosen}
                    disabled={column.value === null}
                    onClick={() => setSelected(column.key)}
                  >
                    <span className={styles.bar}>
                      {column.value === null ? (
                        <span className={styles.missing} />
                      ) : (
                        <span
                          className={styles.fill}
                          data-highlight={column.highlight || isChosen || undefined}
                          style={{ height: `${Math.max(height, column.value > 0 ? 1 : 0)}%` }}
                        />
                      )}
                    </span>
                    <span className={styles.slotLabel} aria-hidden="true">
                      {index % labelEvery === 0 || column.highlight ? column.label : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <p className={styles.caption} aria-live="polite">
            {chosen ? describe(chosen) : 'Tocca una colonna per vedere il valore.'}
          </p>
          <details className={styles.details}>
            <summary>Mostra i numeri</summary>
            <table className={styles.table} id={tableId}>
              <tbody>
                {columns.map((column) => (
                  <tr key={column.key}>
                    <th scope="row">{column.label}</th>
                    <td>{column.value === null ? '—' : format(column.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </figure>
  );
}

export type RankedRow = {
  key: string;
  label: string;
  value: number;
  /** The number at the end of the bar. */
  valueText: string;
  /** A second line under the label: share, quantity, change. */
  detail?: ReactNode;
};

/** Horizontal bars, longest first, with the value at the end of each bar. */
export function RankedBars({ rows, label }: { rows: RankedRow[]; label: string }) {
  const max = Math.max(0, ...rows.map((row) => row.value));
  return (
    <ol className={styles.ranked} aria-label={label}>
      {rows.map((row) => (
        <li key={row.key} className={styles.rankedRow}>
          <div className={styles.rankedHead}>
            <span className={styles.rankedLabel}>{row.label}</span>
            <span className={styles.rankedValue}>{row.valueText}</span>
          </div>
          <div className={styles.track} aria-hidden="true">
            <div
              className={styles.rankedFill}
              style={{ width: `${max > 0 ? Math.max(0, (row.value / max) * 100) : 0}%` }}
            />
          </div>
          {row.detail !== undefined && <div className={styles.rankedDetail}>{row.detail}</div>}
        </li>
      ))}
    </ol>
  );
}

/** A bar split in two parts (cash and electronic), with its legend and the values in text. */
export function SplitBar({ parts, label }: { parts: [SplitPart, SplitPart]; label: string }) {
  const total = parts[0].value + parts[1].value;
  return (
    <div className={styles.split}>
      <div className={styles.splitBar} aria-hidden="true" title={label}>
        {parts.map((part, index) =>
          part.value > 0 ? (
            <span
              key={part.name}
              className={styles.splitPart}
              data-series={index}
              style={{ flexGrow: total > 0 ? part.value / total : 0 }}
            />
          ) : null,
        )}
      </div>
      <ul className={styles.legend}>
        {parts.map((part, index) => (
          <li key={part.name} className={styles.legendItem}>
            <span className={styles.swatch} data-series={index} aria-hidden="true" />
            <span className={styles.legendName}>{part.name}</span>
            <span className={styles.legendValue}>{part.valueText}</span>
            <span className={styles.legendDetail}>{part.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type SplitPart = { name: string; value: number; valueText: string; detail: string };

/** A change shown with its arrow and sign, so it never relies on color alone. */
export function Delta({ value, suffix }: { value: number | null; suffix?: string }) {
  if (value === null) return null;
  const percent = Math.round(value * 100);
  const direction = percent > 0 ? 'up' : percent < 0 ? 'down' : 'flat';
  const arrow = direction === 'up' ? '▲' : direction === 'down' ? '▼' : '=';
  const text = `${percent > 0 ? '+' : ''}${percent}%`;
  return (
    <span className={styles.delta} data-direction={direction}>
      <span aria-hidden="true">{arrow} </span>
      {text}
      {suffix ? <span className={styles.deltaSuffix}> {suffix}</span> : null}
    </span>
  );
}

/** A headline figure: its name, the value, and how it compares. */
export function StatTile({
  label,
  value,
  note,
  children,
}: {
  label: string;
  value: string;
  note?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <div className={styles.tile}>
      <dt className={styles.tileLabel}>{label}</dt>
      <dd className={styles.tileValue}>{value}</dd>
      {note !== undefined && <dd className={styles.tileNote}>{note}</dd>}
      {children !== undefined && children !== null && (
        <dd className={styles.tileDelta}>{children}</dd>
      )}
    </div>
  );
}

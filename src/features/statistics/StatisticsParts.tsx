import { useId, type ReactNode } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { EChart } from './EChart';
import styles from './StatisticsPage.module.css';

/** A section of a tab, with its spaced-caps title. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.section}>
      <h2 id={id} className={styles.sectionTitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}

export type Table = { head: string[]; rows: { key: string; cells: string[] }[] };

/**
 * One chart: its title (what it shows), an optional note (a caveat stays on the chart), the
 * picture, and the same numbers as a table for screen readers and for anyone who wants them.
 */
export function ChartFigure({
  title,
  note,
  option,
  height,
  table,
}: {
  title: string;
  note?: string | undefined;
  option: EChartsCoreOption;
  height: number;
  table: Table;
}) {
  return (
    <figure className={styles.figure}>
      <figcaption>
        <h3 className={styles.figureTitle}>{title}</h3>
        {note !== undefined && <p className={styles.figureNote}>{note}</p>}
      </figcaption>
      <EChart option={option} height={height} />
      <details className={styles.details}>
        <summary>Mostra i numeri</summary>
        <table className={styles.table}>
          <thead>
            <tr>
              {table.head.map((cell) => (
                <th key={cell} scope="col">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.key}>
                {row.cells.map((cell, index) =>
                  index === 0 ? (
                    // oxlint-disable-next-line react/no-array-index-key -- fixed columns
                    <th key={index} scope="row">
                      {cell}
                    </th>
                  ) : (
                    // oxlint-disable-next-line react/no-array-index-key -- fixed columns
                    <td key={index}>{cell}</td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/**
 * A change with its arrow and sign, so it never relies on color alone. `good` says which way is
 * good news: up for takings, down for expenses.
 */
export function Delta({
  value,
  suffix,
  good = 'up',
}: {
  value: number | null;
  suffix?: string;
  good?: 'up' | 'down';
}) {
  if (value === null) return null;
  const percent = Math.round(value * 100);
  const direction = percent > 0 ? 'up' : percent < 0 ? 'down' : 'flat';
  const tone = direction === 'flat' ? 'flat' : direction === good ? 'good' : 'bad';
  const arrow = direction === 'up' ? '▲' : direction === 'down' ? '▼' : '=';
  return (
    <span className={styles.delta} data-tone={tone}>
      <span aria-hidden="true">{arrow} </span>
      {`${percent > 0 ? '+' : ''}${percent}%`}
      {suffix ? <span className={styles.deltaSuffix}> {suffix}</span> : null}
    </span>
  );
}

/** A headline figure: its name, the value, a note and how it compares. */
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

export function Toggle<T extends string>({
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

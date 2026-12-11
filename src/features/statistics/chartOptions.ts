import type { EChartsCoreOption } from 'echarts/core';
import { formatCents, formatInteger } from '../../shared/format';
import {
  CREAM,
  DIVIDER,
  FONT,
  GREEN,
  GRID,
  INK,
  INK_MUTED,
  NEUTRAL,
  OCHRE,
  PAPER,
  PLUM,
  RAMP,
} from './chartTheme';
import type { FlowStep } from './cashStats';

// The ECharts options of the Statistiche page: pure builders, one per chart, tested in
// chartOptions.test.ts. One axis per chart (always euros or always counts), thin marks with 4 px
// rounded data ends, a recessive grid, text in the text inks, a legend from two series up.

/** "1.234 €" on an axis or a label: whole euros. */
export function euros(cents: number): string {
  return `${formatInteger(Math.round(cents / 100))} €`;
}

/** "1,2k €" where room is short (axis ticks of large values). */
export function shortEuros(cents: number): string {
  const value = cents / 100;
  if (Math.abs(value) >= 1000) {
    return `${(value / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 })}k €`;
  }
  return `${formatInteger(Math.round(value))} €`;
}

function money(value: unknown): string {
  return typeof value === 'number' ? formatCents(Math.round(value)) : '—';
}

const text = { color: INK, fontFamily: FONT, fontSize: 12 };
const muted = { color: INK_MUTED, fontFamily: FONT, fontSize: 11 };

const tooltip = {
  confine: true,
  backgroundColor: PAPER,
  borderColor: DIVIDER,
  borderWidth: 1,
  padding: [6, 10],
  textStyle: { ...text, fontSize: 13 },
  extraCssText: 'box-shadow: 0 2px 8px rgba(0,0,0,0.12); border-radius: 8px;',
};

const legend = {
  top: 0,
  left: 0,
  icon: 'roundRect',
  itemWidth: 12,
  itemHeight: 12,
  itemGap: 16,
  textStyle: text,
};

function categoryAxis(labels: string[]) {
  return {
    type: 'category',
    data: labels,
    axisLine: { lineStyle: { color: DIVIDER } },
    axisTick: { show: false },
    axisLabel: { ...muted, hideOverlap: true },
  };
}

function valueAxis(format: (value: number) => string = shortEuros) {
  return {
    type: 'value',
    splitNumber: 3,
    axisLabel: { ...muted, formatter: format },
    splitLine: { lineStyle: { color: GRID } },
  };
}

const ROUND_TOP = [4, 4, 0, 0];
const ROUND_RIGHT = [0, 4, 4, 0];

function grid(withLegend: boolean) {
  return { left: 4, right: 12, top: withLegend ? 36 : 12, bottom: 4 };
}

const base = { animationDuration: 300, textStyle: text };

/** A bar series: thin, rounded at the data end, a 2 px surface gap from its neighbours. */
function bars(name: string, color: string, data: (number | null)[], extra: object = {}) {
  return {
    name,
    type: 'bar',
    data: data.map((value) => value ?? '-'),
    barMaxWidth: 18,
    barGap: '15%',
    itemStyle: { color, borderRadius: ROUND_TOP },
    emphasis: { focus: 'series' },
    ...extra,
  };
}

// Takings and expenses ------------------------------------------------------------------------

export type IncomeExpensePoint = {
  label: string;
  incomeCents: number | null;
  expensesCents: number | null;
};

/** Takings and expenses side by side per day (or month); the tooltip adds the difference. */
export function incomeExpensesOption(points: IncomeExpensePoint[]): EChartsCoreOption {
  return {
    ...base,
    color: [GREEN, OCHRE],
    legend,
    grid: grid(true),
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(201,192,143,0.18)' } },
      formatter: (params: { dataIndex: number }[]) => {
        const point = points[params[0]?.dataIndex ?? 0];
        if (!point) return '';
        const net =
          point.incomeCents === null ? null : point.incomeCents - (point.expensesCents ?? 0);
        return [
          `<strong>${point.label}</strong>`,
          `Incasso: ${money(point.incomeCents)}`,
          `Uscite: ${money(point.expensesCents)}`,
          net === null ? 'Chiusura senza incasso' : `Incasso − uscite: ${money(net)}`,
        ].join('<br>');
      },
    },
    xAxis: categoryAxis(points.map((p) => p.label)),
    yAxis: valueAxis(),
    series: [
      bars(
        'Incasso',
        GREEN,
        points.map((p) => p.incomeCents),
      ),
      bars(
        'Uscite',
        OCHRE,
        points.map((p) => p.expensesCents),
      ),
    ],
  };
}

// The day's cash ------------------------------------------------------------------------------

const FLOW_COLOR: Record<FlowStep['key'], string> = {
  fund: NEUTRAL,
  income: GREEN,
  card: PLUM,
  expenses: OCHRE,
  expected: INK,
};

/**
 * Waterfall of the day: each step starts where the one before ended; the last bar is the total
 * from zero. Direct labels: five bars, so each carries its amount.
 */
export function dayFlowOption(steps: FlowStep[]): EChartsCoreOption {
  let running = 0;
  const lows: number[] = [];
  const sizes: number[] = [];
  steps.forEach((step, index) => {
    const last = index === steps.length - 1;
    if (index === 0 || last) {
      lows.push(Math.min(0, step.cents));
      sizes.push(Math.abs(step.cents));
      running = step.cents;
      return;
    }
    const next = running + step.cents;
    lows.push(Math.min(running, next));
    sizes.push(Math.abs(step.cents));
    running = next;
  });
  return {
    ...base,
    grid: { left: 4, right: 12, top: 24, bottom: 4 },
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'none' },
      formatter: (params: { dataIndex: number }[]) => {
        const step = steps[params[0]?.dataIndex ?? 0];
        if (!step) return '';
        const sign = step.key === 'card' || step.key === 'expenses' ? '− ' : '';
        return `<strong>${step.label}</strong><br>${sign}${money(Math.abs(step.cents))}`;
      },
    },
    xAxis: {
      ...categoryAxis(steps.map((s) => s.label)),
      axisLabel: { ...muted, interval: 0, width: 64, overflow: 'break' },
    },
    yAxis: valueAxis(),
    series: [
      {
        type: 'bar',
        stack: 'flow',
        silent: true,
        itemStyle: { color: 'transparent' },
        data: lows,
      },
      {
        type: 'bar',
        stack: 'flow',
        barMaxWidth: 36,
        data: sizes.map((size, index) => ({
          value: size,
          itemStyle: {
            color: FLOW_COLOR[steps[index]?.key ?? 'fund'],
            borderRadius: 4,
          },
        })),
        label: {
          show: true,
          position: 'top',
          ...text,
          formatter: ({ dataIndex }: { dataIndex: number }) => {
            const step = steps[dataIndex];
            if (!step) return '';
            const sign =
              (step.key === 'card' || step.key === 'expenses') && step.cents !== 0 ? '−' : '';
            return `${sign}${euros(Math.abs(step.cents))}`;
          },
        },
      },
    ],
  };
}

// Calendar ------------------------------------------------------------------------------------

/** The month as a calendar, each day shaded by its takings (one hue, light to dark). */
export function calendarOption(
  month: string,
  days: { day: string; incomeCents: number | null }[],
): EChartsCoreOption {
  const values = days.flatMap((d) => (d.incomeCents === null ? [] : [d.incomeCents]));
  const max = values.length > 0 ? Math.max(...values) : 1;
  const min = values.length > 0 ? Math.min(...values) : 0;
  const first = `${month}-01`;
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
  const last = `${month}-${String(lastDay.getUTCDate()).padStart(2, '0')}`;
  return {
    ...base,
    tooltip: {
      ...tooltip,
      formatter: ({ value }: { value: [string, number] }) => {
        const day = new Date(`${value[0]}T00:00:00Z`).toLocaleDateString('it-IT', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          timeZone: 'UTC',
        });
        return `<strong>${day}</strong><br>Incasso: ${money(value[1])}`;
      },
    },
    visualMap: {
      show: false,
      min,
      max: max === min ? min + 1 : max,
      inRange: { color: RAMP },
    },
    calendar: {
      orient: 'vertical',
      range: [first, last],
      top: 28,
      left: 4,
      right: 4,
      bottom: 4,
      cellSize: ['auto', 44],
      splitLine: { show: false },
      itemStyle: { color: CREAM, borderColor: PAPER, borderWidth: 3 },
      yearLabel: { show: false },
      monthLabel: { show: false },
      dayLabel: {
        firstDay: 1,
        position: 'start',
        nameMap: ['D', 'L', 'M', 'M', 'G', 'V', 'S'],
        ...muted,
      },
    },
    series: [
      {
        type: 'heatmap',
        coordinateSystem: 'calendar',
        // Dark cells carry white text, light ones black: the label keeps its contrast.
        data: days.flatMap((d) =>
          d.incomeCents === null
            ? []
            : [
                {
                  value: [d.day, d.incomeCents],
                  label: { color: (d.incomeCents - min) / (max - min || 1) > 0.6 ? PAPER : INK },
                },
              ],
        ),
        label: {
          show: true,
          fontFamily: FONT,
          fontSize: 12,
          formatter: ({ value }: { value: [string, number] }) =>
            `${Number(value[0].slice(8, 10))}\n${shortEuros(value[1])}`,
        },
        itemStyle: { borderColor: PAPER, borderWidth: 3, borderRadius: 6 },
      },
    ],
  };
}

// Stacks and splits ---------------------------------------------------------------------------

export type StackSeries = { name: string; color: string; values: (number | null)[] };

/** Parts of a whole per day (or month), stacked; a 2 px surface line between the segments. */
export function stackedOption(labels: string[], series: StackSeries[]): EChartsCoreOption {
  return {
    ...base,
    color: series.map((s) => s.color),
    legend,
    grid: grid(true),
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(201,192,143,0.18)' } },
      valueFormatter: money,
    },
    xAxis: categoryAxis(labels),
    yAxis: valueAxis(),
    series: series.map((s, index) =>
      bars(s.name, s.color, s.values, {
        stack: 'total',
        barGap: undefined,
        itemStyle: {
          color: s.color,
          borderColor: PAPER,
          borderWidth: 1,
          borderRadius: index === series.length - 1 ? ROUND_TOP : 0,
        },
      }),
    ),
  };
}

export type Slice = { name: string; color: string; cents: number };

/** A ring of the parts of a total, the total in the middle; the legend names every part. */
export function donutOption(slices: Slice[], centre: string): EChartsCoreOption {
  return {
    ...base,
    color: slices.map((s) => s.color),
    legend: { ...legend, top: undefined, bottom: 0, left: 'center' },
    tooltip: {
      ...tooltip,
      trigger: 'item',
      formatter: ({ name, value, percent }: { name: string; value: number; percent: number }) =>
        `<strong>${name}</strong><br>${money(value)} · ${Math.round(percent)}%`,
    },
    series: [
      {
        type: 'pie',
        radius: ['52%', '76%'],
        center: ['50%', '44%'],
        avoidLabelOverlap: true,
        padAngle: 1,
        itemStyle: { borderColor: PAPER, borderWidth: 2, borderRadius: 4 },
        label: {
          show: true,
          position: 'center',
          formatter: () => centre,
          ...text,
          fontSize: 16,
          fontWeight: 600,
        },
        emphasis: { scale: false, label: { show: true } },
        labelLine: { show: false },
        data: slices.map((s) => ({ name: s.name, value: s.cents })),
      },
    ],
  };
}

// Rankings ------------------------------------------------------------------------------------

export type RankRow = { label: string; value: number; valueText: string; color?: string };

/** Horizontal bars, the largest on top, each with its value at the end. */
export function rankedOption(rows: RankRow[], color: string): EChartsCoreOption {
  const max = rows.reduce((m, row) => Math.max(m, row.value), 0);
  return {
    ...base,
    grid: { left: 4, right: 4, top: 4, bottom: 4 },
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'none' },
      formatter: (params: { dataIndex: number }[]) => {
        const row = rows[params[0]?.dataIndex ?? 0];
        return row ? `<strong>${row.label}</strong><br>${row.valueText}` : '';
      },
    },
    xAxis: { type: 'value', show: false, max: max > 0 ? max * 1.6 : 1 },
    yAxis: {
      type: 'category',
      inverse: true,
      data: rows.map((row) => row.label),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { ...text, width: 120, overflow: 'truncate' },
    },
    series: [
      {
        type: 'bar',
        barMaxWidth: 16,
        data: rows.map((row) => ({
          value: row.value,
          itemStyle: { color: row.color ?? color, borderRadius: ROUND_RIGHT },
        })),
        label: {
          show: true,
          position: 'right',
          ...muted,
          color: INK,
          formatter: ({ dataIndex }: { dataIndex: number }) => rows[dataIndex]?.valueText ?? '',
        },
      },
    ],
  };
}

/** Rows of a ranked chart: 30 px each, at least 120 px. */
export function rankedHeight(count: number): number {
  return Math.max(120, count * 30 + 8);
}

// Two series by weekday -----------------------------------------------------------------------

export type GroupSeries = { name: string; color: string; values: (number | null)[] };

/** Bars grouped by category (e.g. weekday), one axis in euros. */
export function groupedOption(labels: string[], series: GroupSeries[]): EChartsCoreOption {
  return {
    ...base,
    color: series.map((s) => s.color),
    legend: series.length > 1 ? legend : undefined,
    grid: grid(series.length > 1),
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(201,192,143,0.18)' } },
      valueFormatter: money,
    },
    xAxis: categoryAxis(labels),
    yAxis: valueAxis(),
    series: series.map((s) => bars(s.name, s.color, s.values)),
  };
}

/** Positive and negative bars around zero (Entrate B): green above, ochre below. */
export function divergingOption(labels: string[], values: (number | null)[]): EChartsCoreOption {
  return {
    ...base,
    grid: grid(false),
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(201,192,143,0.18)' } },
      valueFormatter: money,
    },
    xAxis: { ...categoryAxis(labels), axisLine: { onZero: true, lineStyle: { color: DIVIDER } } },
    yAxis: valueAxis(),
    series: [
      {
        name: 'Entrate B',
        type: 'bar',
        barMaxWidth: 18,
        data: values.map((value) =>
          value === null
            ? '-'
            : {
                value,
                itemStyle: {
                  color: value >= 0 ? GREEN : OCHRE,
                  borderRadius: value >= 0 ? ROUND_TOP : [0, 0, 4, 4],
                },
              },
        ),
      },
    ],
  };
}

/** A line over the period (e.g. the average receipt), counts or euros on its one axis. */
export function lineOption(
  labels: string[],
  name: string,
  values: (number | null)[],
  format: (value: number) => string,
): EChartsCoreOption {
  return {
    ...base,
    grid: grid(false),
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: DIVIDER } },
      valueFormatter: (value: unknown) => (typeof value === 'number' ? format(value) : '—'),
    },
    xAxis: { ...categoryAxis(labels), boundaryGap: false },
    yAxis: { ...valueAxis(format), scale: true },
    series: [
      {
        name,
        type: 'line',
        data: values.map((value) => value ?? '-'),
        connectNulls: false,
        symbol: 'circle',
        symbolSize: 8,
        showSymbol: values.filter((v) => v !== null).length <= 31,
        lineStyle: { width: 2, color: GREEN },
        itemStyle: { color: GREEN, borderColor: PAPER, borderWidth: 2 },
      },
    ],
  };
}

export const SERIES_COLORS = { income: GREEN, expenses: OCHRE, third: PLUM, other: NEUTRAL };

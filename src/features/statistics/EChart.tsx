import { useEffect, useRef } from 'react';
import { BarChart, HeatmapChart, LineChart, PieChart } from 'echarts/charts';
import {
  CalendarComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import { init, use as registerParts, type EChartsCoreOption, type EChartsType } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';

// Apache ECharts, only the pieces the Statistiche page uses (tree-shaken), drawn as SVG: sharp on
// any screen and light on the phone. The page is a lazy route, so none of it reaches the other
// screens' bundle.
registerParts([
  BarChart,
  LineChart,
  PieChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  CalendarComponent,
  VisualMapComponent,
  SVGRenderer,
]);

/**
 * One chart. The picture is decorative for screen readers (`aria-hidden`): every chart of the page
 * sits in a ChartFigure with its title and a table of the same numbers.
 */
export function EChart({ option, height }: { option: EChartsCoreOption; height: number }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<EChartsType | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    // jsdom (tests) has no layout: give it a size so the chart still renders.
    const size = element.clientWidth > 0 ? {} : { width: 360, height };
    const instance = init(element, null, { renderer: 'svg', locale: 'EN', ...size });
    chart.current = instance;
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (element.clientWidth > 0) instance.resize();
          });
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, [height]);

  useEffect(() => {
    chart.current?.setOption(option, { notMerge: true });
  }, [option]);

  return <div ref={box} aria-hidden="true" style={{ height, width: '100%' }} />;
}

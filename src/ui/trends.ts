import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import type { PanelSnapshot } from '../sim/simulation.ts';
import { element, formatClock } from './dom.ts';

const windowS = 600;
const chartHeightPx = 190;
/** Shown in a chart's legend until the pointer is over a trend. */
const noValue = '--';

interface TrendSeries {
  label: string;
  /** CSS custom property that holds the line colour. */
  colorVar: string;
  read: (snapshot: PanelSnapshot) => number;
}

interface ReferenceLine {
  value: number;
  label: string;
}

interface TrendSpec {
  title: string;
  decimals: number;
  range: [number, number];
  series: TrendSeries[];
  referenceLines?: ReferenceLine[];
}

const trendSpecs: TrendSpec[] = [
  {
    title: 'Steam generator level, % of narrow range',
    decimals: 1,
    range: [0, 100],
    series: [
      {
        label: 'Channel 1',
        colorVar: '--series-1',
        read: ({ displayed }) => displayed.narrowRangeLevel1 * 100,
      },
      {
        label: 'Channel 2',
        colorVar: '--series-2',
        read: ({ displayed }) => displayed.narrowRangeLevel2 * 100,
      },
      {
        label: 'Channel 3',
        colorVar: '--series-3',
        read: ({ displayed }) => displayed.narrowRangeLevel3 * 100,
      },
    ],
    referenceLines: [
      { value: 21, label: 'Low-low 21%' },
      { value: 78, label: 'High-high 78%' },
    ],
  },
  {
    title: 'Steam and feed flow (channel 1), kg/s',
    decimals: 0,
    range: [0, 600],
    series: [
      { label: 'Steam', colorVar: '--series-1', read: ({ displayed }) => displayed.steamFlow1 },
      { label: 'Feed', colorVar: '--series-2', read: ({ displayed }) => displayed.feedFlow1 },
    ],
  },
  {
    title: 'Steam pressure (channel 1), MPa',
    decimals: 2,
    range: [6, 8],
    series: [
      {
        label: 'Pressure',
        colorVar: '--series-1',
        read: ({ displayed }) => displayed.steamPressure1 / 1e6,
      },
    ],
  },
];

function cssColor(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function drawReferenceLines(chart: uPlot, lines: ReferenceLine[]): void {
  const { ctx, bbox } = chart;
  ctx.save();
  ctx.strokeStyle = cssColor('--text-secondary');
  ctx.fillStyle = cssColor('--text-secondary');
  ctx.lineWidth = 1.5 * uPlot.pxRatio;
  ctx.setLineDash([6 * uPlot.pxRatio, 4 * uPlot.pxRatio]);
  ctx.font = `${11 * uPlot.pxRatio}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  for (const { value, label } of lines) {
    const y = chart.valToPos(value, 'y', true);
    ctx.beginPath();
    ctx.moveTo(bbox.left, y);
    ctx.lineTo(bbox.left + bbox.width, y);
    ctx.stroke();
    ctx.fillText(label, bbox.left + 6 * uPlot.pxRatio, y - 3 * uPlot.pxRatio);
  }
  ctx.restore();
}

function createChart(spec: TrendSpec, host: HTMLElement): uPlot {
  const axis: uPlot.Axis = {
    stroke: () => cssColor('--text-secondary'),
    grid: { stroke: () => cssColor('--gridline'), width: 1 },
    ticks: { show: false },
    font: '11px system-ui, sans-serif',
  };
  return new uPlot(
    {
      width: host.clientWidth,
      height: chartHeightPx,
      cursor: { sync: { key: 'trends' }, drag: { x: false, y: false } },
      scales: {
        x: {
          time: false,
          range: (_chart, _min, max) => [Math.max(0, max - windowS), Math.max(max, 60)],
        },
        y: {
          range: (_chart, min, max) => [Math.min(spec.range[0], min), Math.max(spec.range[1], max)],
        },
      },
      axes: [
        { ...axis, size: 28, values: (_chart, ticks) => ticks.map(formatClock) },
        { ...axis, size: 44 },
      ],
      series: [
        {
          label: 'Time',
          value: (_chart, timeS: number | null) => (timeS === null ? noValue : formatClock(timeS)),
        },
        ...spec.series.map(({ label, colorVar }) => ({
          label,
          stroke: () => cssColor(colorVar),
          width: 2,
          points: { show: false },
          value: (_chart: uPlot, value: number | null) => value?.toFixed(spec.decimals) ?? noValue,
        })),
      ],
      hooks: {
        draw: [
          (chart) => {
            drawReferenceLines(chart, spec.referenceLines ?? []);
          },
        ],
      },
    },
    [[], ...spec.series.map(() => [])],
    host,
  );
}

export interface Trends {
  root: HTMLElement;
  /** Builds the charts. Call once the root is on the page, so widths are known. */
  mount(): void;
  record(snapshot: PanelSnapshot): void;
  clear(): void;
  redraw(): void;
}

export function createTrends(): Trends {
  const root = element('section', 'trends');
  let timesS: number[] = [];
  const trends = trendSpecs.map((spec) => {
    const host = element('div', 'chart');
    root.append(element('article', 'card', element('h2', '', spec.title), host));
    return { spec, host, values: spec.series.map((): number[] => []) };
  });
  let charts: uPlot[] = [];

  const redraw = (): void => {
    charts.forEach((chart, i) => {
      chart.setData([timesS, ...(trends[i]?.values ?? [])]);
    });
  };

  return {
    root,
    redraw,
    mount() {
      charts = trends.map(({ spec, host }) => createChart(spec, host));
      new ResizeObserver(() => {
        charts.forEach((chart, i) => {
          chart.setSize({ width: trends[i]?.host.clientWidth ?? 0, height: chartHeightPx });
        });
      }).observe(root);
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
    },
    record(snapshot) {
      timesS.push(snapshot.timeS);
      for (const { spec, values } of trends) {
        spec.series.forEach(({ read }, i) => values[i]?.push(read(snapshot)));
      }
      if (timesS.length > windowS + 1) {
        timesS.shift();
        for (const { values } of trends) values.forEach((column) => column.shift());
      }
    },
    clear() {
      timesS = [];
      for (const trend of trends) trend.values = trend.spec.series.map(() => []);
    },
  };
}

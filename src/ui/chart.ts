import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { element, formatClock } from './dom.ts';
import type { SeriesColor } from './history.ts';

/** Shown in the legend until the pointer is over the chart. */
const noValue = '--';
const legendHeightPx = 32;
const tickStepsS = [10, 30, 60, 120, 300, 600, 1800, 3600];

export interface ReferenceLine {
  value: number;
  label: string;
}

/** A moment marked on the time axis. */
export interface TimeMark {
  timeS: number;
  kind: 'fault' | 'alarm' | 'action';
}

export interface ChartLine {
  label: string;
  /** The true value is drawn heavier, in the text colour. */
  color: SeriesColor | 'true';
}

export interface ChartSpec {
  title: string;
  decimals: number;
  /** The axis always covers this much, and grows if a value goes outside it. */
  range: [number, number];
  series: ChartLine[];
  referenceLines?: ReferenceLine[];
  timeMarks?: TimeMark[];
  /** Shows this much, ending at the newest value. Left out, it shows everything. */
  windowS?: number;
}

export interface Chart {
  root: HTMLElement;
  /** Times in seconds, then one list of values for each series. */
  update(timesS: readonly number[], values: readonly (readonly number[])[]): void;
  destroy(): void;
}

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

const markColors = {
  fault: '--alarm',
  alarm: '--series-4',
  action: '--text-secondary',
} as const;

/** Faults cross the whole plot. Alarms and actions are ticks, alarms on top and actions below. */
function drawTimeMarks(chart: uPlot, marks: TimeMark[]): void {
  const { ctx, bbox } = chart;
  const tickPx = 10 * uPlot.pxRatio;
  const bottom = bbox.top + bbox.height;
  ctx.save();
  ctx.lineWidth = 2 * uPlot.pxRatio;
  for (const { timeS, kind } of marks) {
    const x = chart.valToPos(timeS, 'x', true);
    ctx.strokeStyle = cssColor(markColors[kind]);
    ctx.beginPath();
    ctx.moveTo(x, kind === 'action' ? bottom - tickPx : bbox.top);
    ctx.lineTo(x, kind === 'alarm' ? bbox.top + tickPx : bottom);
    ctx.stroke();
  }
  ctx.restore();
}

/** A full-size trend that fills whatever space its root is given. */
export function createChart(spec: ChartSpec): Chart {
  const host = element('div', 'chart-host');
  const root = element('figure', 'chart', element('figcaption', '', spec.title), host);
  const size = (): { width: number; height: number } => ({
    width: host.clientWidth,
    height: Math.max(host.clientHeight - legendHeightPx, 60),
  });
  const axis: uPlot.Axis = {
    stroke: () => cssColor('--text-secondary'),
    grid: { stroke: () => cssColor('--gridline'), width: 1 },
    ticks: { show: false },
    font: '11px system-ui, sans-serif',
  };
  const plot = new uPlot(
    {
      width: 300,
      height: 150,
      cursor: { drag: { x: false, y: false } },
      scales: {
        x: {
          time: false,
          range: (_chart, _min, max) => [
            Math.max(0, max - (spec.windowS ?? Infinity)),
            Math.max(max, 60),
          ],
        },
        y: {
          range: (_chart, min, max) => [Math.min(spec.range[0], min), Math.max(spec.range[1], max)],
        },
      },
      axes: [
        { ...axis, size: 28, incrs: tickStepsS, values: (_chart, ticks) => ticks.map(formatClock) },
        { ...axis, size: 44 },
      ],
      series: [
        {
          label: 'Time',
          value: (_chart, timeS: number | null) => (timeS === null ? noValue : formatClock(timeS)),
        },
        ...spec.series.map(({ label, color }) => ({
          label,
          stroke: () => cssColor(color === 'true' ? '--text-primary' : `--series-${color}`),
          width: color === 'true' ? 5 : 2,
          points: { show: false },
          value: (_chart: uPlot, value: number | null) => value?.toFixed(spec.decimals) ?? noValue,
        })),
      ],
      hooks: {
        draw: [
          (chart) => {
            drawReferenceLines(chart, spec.referenceLines ?? []);
            drawTimeMarks(chart, spec.timeMarks ?? []);
          },
        ],
      },
    },
    [[], ...spec.series.map(() => [])],
    host,
  );
  const resize = new ResizeObserver(() => {
    plot.setSize(size());
  });
  resize.observe(host);

  return {
    root,
    update(timesS, values) {
      plot.setData([[...timesS], ...values.map((line) => [...line])]);
    },
    destroy() {
      resize.disconnect();
      plot.destroy();
    },
  };
}

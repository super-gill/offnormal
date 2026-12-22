import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { element, formatClock } from './dom.ts';
import { type History, type Series, historyS } from './history.ts';

/** Shown in the legend until the pointer is over the chart. */
const noValue = '--';
const legendHeightPx = 32;

interface ReferenceLine {
  value: number;
  label: string;
}

export interface ChartSpec {
  title: string;
  decimals: number;
  /** The axis always covers this much, and grows if a value goes outside it. */
  range: [number, number];
  series: Series[];
  referenceLines?: ReferenceLine[];
}

export interface Chart {
  root: HTMLElement;
  update(history: History): void;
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
          range: (_chart, _min, max) => [Math.max(0, max - historyS), Math.max(max, 60)],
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
        ...spec.series.map(({ label, color }) => ({
          label,
          stroke: () => cssColor(`--series-${color}`),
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
  const resize = new ResizeObserver(() => {
    plot.setSize(size());
  });
  resize.observe(host);

  return {
    root,
    update(history) {
      plot.setData([
        history.map(({ timeS }) => timeS),
        ...spec.series.map(({ read }) => history.map(read)),
      ]);
    },
    destroy() {
      resize.disconnect();
      plot.destroy();
    },
  };
}

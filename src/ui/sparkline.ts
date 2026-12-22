import type { History, Series } from './history.ts';

const svgNamespace = 'http://www.w3.org/2000/svg';
const shownS = 120;
const height = 24;
const padding = 2;

export interface Sparkline {
  root: SVGSVGElement;
  update(history: History): void;
}

/** A small trend of the last two minutes. The span keeps instrument noise from filling the height. */
export function createSparkline(series: readonly Series[], minSpan: number): Sparkline {
  const root = document.createElementNS(svgNamespace, 'svg');
  root.setAttribute('viewBox', `0 0 ${shownS} ${height}`);
  root.setAttribute('preserveAspectRatio', 'none');
  root.setAttribute('aria-hidden', 'true');
  root.classList.add('sparkline');
  const lines = series.map(({ color }) => {
    const line = document.createElementNS(svgNamespace, 'polyline');
    line.style.stroke = `var(--series-${color})`;
    root.append(line);
    return line;
  });

  return {
    root,
    update(history) {
      const recent = history.slice(-shownS - 1);
      const columns = series.map(({ read }) => recent.map(read));
      const low = Math.min(...columns.flat());
      const high = Math.max(...columns.flat());
      const span = Math.max(high - low, minSpan);
      const bottom = (low + high - span) / 2;
      columns.forEach((values, i) => {
        const points = values.map((value, x) => {
          const y = height - padding - ((value - bottom) / span) * (height - 2 * padding);
          return `${x},${y.toFixed(2)}`;
        });
        lines[i]?.setAttribute('points', points.join(' '));
      });
    },
  };
}

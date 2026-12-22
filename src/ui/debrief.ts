import type { RunLog } from '../log/runLog.ts';
import { type Outcome, judgeOutcome } from '../scenario/scenario.ts';
import { type Chart, type ChartLine, type ChartSpec, type TimeMark, createChart } from './chart.ts';
import { type EventLine, eventLines } from './describeEvent.ts';
import { button, element, formatClock } from './dom.ts';
import { percent } from './format.ts';
import type { Assignment } from './shifts.ts';
import { tripLines } from './tiles.ts';

export interface Debrief {
  root: HTMLElement;
  destroy(): void;
}

interface DebriefChart {
  name: string;
  spec: Omit<ChartSpec, 'series' | 'timeMarks'>;
  /** Log signals are multiplied by this for display. */
  scale: number;
  /** The true line comes first, so the thinner instrument lines show on top of it. */
  lines: (ChartLine & { signal: string })[];
}

const debriefCharts: DebriefChart[] = [
  {
    name: 'Water level',
    spec: { title: 'Level, %', decimals: 1, range: [15, 80], referenceLines: tripLines },
    scale: 100,
    lines: [
      { label: 'Really', color: 'true', signal: 'true.narrowRangeLevelFrac' },
      { label: 'Instrument 1', color: 1, signal: 'displayed.narrowRangeLevel1' },
      { label: 'Instrument 2', color: 2, signal: 'displayed.narrowRangeLevel2' },
      { label: 'Instrument 3', color: 3, signal: 'displayed.narrowRangeLevel3' },
    ],
  },
  {
    name: 'Feed valve',
    spec: { title: 'Feed valve opening, %', decimals: 1, range: [0, 100] },
    scale: 100,
    lines: [
      { label: 'Really', color: 'true', signal: 'true.feedValveFrac' },
      { label: 'Told to be', color: 1, signal: 'demand.feedValveFrac' },
      { label: 'Position shown', color: 2, signal: 'displayed.feedValvePosition' },
    ],
  },
  {
    name: 'Steam flow',
    spec: { title: 'Steam flow, kg/s', decimals: 0, range: [350, 500] },
    scale: 1,
    lines: [
      { label: 'Really', color: 'true', signal: 'true.steamFlowKgS' },
      { label: 'Instrument 1', color: 1, signal: 'displayed.steamFlow1' },
      { label: 'Instrument 2', color: 3, signal: 'displayed.steamFlow2' },
    ],
  },
  {
    name: 'Feed flow',
    spec: { title: 'Feed flow, kg/s', decimals: 0, range: [200, 500] },
    scale: 1,
    lines: [
      { label: 'Really', color: 'true', signal: 'true.feedFlowKgS' },
      { label: 'Instrument 1', color: 1, signal: 'displayed.feedFlow1' },
      { label: 'Instrument 2', color: 3, signal: 'displayed.feedFlow2' },
    ],
  },
];

function headline({ scenario }: Assignment, outcome: Outcome | null): string {
  if (!scenario || !outcome) return 'Free play over';
  if (outcome.goalMet) return 'Goal met';
  if (outcome.trip !== null) return 'The plant tripped';
  return outcome.ranFullTime ? 'No trip, but goal missed' : 'Shift ended early';
}

function outcomeText({ scenario }: Assignment, outcome: Outcome | null, log: RunLog): string {
  if (!scenario || !outcome) return '';
  const lastLevel = log.samples['true.narrowRangeLevelFrac']?.at(-1) ?? NaN;
  if (outcome.trip !== null) return `Real level at the trip was ${percent(lastLevel)}%.`;
  if (outcome.worstLevelErrorFrac === null) return `Real level was ${percent(lastLevel)}%.`;
  const { targetFrac, bandFrac, fromS } = scenario.levelGoal;
  const since = fromS === 0 ? 'the start' : formatClock(fromS);
  return `The furthest real level got from ${percent(targetFrac)}% after ${since} was ${percent(outcome.worstLevelErrorFrac, 1)}%. The limit was ${percent(bandFrac)}%.`;
}

const markKinds: Partial<Record<EventLine['kind'], TimeMark['kind']>> = {
  fault: 'fault',
  alarm: 'alarm',
  action: 'action',
};

/** What really happened, beside what the panel showed. */
export function createDebrief(assignment: Assignment, log: RunLog): Debrief {
  const { scenario, title } = assignment;
  const outcome = scenario ? judgeOutcome(scenario, log) : null;
  const lines = eventLines(log.events);
  const timeMarks = lines.flatMap(({ timeS, kind }) => {
    const mark = markKinds[kind];
    return mark ? [{ timeS, kind: mark }] : [];
  });

  // One point a second is as fine as the chart can show.
  const { stepsPerSecond } = log.header;
  const secondCount = Math.floor((log.sampleCount - 1) / stepsPerSecond) + 1;
  const timesS = Array.from({ length: secondCount }, (_, second) => second);

  const chartHost = element('div', 'charts');
  let chart: Chart | undefined;
  const show = ({ name, spec, scale, lines: series }: DebriefChart): void => {
    chart?.destroy();
    chart = createChart({ ...spec, series, timeMarks });
    chartHost.replaceChildren(chart.root);
    chart.update(
      timesS,
      series.map(({ signal }) => {
        const column = log.samples[signal];
        return timesS.map((second) => (column?.[second * stepsPerSecond] ?? NaN) * scale);
      }),
    );
    for (const [chartName, node] of tabs) {
      node.setAttribute('aria-pressed', String(chartName === name));
    }
  };
  const tabs = new Map(
    debriefCharts.map((choice) => [
      choice.name,
      button(choice.name, 'flat', () => {
        show(choice);
      }),
    ]),
  );
  const [firstChart] = debriefCharts;
  if (firstChart) show(firstChart);

  const answer = scenario
    ? [
        element('h3', '', 'What was wrong'),
        element('p', '', scenario.answer.cause),
        element('h3', '', 'What gave it away'),
        element('p', '', scenario.answer.evidence),
        element('h3', '', 'What to do about it'),
        element('p', '', scenario.answer.remedy),
      ]
    : [];

  return {
    root: element(
      'section',
      'debrief',
      element(
        'div',
        'card debrief-story',
        element('h2', '', `${title}: ${headline(assignment, outcome)}`),
        element('p', '', outcomeText(assignment, outcome, log)),
        ...answer,
      ),
      element(
        'div',
        'card debrief-trend',
        element('nav', 'debrief-tabs', ...tabs.values()),
        chartHost,
        element(
          'p',
          'mark-key',
          element('span', 'fault', 'Fault starts or gets worse'),
          element('span', 'alarm', 'Alarm comes in'),
          element('span', 'action', 'You did something'),
        ),
      ),
      element(
        'div',
        'card debrief-events',
        element('h2', '', 'Everything that happened'),
        element(
          'ol',
          'event-lines',
          ...lines.map(({ timeS, kind, text }) =>
            element('li', kind, element('time', '', formatClock(timeS)), text),
          ),
        ),
      ),
    ),
    destroy() {
      chart?.destroy();
    },
  };
}

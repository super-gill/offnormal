import type { PanelSnapshot } from '../sim/simulation.ts';
import type { ChartSpec, ReferenceLine } from './chart.ts';
import { megapascals, percent } from './format.ts';
import type { Series } from './history.ts';

/** A live chart, which reads its values from the panel. */
export type TrendSpec = Omit<ChartSpec, 'series' | 'timeMarks' | 'windowS'> & { series: Series[] };

export interface TileSpec {
  id: string;
  title: string;
  unit: string;
  /** The compressed view: one line of values, each with a short name. */
  summary: { label: string; read: (snapshot: PanelSnapshot) => string }[];
  sparkline: { series: Series[]; minSpan: number };
  /** What the opened tile says and draws. */
  about: string;
  charts: TrendSpec[];
}

export const tripLines: ReferenceLine[] = [
  { value: 21, label: 'Low trip 21%' },
  { value: 78, label: 'High trip 78%' },
];

const level: Series[] = [
  { label: 'Level 1', color: 1, read: ({ displayed: d }) => d.narrowRangeLevel1 * 100 },
  { label: 'Level 2', color: 2, read: ({ displayed: d }) => d.narrowRangeLevel2 * 100 },
  { label: 'Level 3', color: 3, read: ({ displayed: d }) => d.narrowRangeLevel3 * 100 },
];
const flow: Series[] = [
  { label: 'Steam out 1', color: 1, read: ({ displayed: d }) => d.steamFlow1 },
  { label: 'Feed in 1', color: 2, read: ({ displayed: d }) => d.feedFlow1 },
  { label: 'Steam out 2', color: 3, read: ({ displayed: d }) => d.steamFlow2 },
  { label: 'Feed in 2', color: 4, read: ({ displayed: d }) => d.feedFlow2 },
];
const pressure: Series[] = [
  { label: 'Pressure 1', color: 1, read: ({ displayed: d }) => d.steamPressure1 / 1e6 },
  { label: 'Pressure 2', color: 2, read: ({ displayed: d }) => d.steamPressure2 / 1e6 },
  { label: 'Pressure 3', color: 3, read: ({ displayed: d }) => d.steamPressure3 / 1e6 },
];
const valve: Series[] = [
  { label: 'Demand', color: 1, read: ({ demands }) => demands.feedValveFrac * 100 },
  { label: 'Position', color: 2, read: ({ displayed: d }) => d.feedValvePosition * 100 },
];
const pumpSpeed: Series[] = [
  { label: 'Demand', color: 1, read: ({ demands }) => demands.feedPumpSpeedFrac * 100 },
  { label: 'Speed', color: 2, read: ({ displayed: d }) => d.feedPumpSpeed * 100 },
];

export const tileSpecs: readonly TileSpec[] = [
  {
    id: 'level',
    title: 'Water level',
    unit: '%',
    summary: [
      { label: '1', read: ({ displayed: d }) => percent(d.narrowRangeLevel1, 1) },
      { label: '2', read: ({ displayed: d }) => percent(d.narrowRangeLevel2, 1) },
      { label: '3', read: ({ displayed: d }) => percent(d.narrowRangeLevel3, 1) },
    ],
    sparkline: { series: level, minSpan: 10 },
    about:
      'How much water is in the steam generator, measured three times over. The controllers aim for 44%. If two of the three reach 21% or 78%, the plant trips and the run ends.',
    charts: [
      {
        title: 'Level, %',
        decimals: 1,
        range: [0, 100],
        series: level,
        referenceLines: tripLines,
      },
    ],
  },
  {
    id: 'flow',
    title: 'Steam and feed flow',
    unit: 'kg/s',
    summary: [
      { label: 'Steam', read: ({ displayed: d }) => d.steamFlow1.toFixed(0) },
      { label: 'Feed', read: ({ displayed: d }) => d.feedFlow1.toFixed(0) },
    ],
    sparkline: { series: flow.slice(0, 2), minSpan: 60 },
    about:
      'Steam leaves for the turbine and feed water replaces it. When feed is below steam, the steam generator is losing water, whatever the level is doing at that moment.',
    charts: [{ title: 'Flow, kg/s', decimals: 0, range: [200, 500], series: flow }],
  },
  {
    id: 'pressure',
    title: 'Steam pressure',
    unit: 'MPa',
    summary: [
      { label: '1', read: ({ displayed: d }) => megapascals(d.steamPressure1) },
      { label: '2', read: ({ displayed: d }) => megapascals(d.steamPressure2) },
      { label: '3', read: ({ displayed: d }) => megapascals(d.steamPressure3) },
    ],
    sparkline: { series: pressure, minSpan: 0.3 },
    about:
      'Pressure dips when the turbine takes more steam and rises when it takes less. There is no control for it here; it follows turbine load.',
    charts: [{ title: 'Pressure, MPa', decimals: 2, range: [6.5, 7.5], series: pressure }],
  },
  {
    id: 'feed-valve',
    title: 'Feed valve',
    unit: '%',
    summary: [
      { label: 'Demand', read: ({ demands }) => percent(demands.feedValveFrac) },
      { label: 'Position', read: ({ displayed: d }) => percent(d.feedValvePosition) },
    ],
    sparkline: { series: valve, minSpan: 10 },
    about:
      'The main way to control level. Demand is what the valve has been told to do, and position is where it says it is. Opening it lets in more feed water.',
    charts: [{ title: 'Opening, %', decimals: 1, range: [0, 100], series: valve }],
  },
  {
    id: 'feed-pump',
    title: 'Feed pump',
    unit: '%',
    summary: [
      { label: 'Demand', read: ({ demands }) => percent(demands.feedPumpSpeedFrac) },
      { label: 'Speed', read: ({ displayed: d }) => percent(d.feedPumpSpeed) },
    ],
    sparkline: { series: pumpSpeed, minSpan: 5 },
    about:
      'Pushes feed water in against steam pressure. If it runs too slowly to beat that pressure, feed flow stops however far the valve is open.',
    charts: [
      { title: 'Speed, %', decimals: 1, range: [80, 110], series: pumpSpeed },
      {
        title: 'Pump discharge pressure, MPa',
        decimals: 2,
        range: [7, 9],
        series: [
          {
            label: 'Discharge',
            color: 1,
            read: ({ displayed: d }) => d.feedPumpDischargePressure / 1e6,
          },
        ],
      },
    ],
  },
];

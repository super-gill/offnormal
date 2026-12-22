import type { ControlSettings } from '../sim/controls.ts';
import type { DisplayedValues } from '../instruments/instruments.ts';
import type { PanelSnapshot } from '../sim/simulation.ts';
import { megapascals, percent } from './format.ts';

const svgNamespace = 'http://www.w3.org/2000/svg';

/** Narrow-range level 0% and 100% as heights on the drawing. */
const levelBottomY = 300;
const levelTopY = 110;
const flowDashLength = 24;
/** Rated flow moves the dashes this far in a second. */
const flowSpeedPerS = 40;
const ratedFlowKgS = 441;

const levelChannels = {
  1: 'narrowRangeLevel1',
  2: 'narrowRangeLevel2',
  3: 'narrowRangeLevel3',
} as const satisfies Record<ControlSettings['levelChannel'], keyof DisplayedValues>;

function svg(
  tag: string,
  attributes: Record<string, string | number>,
  ...children: (Node | string)[]
): SVGElement {
  const node = document.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.append(...children);
  return node;
}

function text(x: number, y: number, content: string, className = 'name'): SVGElement {
  return svg('text', { x, y, class: className }, content);
}

function levelY(levelFrac: number): number {
  return levelBottomY - Math.min(Math.max(levelFrac, 0), 1) * (levelBottomY - levelTopY);
}

interface ReadingBox {
  /** The tile that a press opens. */
  view: string;
  name: string;
  x: number;
  y: number;
  width: number;
  lines: { label: string; read: (snapshot: PanelSnapshot) => string }[];
}

const lineHeight = 21;

const readingBoxes: ReadingBox[] = [
  {
    view: 'feed-pump',
    name: 'Feed pump',
    x: 90,
    y: 330,
    width: 170,
    lines: [
      { label: 'Speed', read: ({ displayed: d }) => `${percent(d.feedPumpSpeed)}%` },
      {
        label: 'Discharge',
        read: ({ displayed: d }) => `${megapascals(d.feedPumpDischargePressure)} MPa`,
      },
    ],
  },
  {
    view: 'feed-valve',
    name: 'Feed valve',
    x: 290,
    y: 330,
    width: 150,
    lines: [
      { label: 'Demand', read: ({ demands }) => `${percent(demands.feedValveFrac)}%` },
      { label: 'Position', read: ({ displayed: d }) => `${percent(d.feedValvePosition)}%` },
    ],
  },
  {
    view: 'flow',
    name: 'Feed flow',
    x: 270,
    y: 150,
    width: 150,
    lines: [
      { label: '1', read: ({ displayed: d }) => `${d.feedFlow1.toFixed(0)} kg/s` },
      { label: '2', read: ({ displayed: d }) => `${d.feedFlow2.toFixed(0)} kg/s` },
    ],
  },
  {
    view: 'level',
    name: 'Water level',
    x: 650,
    y: 190,
    width: 150,
    lines: [
      { label: '1', read: ({ displayed: d }) => `${percent(d.narrowRangeLevel1, 1)}%` },
      { label: '2', read: ({ displayed: d }) => `${percent(d.narrowRangeLevel2, 1)}%` },
      { label: '3', read: ({ displayed: d }) => `${percent(d.narrowRangeLevel3, 1)}%` },
      { label: 'Wide range', read: ({ displayed: d }) => `${percent(d.wideRangeLevel, 1)}%` },
    ],
  },
  {
    view: 'pressure',
    name: 'Steam pressure',
    x: 270,
    y: 20,
    width: 170,
    lines: [
      { label: '1', read: ({ displayed: d }) => `${megapascals(d.steamPressure1)} MPa` },
      { label: '2', read: ({ displayed: d }) => `${megapascals(d.steamPressure2)} MPa` },
      { label: '3', read: ({ displayed: d }) => `${megapascals(d.steamPressure3)} MPa` },
    ],
  },
  {
    view: 'flow',
    name: 'Steam flow',
    x: 650,
    y: 65,
    width: 150,
    lines: [
      { label: '1', read: ({ displayed: d }) => `${d.steamFlow1.toFixed(0)} kg/s` },
      { label: '2', read: ({ displayed: d }) => `${d.steamFlow2.toFixed(0)} kg/s` },
    ],
  },
];

export interface PlantDiagram {
  root: SVGElement;
  update(snapshot: PanelSnapshot): void;
}

/** The plant as a drawing, showing only what the instruments say. A reading opens its trend. */
export function createPlantDiagram(open: (view: string) => void): PlantDiagram {
  const updaters: ((snapshot: PanelSnapshot) => void)[] = [];

  const createReading = ({ view, name, x, y, width, lines }: ReadingBox): SVGElement => {
    const height = 30 + lines.length * lineHeight;
    const group = svg(
      'g',
      { class: 'reading', transform: `translate(${x} ${y})`, role: 'button', tabindex: 0 },
      svg('rect', { width, height, rx: 6 }),
      text(10, 20, name),
      ...lines.flatMap(({ label, read }, i) => {
        const lineY = 41 + i * lineHeight;
        const value = text(width - 10, lineY, '', 'value');
        updaters.push((snapshot) => {
          value.textContent = read(snapshot);
        });
        return [text(10, lineY, label, 'label'), value];
      }),
    );
    group.setAttribute('aria-label', `${name}, open trend`);
    group.addEventListener('click', () => {
      open(view);
    });
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') open(view);
    });
    return group;
  };

  /** A pipe whose dashes move with the flow its first instrument reads. */
  const createPipe = (
    path: string,
    className: string,
    readFlowKgS: (displayed: DisplayedValues) => number,
  ): SVGElement => {
    const dashes = svg('path', { d: path, class: 'flow' });
    let travelled = 0;
    let previousS = 0;
    updaters.push(({ timeS, displayed }) => {
      const elapsedS = Math.max(timeS - previousS, 0);
      previousS = timeS;
      travelled += (elapsedS * flowSpeedPerS * readFlowKgS(displayed)) / ratedFlowKgS;
      travelled %= flowDashLength;
      dashes.setAttribute('stroke-dashoffset', (-travelled).toFixed(1));
    });
    return svg('g', { class: `pipe ${className}` }, svg('path', { d: path }), dashes);
  };

  const water = svg('rect', { class: 'water', x: 470, width: 140, 'clip-path': 'url(#vessel)' });
  updaters.push(({ displayed, settings }) => {
    const y = levelY(displayed[levelChannels[settings.levelChannel]]);
    water.setAttribute('y', y.toFixed(1));
    water.setAttribute('height', (400 - y).toFixed(1));
  });

  const load = text(890, 236, '', 'value middle');
  updaters.push(({ demands }) => {
    load.textContent = `${percent(demands.turbineLoadFrac)}% load`;
  });

  const vesselPath =
    'M480 100 Q480 60 540 60 Q600 60 600 100 L600 250 L580 280 L580 375 Q580 395 540 395 Q500 395 500 375 L500 280 L480 250 Z';
  const tripLine = (levelFrac: number, label: string): SVGElement =>
    svg(
      'g',
      { class: 'trip-line', 'clip-path': 'url(#vessel)' },
      svg('line', { x1: 480, x2: 600, y1: levelY(levelFrac), y2: levelY(levelFrac) }),
      text(540, levelY(levelFrac) - 4, label, 'label middle'),
    );

  const root = svg(
    'svg',
    { class: 'plant', viewBox: '0 0 980 420', role: 'group', 'aria-label': 'Plant diagram' },
    svg('clipPath', { id: 'vessel' }, svg('path', { d: vesselPath })),
    createPipe('M10 290 L500 290', 'feed', ({ feedFlow1 }) => feedFlow1),
    createPipe('M540 60 L540 30 L890 30 L890 110', 'steam', ({ steamFlow1 }) => steamFlow1),
    text(10, 275, 'From condenser', 'label'),
    svg('circle', { class: 'equipment', cx: 175, cy: 290, r: 26 }),
    svg('path', { class: 'mark', d: 'M163 276 L163 304 L192 290 Z' }),
    svg('path', { class: 'equipment', d: 'M343 272 L343 308 L387 272 L387 308 Z' }),
    svg('path', { class: 'vessel-back', d: vesselPath }),
    water,
    svg('path', { class: 'tubes', d: 'M520 395 L520 325 Q540 300 560 325 L560 395' }),
    svg('path', { class: 'vessel', d: vesselPath }),
    tripLine(0.78, 'High trip'),
    tripLine(0.21, 'Low trip'),
    text(540, 414, 'Heat from the reactor', 'label middle'),
    text(540, 106, 'Steam generator', 'label middle'),
    svg('path', { class: 'equipment', d: 'M850 125 L930 105 L930 205 L850 185 Z' }),
    text(890, 160, 'Turbine', 'name middle'),
    load,
    ...readingBoxes.map(createReading),
  );

  return {
    root,
    update(snapshot) {
      for (const update of updaters) update(snapshot);
    },
  };
}

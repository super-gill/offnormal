import { encodeLog } from '../log/logFile.ts';
import { createScriptedRun } from '../log/runScript.ts';
import { referencePlant } from '../sim/data/referencePlant.ts';
import { stepsPerSecond } from '../sim/simulation.ts';
import { type GameSpeed, createStepClock } from '../sim/stepClock.ts';
import { alarmNames, eventHistory, tripMessages } from './alarms.ts';
import { type Chart, createChart } from './chart.ts';
import { createControls } from './controls.ts';
import { type Debrief, createDebrief } from './debrief.ts';
import { button, element, formatClock } from './dom.ts';
import { type History, historyS } from './history.ts';
import { createPlantDiagram } from './plantDiagram.ts';
import { playTestGuide } from './playTest.ts';
import { type Assignment, createShiftList, handoverView } from './shifts.ts';
import { createSparkline } from './sparkline.ts';
import './style.css';
import { type TileSpec, type TrendSpec, tileSpecs } from './tiles.ts';

/** In a shift, load the player asks for arrives this slowly. The outline's figure. */
const shiftLoadRatePerMinute = 0.01;

type Screen = 'shifts' | 'panel' | 'debrief';

let screen: Screen = 'shifts';
let assignment: Assignment | null = null;
/** Replaced as soon as a shift starts. Until then it only gives the panel something to draw. */
let run = createScriptedRun(
  { id: 'idle', seed: 0, initialLoadFrac: 1, durationS: 0, steps: [] },
  referencePlant,
);
let latest = run.panel();
let history: History = [latest];
let clock = createStepClock();
let speed: GameSpeed = 1;

/** What fills the detail area. The log records it with every action. */
const homeView = 'plant';
let openView = homeView;
let openCharts: { spec: TrendSpec; chart: Chart }[] = [];

// Header

const clockText = element('output', 'clock');
const speedChoices: { speed: GameSpeed; label: string; key: string }[] = [
  { speed: 0, label: 'Pause', key: 'p' },
  { speed: 1, label: '1x', key: '1' },
  { speed: 2, label: '2x', key: '2' },
  { speed: 4, label: '4x', key: '4' },
];
const speedButtons = speedChoices.map((choice) => ({
  choice,
  node: button(choice.label, 'flat', () => {
    setSpeed(choice.speed);
  }),
}));

function setSpeed(next: GameSpeed): void {
  speed = next;
  for (const { choice, node } of speedButtons) {
    node.setAttribute('aria-pressed', String(choice.speed === speed));
  }
}

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (screen !== 'panel') return;
  if (event.key === 'Escape') open(homeView);
  const choice = speedChoices.find(({ key }) => key === event.key.toLowerCase());
  if (choice) setSpeed(choice.speed);
});

function saveLog(): void {
  const url = URL.createObjectURL(new Blob([encodeLog(run.log())], { type: 'application/json' }));
  const link = element('a', '');
  link.href = url;
  link.download = `off-normal-run-${latest.tick}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

const tripBanner = element('p', 'trip');
tripBanner.setAttribute('role', 'alert');

// Detail area

const detail = element('section', 'detail card');
const diagram = createPlantDiagram(open);
const viewButtons = new Map<string, HTMLButtonElement>();

function open(view: string): void {
  openView = view;
  for (const [id, node] of viewButtons) node.setAttribute('aria-pressed', String(id === view));
  for (const { chart } of openCharts) chart.destroy();
  openCharts = [];
  const tile = tileSpecs.find(({ id }) => id === view);
  if (tile) {
    openCharts = tile.charts.map((spec) => ({
      spec,
      chart: createChart({ ...spec, windowS: historyS }),
    }));
    detail.replaceChildren(
      element('h2', '', tile.title),
      element('p', 'about', tile.about),
      element('div', 'charts', ...openCharts.map(({ chart }) => chart.root)),
    );
    updateCharts();
  } else if (view === 'alarms') {
    detail.replaceChildren(
      element('h2', '', 'Alarms and reports, newest first'),
      eventHistory(run.events),
    );
  } else if (view === homeView) {
    diagram.update(latest);
    detail.replaceChildren(diagram.root);
  } else if (view === 'handover' && assignment) {
    detail.replaceChildren(handoverView(assignment));
  } else {
    detail.replaceChildren(element('h2', '', 'Play test'), playTestGuide());
  }
}

function updateCharts(): void {
  const timesS = history.map(({ timeS }) => timeS);
  for (const { spec, chart } of openCharts) {
    chart.update(
      timesS,
      spec.series.map(({ read }) => history.map(read)),
    );
  }
}

function opener(view: string, node: HTMLButtonElement): HTMLButtonElement {
  viewButtons.set(view, node);
  return node;
}

// Tiles

function createTile(spec: TileSpec): { root: HTMLElement; update: () => void; trend: () => void } {
  const values = spec.summary.map(({ label, read }) => ({
    read,
    label,
    text: element('span', 'value'),
  }));
  const sparkline = createSparkline(spec.sparkline.series, spec.sparkline.minSpan);
  const root = opener(
    spec.id,
    button('', 'tile', () => {
      open(spec.id);
    }),
  );
  root.append(
    element('span', 'tile-title', spec.title, element('span', 'unit', spec.unit)),
    element(
      'span',
      'tile-values',
      ...values.map(({ label, text }) =>
        element('span', '', element('span', 'label', label), text),
      ),
    ),
    sparkline.root,
  );
  return {
    root,
    update() {
      for (const { read, text } of values) text.textContent = read(latest);
    },
    trend() {
      sparkline.update(history);
    },
  };
}

const tiles = tileSpecs.map(createTile);

const alarmText = element('span', 'alarm-names');
const alarmCount = element('span', 'value');
const alarmTile = opener(
  'alarms',
  button('', 'tile', () => {
    open('alarms');
  }),
);
alarmTile.append(
  element('span', 'tile-title', 'Alarms'),
  element('span', 'tile-values', alarmCount),
  alarmText,
);

// Running

const controls = createControls(
  (command) => {
    if (screen !== 'panel') return;
    run.act(command, openView);
    latest = run.panel();
    render();
  },
  () => (assignment?.scenario ? shiftLoadRatePerMinute : undefined),
);

let listedEvents = 0;
function render(): void {
  const endS = assignment?.scenario?.script.durationS;
  clockText.textContent =
    formatClock(latest.timeS) + (endS === undefined ? '' : ` / ${formatClock(endS)}`);
  controls.update(latest);
  for (const tile of tiles) tile.update();
  if (openView === homeView) diagram.update(latest);
  alarmCount.textContent =
    latest.alarms.size === 0 ? 'None' : `\u26a0 ${latest.alarms.size} active`;
  alarmText.textContent = [...latest.alarms].map((id) => alarmNames[id]).join(', ');
  alarmTile.classList.toggle('alarming', latest.alarms.size > 0);
  tripBanner.textContent =
    screen === 'debrief' && latest.trip !== null ? tripMessages[latest.trip] : '';
  if (openView === 'alarms' && run.events.length !== listedEvents) open('alarms');
  listedEvents = run.events.length;
}

function renderTrends(): void {
  for (const tile of tiles) tile.trend();
  updateCharts();
}

// Moving between the shift list, the panel and the debrief

let debrief: Debrief | undefined;

function show(next: Screen): void {
  screen = next;
  debrief?.destroy();
  debrief = undefined;
  if (screen === 'debrief' && assignment) debrief = createDebrief(assignment, run.log());
  header.replaceChildren(element('h1', '', 'Off-Normal'), ...headerItems[screen]);
  const content = {
    shifts: [shiftList],
    panel: [
      controls.root,
      element('nav', 'tiles', ...tiles.map(({ root }) => root), alarmTile),
      detail,
    ],
    debrief: debrief ? [debrief.root] : [],
  };
  app.className = `screen-${screen}`;
  app.replaceChildren(header, tripBanner, ...content[screen]);
}

function start(next: Assignment): void {
  assignment = next;
  run = createScriptedRun(next.script, referencePlant);
  latest = run.panel();
  history = [latest];
  clock = createStepClock();
  setSpeed(1);
  show('panel');
  open(next.scenario ? 'handover' : homeView);
  render();
  renderTrends();
}

function finish(): void {
  show('debrief');
  render();
}

let previousFrameMs: number | undefined;
function frame(nowMs: number): void {
  const elapsedS = (nowMs - (previousFrameMs ?? nowMs)) / 1000;
  previousFrameMs = nowMs;
  const steps = clock.stepsForFrame(elapsedS, speed);
  if (steps > 0 && screen === 'panel') {
    const recorded = history;
    for (let i = 0; i < steps && !run.finished; i++) {
      run.step();
      latest = run.panel();
      if (latest.tick % stepsPerSecond === 0) history = [...history, latest].slice(-historyS - 1);
    }
    render();
    if (history !== recorded) renderTrends();
    if (run.finished) finish();
  }
  requestAnimationFrame(frame);
}

const again = (): void => {
  if (assignment) start(assignment);
};
const chooseShift = (): void => {
  show('shifts');
};
const viewButton = (view: string, label: string): HTMLButtonElement =>
  opener(
    view,
    button(label, 'flat', () => {
      open(view);
    }),
  );
const headerItems: Record<Screen, HTMLElement[]> = {
  shifts: [],
  panel: [
    viewButton(homeView, 'Plant'),
    viewButton('handover', 'Handover'),
    viewButton('play-test', 'Play test'),
    element('div', 'speeds', clockText, ...speedButtons.map(({ node }) => node)),
    button('End and debrief', 'flat', finish),
  ],
  debrief: [
    element(
      'div',
      'speeds',
      button('Save log', 'flat', saveLog),
      button('Play it again', 'flat', again),
      button('Choose a shift', 'flat', chooseShift),
    ),
  ],
};
const header = element('header', '');
const shiftList = createShiftList(start);

const appRoot = document.querySelector('#app');
if (!appRoot) throw new Error('index.html has no #app element');
const app = appRoot;
show('shifts');
requestAnimationFrame(frame);

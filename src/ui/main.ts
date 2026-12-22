import { encodeLog } from '../log/logFile.ts';
import { type RecordedRun, createRecordedRun } from '../log/recordedRun.ts';
import { referencePlant } from '../sim/data/referencePlant.ts';
import { stepsPerSecond } from '../sim/simulation.ts';
import { type GameSpeed, createStepClock } from '../sim/stepClock.ts';
import { alarmNames, eventHistory, tripMessages } from './alarms.ts';
import { type Chart, createChart } from './chart.ts';
import { createControls } from './controls.ts';
import { button, element, formatClock } from './dom.ts';
import { type History, historyS } from './history.ts';
import { createPlantDiagram } from './plantDiagram.ts';
import { playTestGuide } from './playTest.ts';
import { createSparkline } from './sparkline.ts';
import './style.css';
import { type TileSpec, tileSpecs } from './tiles.ts';

const startRun = (): RecordedRun =>
  createRecordedRun({
    config: referencePlant,
    seed: crypto.getRandomValues(new Uint32Array(1))[0] ?? 0,
    initialLoadFrac: 1,
    scenario: { id: 'free-play', hash: '' },
  });

let run = startRun();
let latest = run.panel();
let history: History = [latest];
let clock = createStepClock();
let speed: GameSpeed = 1;

/** What fills the detail area. The log records it with every action. */
const homeView = 'plant';
let openView = homeView;
let openCharts: Chart[] = [];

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
  for (const chart of openCharts) chart.destroy();
  openCharts = [];
  const tile = tileSpecs.find(({ id }) => id === view);
  if (tile) {
    openCharts = tile.charts.map(createChart);
    detail.replaceChildren(
      element('h2', '', tile.title),
      element('p', 'about', tile.about),
      element('div', 'charts', ...openCharts.map(({ root }) => root)),
    );
    for (const chart of openCharts) chart.update(history);
  } else if (view === 'alarms') {
    detail.replaceChildren(
      element('h2', '', 'Alarms and reports, newest first'),
      eventHistory(run.events),
    );
  } else if (view === homeView) {
    diagram.update(latest);
    detail.replaceChildren(diagram.root);
  } else {
    detail.replaceChildren(element('h2', '', 'Play test'), playTestGuide());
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

const controls = createControls((command) => {
  run.act(command, openView);
  latest = run.panel();
  render();
});

let listedEvents = 0;
function render(): void {
  clockText.textContent = formatClock(latest.timeS);
  controls.update(latest);
  for (const tile of tiles) tile.update();
  if (openView === homeView) diagram.update(latest);
  alarmCount.textContent =
    latest.alarms.size === 0 ? 'None' : `\u26a0 ${latest.alarms.size} active`;
  alarmText.textContent = [...latest.alarms].map((id) => alarmNames[id]).join(', ');
  alarmTile.classList.toggle('alarming', latest.alarms.size > 0);
  tripBanner.textContent =
    latest.trip === null ? '' : `${tripMessages[latest.trip]} Press Restart to try again.`;
  if (openView === 'alarms' && run.events.length !== listedEvents) open('alarms');
  listedEvents = run.events.length;
}

function renderTrends(): void {
  for (const tile of tiles) tile.trend();
  for (const chart of openCharts) chart.update(history);
}

function restart(): void {
  run = startRun();
  latest = run.panel();
  history = [latest];
  clock = createStepClock();
  open(openView);
  render();
  renderTrends();
}

let previousFrameMs: number | undefined;
function frame(nowMs: number): void {
  const elapsedS = (nowMs - (previousFrameMs ?? nowMs)) / 1000;
  previousFrameMs = nowMs;
  const steps = clock.stepsForFrame(elapsedS, speed);
  if (steps > 0 && latest.trip === null) {
    const recorded = history;
    for (let i = 0; i < steps && latest.trip === null; i++) {
      run.step();
      latest = run.panel();
      if (latest.tick % stepsPerSecond === 0) history = [...history, latest].slice(-historyS - 1);
    }
    render();
    if (history !== recorded) renderTrends();
  }
  requestAnimationFrame(frame);
}

const app = document.querySelector('#app');
if (!app) throw new Error('index.html has no #app element');
app.replaceChildren(
  element(
    'header',
    '',
    element('h1', '', 'Off-Normal'),
    opener(
      homeView,
      button('Plant', 'flat', () => {
        open(homeView);
      }),
    ),
    opener(
      'play-test',
      button('Play test', 'flat', () => {
        open('play-test');
      }),
    ),
    element('div', 'speeds', clockText, ...speedButtons.map(({ node }) => node)),
    button('Save log', 'flat', saveLog),
    button('Restart', 'flat', restart),
  ),
  tripBanner,
  controls.root,
  element('nav', 'tiles', ...tiles.map(({ root }) => root), alarmTile),
  detail,
);
setSpeed(1);
restart();
requestAnimationFrame(frame);

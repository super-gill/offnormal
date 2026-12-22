import { referencePlant } from '../sim/data/referencePlant.ts';
import type { PlantSnapshot } from '../sim/plant.ts';
import {
  type SimCommand,
  type SimSnapshot,
  type Simulation,
  createSimulation,
  stepsPerSecond,
} from '../sim/simulation.ts';
import { type GameSpeed, createStepClock } from '../sim/stepClock.ts';
import { button, element, formatClock } from './dom.ts';
import './style.css';
import { createTrends } from './trends.ts';

const startSim = (): Simulation =>
  createSimulation({ config: referencePlant, seed: 1, initialLoadFrac: 1 });

let sim = startSim();
let latest = sim.snapshot();
let clock = createStepClock();
let speed: GameSpeed = 1;
let stopped = false;

const trends = createTrends();
const updaters: ((snapshot: SimSnapshot) => void)[] = [];

const clockText = element('output', 'clock');
updaters.push(({ timeS }) => {
  clockText.textContent = formatClock(timeS);
});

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
  const choice = speedChoices.find(({ key }) => key === event.key.toLowerCase());
  if (choice) setSpeed(choice.speed);
});

const message = element('p', 'message');
message.setAttribute('role', 'status');

function restart(): void {
  sim = startSim();
  latest = sim.snapshot();
  clock = createStepClock();
  stopped = false;
  message.textContent = '';
  trends.clear();
  trends.record(latest);
  render();
}

function reading(label: string, unit: string, read: (plant: PlantSnapshot) => string): HTMLElement {
  const value = element('span', 'value');
  updaters.push(({ plant }) => {
    value.textContent = read(plant);
  });
  return element(
    'div',
    'reading',
    element('span', 'label', label),
    element('span', '', value, ` ${unit}`),
  );
}

const percent = (frac: number): string => (frac * 100).toFixed(0);

function control(
  label: string,
  readDemand: (snapshot: SimSnapshot) => number,
  command: (frac: number) => SimCommand,
): HTMLElement {
  const demandText = element('span', 'value');
  let demandFrac = 0;
  updaters.push((snapshot) => {
    demandFrac = readDemand(snapshot);
    demandText.textContent = percent(demandFrac);
  });
  const press = (changePercent: number): HTMLButtonElement => {
    const text = `${changePercent > 0 ? '+' : '\u2212'}${Math.abs(changePercent)}`;
    const node = button(text, 'raised', () => {
      sim.send(command(demandFrac + changePercent / 100));
      latest = sim.snapshot();
      render();
    });
    node.setAttribute('aria-label', `${label} ${text}%`);
    return node;
  };
  return element(
    'div',
    'control',
    element('span', 'label', label),
    press(-5),
    press(-1),
    element('span', 'demand', demandText, '%'),
    press(1),
    press(5),
  );
}

function render(): void {
  for (const update of updaters) update(latest);
  trends.redraw();
}

function advance(steps: number): void {
  for (let i = 0; i < steps; i++) {
    sim.step();
    latest = sim.snapshot();
    if (latest.tick % stepsPerSecond === 0) trends.record(latest);
  }
}

let previousFrameMs: number | undefined;
function frame(nowMs: number): void {
  const elapsedS = (nowMs - (previousFrameMs ?? nowMs)) / 1000;
  previousFrameMs = nowMs;
  const steps = stopped ? 0 : clock.stepsForFrame(elapsedS, speed);
  if (steps > 0) {
    try {
      advance(steps);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      stopped = true;
      message.textContent =
        'The plant has gone past what the model covers: the steam generator boiled dry, filled up or left its pressure range. Restart to try again.';
    }
    render();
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
    clockText,
    element('div', 'speeds', ...speedButtons.map(({ node }) => node)),
    button('Restart', 'flat', restart),
  ),
  element(
    'p',
    'intro',
    'You are the level controller. Change turbine load, then use the feed valve and pump to keep steam generator level between the two dashed lines. Nothing trips yet, and every reading here is the true value.',
  ),
  message,
  element(
    'section',
    'panel',
    element(
      'article',
      'card',
      element('h2', '', 'Controls'),
      control(
        'Turbine load',
        ({ demands }) => demands.turbineLoadFrac,
        (loadFrac) => ({ kind: 'setTurbineLoad', loadFrac }),
      ),
      control(
        'Feed valve',
        ({ demands }) => demands.feedValveFrac,
        (demandFrac) => ({ kind: 'setFeedValve', demandFrac }),
      ),
      control(
        'Feed pump speed',
        ({ demands }) => demands.feedPumpSpeedFrac,
        (speedFrac) => ({ kind: 'setFeedPumpSpeed', speedFrac }),
      ),
    ),
    element(
      'article',
      'card',
      element('h2', '', 'Readings'),
      element(
        'div',
        'readings',
        reading('Level', '%', (p) => (p.narrowRangeLevelFrac * 100).toFixed(1)),
        reading('Water mass', 't', (p) => (p.liquidMassKg / 1000).toFixed(1)),
        reading('Steam pressure', 'MPa', (p) => (p.steamPressurePa / 1e6).toFixed(2)),
        reading('Steam flow', 'kg/s', (p) => p.steamFlowKgS.toFixed(0)),
        reading('Feed flow', 'kg/s', (p) => p.feedFlowKgS.toFixed(0)),
        reading('Feed valve position', '%', (p) => percent(p.feedValveFrac)),
      ),
    ),
  ),
  trends.root,
);
trends.mount();
setSpeed(1);
restart();
requestAnimationFrame(frame);

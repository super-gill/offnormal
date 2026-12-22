import { referencePlant } from '../sim/data/referencePlant.ts';
import type { DisplayedValues } from '../instruments/instruments.ts';
import type { ControlMode, ControlSettings, OperatorCommand } from '../sim/controls.ts';
import type { AlarmId, Trip } from '../sim/protection.ts';
import { encodeLog } from '../log/logFile.ts';
import { type RecordedRun, createRecordedRun } from '../log/recordedRun.ts';
import { type PanelSnapshot, stepsPerSecond } from '../sim/simulation.ts';
import { type GameSpeed, createStepClock } from '../sim/stepClock.ts';
import { button, element, formatClock } from './dom.ts';
import './style.css';
import { createTrends } from './trends.ts';

const viewName = 'overview';

const startRun = (): RecordedRun =>
  createRecordedRun({
    config: referencePlant,
    seed: crypto.getRandomValues(new Uint32Array(1))[0] ?? 0,
    initialLoadFrac: 1,
    scenario: { id: 'free-play', hash: '' },
  });

let run = startRun();
let latest = run.panel();
let clock = createStepClock();
let speed: GameSpeed = 1;

const trends = createTrends();
const updaters: ((snapshot: PanelSnapshot) => void)[] = [];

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
  run = startRun();
  latest = run.panel();
  clock = createStepClock();
  message.textContent = '';
  trends.clear();
  trends.record(latest);
  render();
}

function reading(
  label: string,
  unit: string,
  read: (displayed: DisplayedValues) => string,
): HTMLElement {
  const value = element('span', 'value');
  updaters.push(({ displayed }) => {
    value.textContent = read(displayed);
  });
  return element(
    'div',
    'reading',
    element('span', 'label', label),
    element('span', '', value, ` ${unit}`),
  );
}

const percent = (frac: number, decimals = 0): string => (frac * 100).toFixed(decimals);
const megapascals = (pressurePa: number): string => (pressurePa / 1e6).toFixed(2);

function operate(command: OperatorCommand): void {
  run.act(command, viewName);
  latest = run.panel();
  render();
}

/** A row of plant buttons where one is always pressed. */
function selector<T extends string | number>(
  label: string,
  choices: readonly { value: T; text: string }[],
  read: (settings: ControlSettings) => T,
  command: (value: T) => OperatorCommand,
): HTMLElement {
  const buttons = choices.map(({ value, text }) => {
    const node = button(text, 'raised', () => {
      operate(command(value));
    });
    node.setAttribute('aria-label', `${label} ${text}`);
    updaters.push(({ settings }) => {
      node.setAttribute('aria-pressed', String(read(settings) === value));
    });
    return node;
  });
  return element('div', 'control', element('span', 'label', label), ...buttons);
}

const modes = [
  { value: 'auto', text: 'Auto' },
  { value: 'manual', text: 'Manual' },
] as const;
const twoChannels = [
  { value: 1, text: '1' },
  { value: 2, text: '2' },
] as const;
const threeChannels = [...twoChannels, { value: 3, text: '3' }] as const;

/** Raise and lower buttons for a demand. They are dead while its controller is in auto. */
function demandControl(
  label: string,
  readDemand: (snapshot: PanelSnapshot) => number,
  command: (frac: number) => OperatorCommand,
  readMode: (settings: ControlSettings) => ControlMode = () => 'manual',
): HTMLElement {
  const demandText = element('span', 'value');
  updaters.push((snapshot) => {
    demandText.textContent = percent(readDemand(snapshot));
  });
  const press = (changePercent: number): HTMLButtonElement => {
    const text = `${changePercent > 0 ? '+' : '\u2212'}${Math.abs(changePercent)}`;
    const node = button(text, 'raised', () => {
      operate(command(readDemand(latest) + changePercent / 100));
    });
    node.setAttribute('aria-label', `${label} ${text}%`);
    updaters.push(({ settings }) => {
      node.disabled = readMode(settings) === 'auto';
    });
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

const alarmNames: Record<AlarmId, string> = {
  levelHigh: 'Level high against program',
  levelLow: 'Level low against program',
  flowMismatch: 'Steam and feed flow mismatch',
  feedValveAtLimit: 'Feed valve demand at limit',
  levelChannelDeviation: 'Level channels disagree',
};
const shownAlarmEvents = 8;
const alarmList = element('ul', 'alarms');
let listedAlarmEvents = -1;
updaters.push(() => {
  const events = run.events.filter((event) => event.kind === 'alarm');
  if (events.length === listedAlarmEvents) return;
  listedAlarmEvents = events.length;
  const rows = events.slice(-shownAlarmEvents).reverse();
  alarmList.replaceChildren(
    ...(rows.length === 0
      ? [element('li', 'cleared', 'No alarms so far')]
      : rows.map(({ tick, alarm, active }) =>
          element(
            'li',
            active ? 'in' : 'cleared',
            `${formatClock(tick / stepsPerSecond)}  ${alarmNames[alarm]}${active ? '' : ', cleared'}`,
          ),
        )),
  );
});

const tripMessages: Record<Trip, string> = {
  lowLowLevel:
    'Reactor trip: two level channels at or below 21%. The run is over. Restart to try again.',
  highHighLevel:
    'Turbine trip and feedwater isolation: two level channels at or above 78%. The run is over. Restart to try again.',
};
updaters.push(({ trip }) => {
  if (trip !== null) message.textContent = tripMessages[trip];
});

function saveLog(): void {
  const url = URL.createObjectURL(new Blob([encodeLog(run.log())], { type: 'application/json' }));
  const link = element('a', '');
  link.href = url;
  link.download = `off-normal-run-${latest.tick}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function render(): void {
  for (const update of updaters) update(latest);
  trends.redraw();
}

function advance(steps: number): void {
  for (let i = 0; i < steps && latest.trip === null; i++) {
    run.step();
    latest = run.panel();
    if (latest.tick % stepsPerSecond === 0) trends.record(latest);
  }
}

let previousFrameMs: number | undefined;
function frame(nowMs: number): void {
  const elapsedS = (nowMs - (previousFrameMs ?? nowMs)) / 1000;
  previousFrameMs = nowMs;
  const steps = clock.stepsForFrame(elapsedS, speed);
  if (steps > 0 && latest.trip === null) {
    advance(steps);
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
    button('Save log', 'flat', saveLog),
    button('Restart', 'flat', restart),
  ),
  element(
    'p',
    'intro',
    'Keep steam generator level between the two dashed lines. The controllers start in auto: change turbine load and watch them work, or take the feed valve in manual and try it yourself. Every reading comes from an instrument, not from the plant itself.',
  ),
  message,
  element(
    'section',
    'panel',
    element(
      'article',
      'card',
      element('h2', '', 'Controls'),
      demandControl(
        'Turbine load',
        ({ demands }) => demands.turbineLoadFrac,
        (loadFrac) => ({ kind: 'setTurbineLoad', loadFrac }),
      ),
      selector(
        'Feed valve control',
        modes,
        ({ feedValveMode }) => feedValveMode,
        (mode) => ({ kind: 'setFeedValveMode', mode }),
      ),
      demandControl(
        'Feed valve demand',
        ({ demands }) => demands.feedValveFrac,
        (demandFrac) => ({ kind: 'setFeedValve', demandFrac }),
        ({ feedValveMode }) => feedValveMode,
      ),
      selector(
        'Feed pump control',
        modes,
        ({ feedPumpMode }) => feedPumpMode,
        (mode) => ({ kind: 'setFeedPumpMode', mode }),
      ),
      demandControl(
        'Feed pump speed demand',
        ({ demands }) => demands.feedPumpSpeedFrac,
        (speedFrac) => ({ kind: 'setFeedPumpSpeed', speedFrac }),
        ({ feedPumpMode }) => feedPumpMode,
      ),
      selector(
        'Controlling level channel',
        threeChannels,
        ({ levelChannel }) => levelChannel,
        (channel) => ({ kind: 'selectLevelChannel', channel }),
      ),
      selector(
        'Controlling steam flow channel',
        twoChannels,
        ({ steamFlowChannel }) => steamFlowChannel,
        (channel) => ({ kind: 'selectSteamFlowChannel', channel }),
      ),
      selector(
        'Controlling feed flow channel',
        twoChannels,
        ({ feedFlowChannel }) => feedFlowChannel,
        (channel) => ({ kind: 'selectFeedFlowChannel', channel }),
      ),
    ),
    element(
      'div',
      'stack',
      element(
        'article',
        'card',
        element('h2', '', 'Readings'),
        element(
          'div',
          'readings',
          reading('Level 1', '%', (d) => percent(d.narrowRangeLevel1, 1)),
          reading('Level 2', '%', (d) => percent(d.narrowRangeLevel2, 1)),
          reading('Level 3', '%', (d) => percent(d.narrowRangeLevel3, 1)),
          reading('Steam pressure 1', 'MPa', (d) => megapascals(d.steamPressure1)),
          reading('Steam pressure 2', 'MPa', (d) => megapascals(d.steamPressure2)),
          reading('Steam pressure 3', 'MPa', (d) => megapascals(d.steamPressure3)),
          reading('Steam flow 1', 'kg/s', (d) => d.steamFlow1.toFixed(0)),
          reading('Steam flow 2', 'kg/s', (d) => d.steamFlow2.toFixed(0)),
          reading('Wide-range level', '%', (d) => percent(d.wideRangeLevel, 1)),
          reading('Feed flow 1', 'kg/s', (d) => d.feedFlow1.toFixed(0)),
          reading('Feed flow 2', 'kg/s', (d) => d.feedFlow2.toFixed(0)),
          reading('Feed valve position', '%', (d) => percent(d.feedValvePosition)),
          reading('Feed pump speed', '%', (d) => percent(d.feedPumpSpeed)),
          reading('Feed pump discharge', 'MPa', (d) => megapascals(d.feedPumpDischargePressure)),
        ),
      ),
      element('article', 'card', element('h2', '', 'Alarms, newest first'), alarmList),
    ),
  ),
  trends.root,
);
trends.mount();
setSpeed(1);
restart();
requestAnimationFrame(frame);

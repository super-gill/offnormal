import type { ControlMode, ControlSettings, OperatorCommand } from '../sim/controls.ts';
import type { PanelSnapshot } from '../sim/simulation.ts';
import { button, element } from './dom.ts';
import { createFieldOperatorPanel } from './fieldOperator.ts';
import { percent } from './format.ts';

export interface Controls {
  root: HTMLElement;
  update(snapshot: PanelSnapshot): void;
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

/** Every plant control, always on screen. Each press acts at once. */
export function createControls(
  operate: (command: OperatorCommand) => void,
  /** How fast turbine load answers the buttons, or undefined for at once. */
  loadRatePerMinute: () => number | undefined,
): Controls {
  const updaters: ((snapshot: PanelSnapshot) => void)[] = [];

  /** A row where exactly one button is pressed. */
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

  /** Raise and lower buttons for a demand. They are dead while its controller is in auto. */
  function demand(
    label: string,
    readDemand: (snapshot: PanelSnapshot) => number,
    command: (frac: number) => OperatorCommand,
    readMode: (settings: ControlSettings) => ControlMode = () => 'manual',
  ): HTMLElement {
    const text = element('span', 'demand');
    let demandFrac = 0;
    updaters.push((snapshot) => {
      demandFrac = readDemand(snapshot);
      text.textContent = `${(demandFrac * 100).toFixed(0)}%`;
    });
    const press = (changePercent: number): HTMLButtonElement => {
      const change = `${changePercent > 0 ? '+' : '\u2212'}${Math.abs(changePercent)}`;
      const node = button(change, 'raised', () => {
        operate(command(demandFrac + changePercent / 100));
      });
      node.setAttribute('aria-label', `${label} ${change}%`);
      updaters.push(({ settings }) => {
        node.disabled = readMode(settings) === 'auto';
      });
      return node;
    };
    return element('div', 'demand-row', press(-5), press(-1), text, press(1), press(5));
  }

  const fieldOperator = createFieldOperatorPanel(operate);
  updaters.push((snapshot) => {
    fieldOperator.update(snapshot);
  });

  const loadStatus = element('span', 'label');
  updaters.push(({ demands, loadRamp }) => {
    loadStatus.textContent = loadRamp === null ? '' : `now ${percent(demands.turbineLoadFrac, 1)}%`;
  });

  const root = element(
    'section',
    'controls card',
    element('h2', 'load-title', 'Turbine load', loadStatus),
    demand(
      'Turbine load',
      ({ demands, loadRamp }) => loadRamp?.targetFrac ?? demands.turbineLoadFrac,
      (loadFrac) => {
        const ratePerMinute = loadRatePerMinute();
        return {
          kind: 'setTurbineLoad',
          loadFrac,
          ...(ratePerMinute === undefined ? {} : { ratePerMinute }),
        };
      },
    ),
    selector(
      'Feed valve',
      modes,
      ({ feedValveMode }) => feedValveMode,
      (mode) => ({ kind: 'setFeedValveMode', mode }),
    ),
    demand(
      'Feed valve demand',
      ({ demands }) => demands.feedValveFrac,
      (demandFrac) => ({ kind: 'setFeedValve', demandFrac }),
      ({ feedValveMode }) => feedValveMode,
    ),
    selector(
      'Feed pump',
      modes,
      ({ feedPumpMode }) => feedPumpMode,
      (mode) => ({ kind: 'setFeedPumpMode', mode }),
    ),
    demand(
      'Feed pump speed demand',
      ({ demands }) => demands.feedPumpSpeedFrac,
      (speedFrac) => ({ kind: 'setFeedPumpSpeed', speedFrac }),
      ({ feedPumpMode }) => feedPumpMode,
    ),
    element('h2', '', 'Instruments the controllers use'),
    selector(
      'Level',
      threeChannels,
      ({ levelChannel }) => levelChannel,
      (channel) => ({ kind: 'selectLevelChannel', channel }),
    ),
    selector(
      'Steam flow',
      twoChannels,
      ({ steamFlowChannel }) => steamFlowChannel,
      (channel) => ({ kind: 'selectSteamFlowChannel', channel }),
    ),
    selector(
      'Feed flow',
      twoChannels,
      ({ feedFlowChannel }) => feedFlowChannel,
      (channel) => ({ kind: 'selectFeedFlowChannel', channel }),
    ),
    fieldOperator.root,
  );
  return {
    root,
    update(snapshot) {
      for (const update of updaters) update(snapshot);
    },
  };
}

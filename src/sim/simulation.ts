import {
  type DisplayedValues,
  type Instruments,
  createInstruments,
} from '../instruments/instruments.ts';
import { deriveRatedCoefficients } from './components/steamLine.ts';
import { createControllers, selectedReadings } from './controllers.ts';
import {
  type ControlSettings,
  type ControlState,
  type LoadRamp,
  type SimCommand,
  applyToControls,
  initialControlSettings,
  stepLoadRamp,
} from './controls.ts';
import {
  type FieldErrand,
  type FieldReport,
  type FieldReportRecord,
  createFieldOperator,
} from './fieldOperator.ts';
import { clamp } from './numeric.ts';
import {
  type PlantDemands,
  type PlantSnapshot,
  plantSnapshot,
  steadyPlant,
  stepPlant,
} from './plant.ts';
import { type PlantConfig, validatePlantConfig } from './plantConfig.ts';
import {
  type AlarmEvent,
  type AlarmId,
  type Trip,
  detectTrip,
  evaluateAlarms,
} from './protection.ts';
import { createRng } from './rng.ts';

export const stepsPerSecond = 10;
export const stepS = 1 / stepsPerSecond;

export interface AppliedCommand {
  tick: number;
  command: SimCommand;
}

/** Everything the control room can know. */
export interface PanelSnapshot {
  tick: number;
  timeS: number;
  displayed: DisplayedValues;
  /** What the plant has been told to do, including commands still queued. */
  demands: PlantDemands;
  settings: ControlSettings;
  loadRamp: LoadRamp | null;
  alarms: ReadonlySet<AlarmId>;
  /** Where the field operator has been sent, or null when free. */
  fieldErrand: FieldErrand | null;
  fieldReports: readonly FieldReport[];
  /** Set once, when the protection system ends the run. */
  trip: Trip | null;
}

export interface SimSnapshot extends PanelSnapshot {
  /** The truth. Only the log, the debrief and tests may read it. */
  plant: PlantSnapshot;
}

export interface SimOptions {
  config: PlantConfig;
  seed: number;
  initialLoadFrac: number;
}

export interface Simulation {
  /** Every command so far, stamped with the tick it took effect on. */
  readonly appliedCommands: readonly AppliedCommand[];
  /** Every alarm coming in or clearing. */
  readonly alarmEvents: readonly AlarmEvent[];
  /** Field reports beside the true values. Not for the panel. */
  readonly fieldRecords: readonly FieldReportRecord[];
  /** Queues a command for the start of the next step. */
  send(command: SimCommand): void;
  /** Runs one step. Does nothing once the plant has tripped. */
  step(): void;
  panel(): PanelSnapshot;
  snapshot(): SimSnapshot;
}

function requireFiniteNumbers(command: SimCommand): void {
  const values = Object.values(
    command.kind === 'injectChannelFault' ? command.fault : command,
  ) as unknown[];
  if (values.some((value) => typeof value === 'number' && !Number.isFinite(value))) {
    throw new RangeError(`${command.kind} needs finite values`);
  }
}

export function createSimulation({ config, seed, initialLoadFrac }: SimOptions): Simulation {
  validatePlantConfig(config);
  const plantConfig = structuredClone(config);
  const rated = deriveRatedCoefficients(plantConfig);
  const initial = steadyPlant(plantConfig, rated, initialLoadFrac);
  let state = initial.state;
  let truth = plantSnapshot(plantConfig, rated, state);
  let control: ControlState = {
    demands: initial.demands,
    settings: initialControlSettings,
    loadRamp: null,
  };
  let alarms: ReadonlySet<AlarmId> = new Set();
  let trip: Trip | null = null;
  let tick = 0;
  let queue: SimCommand[] = [];
  const instruments: Instruments = createInstruments(
    plantConfig,
    createRng(seed),
    truth,
    control.demands,
  );
  const controllers = createControllers(plantConfig, control, stepS);
  const fieldOperator = createFieldOperator(plantConfig.fieldOperator, seed, stepsPerSecond);
  const appliedCommands: AppliedCommand[] = [];
  const alarmEvents: AlarmEvent[] = [];

  const applyFault = (command: SimCommand): void => {
    if (command.kind === 'injectFeedValveStiction') {
      const breakawayFrac = clamp(command.breakawayFrac, 0, 1);
      state = { ...state, feedValve: { ...state.feedValve, breakawayFrac } };
    } else if (command.kind === 'injectChannelFault') {
      instruments.injectFault(command.channel, command.fault);
    }
  };

  const updateAlarms = (displayed: DisplayedValues): void => {
    const next = evaluateAlarms(
      plantConfig,
      displayed,
      selectedReadings(plantConfig, displayed, control.settings),
      control.demands.feedValveFrac,
      alarms,
    );
    for (const alarm of next.symmetricDifference(alarms)) {
      alarmEvents.push({ tick, alarm, active: next.has(alarm) });
    }
    alarms = next;
  };

  const panel = (): PanelSnapshot => ({
    tick,
    timeS: tick / stepsPerSecond,
    displayed: instruments.displayed(),
    ...queue.reduce((current, command) => applyToControls(plantConfig, current, command), control),
    alarms,
    fieldErrand: fieldOperator.errand,
    fieldReports: fieldOperator.records.map(({ tick: reportedAt, task, reportedFrac }) => ({
      tick: reportedAt,
      task,
      reportedFrac,
    })),
    trip,
  });

  return {
    appliedCommands,
    alarmEvents,
    fieldRecords: fieldOperator.records,
    send(command) {
      requireFiniteNumbers(command);
      queue.push(structuredClone(command));
    },
    step() {
      if (trip !== null) return;
      const commands = queue;
      queue = [];
      for (const command of commands) {
        control = applyToControls(plantConfig, control, command);
        applyFault(command);
        if (command.kind === 'sendFieldOperator') fieldOperator.send(command.task, tick);
        appliedCommands.push({ tick, command });
      }
      control = stepLoadRamp(control, stepS);
      state = stepPlant(plantConfig, rated, state, control.demands, stepS);
      truth = plantSnapshot(plantConfig, rated, state);
      tick += 1;

      instruments.step(truth, control.demands, stepS);
      const displayed = instruments.displayed();
      control = controllers.step(displayed, control);
      updateAlarms(displayed);
      fieldOperator.step(truth, tick);
      trip = detectTrip(plantConfig, displayed);
    },
    panel,
    snapshot: () => ({ ...panel(), plant: truth }),
  };
}

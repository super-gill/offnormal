import packageInfo from '../../package.json' with { type: 'json' };
import type { SimCommand } from '../sim/controls.ts';
import {
  type PanelSnapshot,
  type SimOptions,
  type SimSnapshot,
  createSimulation,
  stepsPerSecond,
} from '../sim/simulation.ts';
import { type RunEvent, type RunHeader, type RunLog, logSchemaVersion } from './runLog.ts';
import { createSampleColumns } from './sampleColumns.ts';

export interface RunOptions extends SimOptions {
  scenario: RunHeader['scenario'];
}

export interface RecordedRun {
  /** A player action. The view is the screen or trend they had open. */
  act(command: SimCommand, view: string): void;
  /** Something the scenario does to the plant. */
  inject(command: SimCommand): void;
  step(): void;
  panel(): PanelSnapshot;
  readonly events: readonly RunEvent[];
  log(): RunLog;
}

function flatten({ plant, displayed, demands }: SimSnapshot): Record<string, number> {
  const named = (prefix: string, values: object): [string, number][] =>
    (Object.entries(values) as [string, number][]).map(([key, v]) => [`${prefix}.${key}`, v]);
  return Object.fromEntries([
    ...named('true', plant),
    ...named('displayed', displayed),
    ...named('demand', demands),
  ]);
}

/** A simulation that records every step and event from the first tick. */
export function createRecordedRun(options: RunOptions): RecordedRun {
  const { scenario, ...simOptions } = structuredClone(options);
  const sim = createSimulation(simOptions);
  const samples = createSampleColumns(Object.keys(flatten(sim.snapshot())));
  const events: RunEvent[] = [];
  /** Where each queued command came from, in the order they were sent. */
  let queuedSources: ({ kind: 'action'; view: string } | { kind: 'scenario' })[] = [];

  const sample = (): void => {
    samples.append(Object.values(flatten(sim.snapshot())));
  };
  sample();

  return {
    events,
    panel: () => sim.panel(),
    act(command, view) {
      sim.send(command);
      queuedSources.push({ kind: 'action', view });
    },
    inject(command) {
      sim.send(command);
      queuedSources.push({ kind: 'scenario' });
    },
    step() {
      if (sim.panel().trip !== null) return;
      const alarmsBefore = sim.alarmEvents.length;
      const reportsBefore = sim.fieldRecords.length;
      const commandsBefore = sim.appliedCommands.length;
      sim.step();
      const sources = queuedSources;
      queuedSources = [];
      sim.appliedCommands.slice(commandsBefore).forEach((applied, i) => {
        const source = sources[i];
        if (source) events.push({ ...source, ...applied });
      });
      for (const alarm of sim.alarmEvents.slice(alarmsBefore)) {
        events.push({ kind: 'alarm', ...alarm });
      }
      for (const record of sim.fieldRecords.slice(reportsBefore)) {
        events.push({ kind: 'fieldReport', ...record });
      }
      const { tick, trip } = sim.panel();
      if (trip !== null) events.push({ kind: 'trip', tick, trip });
      sample();
    },
    log: () => ({
      header: {
        schemaVersion: logSchemaVersion,
        simVersion: packageInfo.version,
        scenario,
        seed: simOptions.seed,
        initialLoadFrac: simOptions.initialLoadFrac,
        stepsPerSecond,
        config: simOptions.config,
      },
      events: [...events],
      sampleCount: samples.length,
      samples: Object.fromEntries(samples.signals.map((name) => [name, samples.column(name)])),
    }),
  };
}

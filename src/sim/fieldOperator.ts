import type { FieldTask } from './controls.ts';
import type { PlantSnapshot } from './plant.ts';
import type { PlantConfig } from './plantConfig.ts';
import { type Rng, createRng } from './rng.ts';

/** What the control room hears back. */
export interface FieldReport {
  tick: number;
  task: FieldTask;
  reportedFrac: number;
}

/** The report beside the truth, for the log and the debrief. */
export interface FieldReportRecord extends FieldReport {
  trueFrac: number;
  misread: boolean;
}

export interface FieldErrand {
  task: FieldTask;
  dueTick: number;
}

export interface FieldOperator {
  readonly errand: FieldErrand | null;
  readonly records: readonly FieldReportRecord[];
  /** Ignored while the operator is already out. */
  send(task: FieldTask, tick: number): void;
  step(truth: PlantSnapshot, tick: number): void;
}

/** Keeps the operator's luck apart from instrument noise, so sending one changes no reading. */
const seedOffset = 0x5f3759df;

export function createFieldOperator(
  config: PlantConfig['fieldOperator'],
  seed: number,
  stepsPerSecond: number,
): FieldOperator {
  const rng: Rng = createRng((seed ^ seedOffset) >>> 0);
  const records: FieldReportRecord[] = [];
  let errand: FieldErrand | null = null;

  return {
    get errand() {
      return errand;
    },
    records,
    send(task, tick) {
      errand ??= { task, dueTick: tick + Math.round(config.delayS * stepsPerSecond) };
    },
    step(truth, tick) {
      if (errand === null || tick < errand.dueTick) return;
      const { task } = errand;
      errand = null;
      const trueFrac = task === 'checkFeedValve' ? truth.feedValveFrac : truth.narrowRangeLevelFrac;
      const misread = rng.next() < config.misreadChance;
      const errorFrac = misread ? config.misreadFrac * (rng.next() < 0.5 ? -1 : 1) : 0;
      const marks = Math.round((trueFrac + errorFrac) / config.gaugeMarkFrac);
      const reportedFrac = Math.min(Math.max(marks * config.gaugeMarkFrac, 0), 1);
      records.push({ tick, task, reportedFrac, trueFrac, misread });
    },
  };
}

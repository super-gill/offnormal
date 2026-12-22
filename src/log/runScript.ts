import type { SimCommand } from '../sim/controls.ts';
import type { PlantConfig } from '../sim/plantConfig.ts';
import { stepsPerSecond } from '../sim/simulation.ts';
import { type RecordedRun, createRecordedRun } from './recordedRun.ts';
import { hashText } from './runLog.ts';

/** A run written down in advance: what the scenario and the player do, and when. */
export interface RunScript {
  id: string;
  seed: number;
  initialLoadFrac: number;
  durationS: number;
  /** In time order. */
  steps: { atS: number; by: 'player' | 'scenario'; command: SimCommand }[];
}

export function runScript(script: RunScript, config: PlantConfig): RecordedRun {
  const { id, seed, initialLoadFrac, durationS, steps } = script;
  const run = createRecordedRun({
    config,
    seed,
    initialLoadFrac,
    scenario: { id, hash: hashText(JSON.stringify(script)) },
  });
  let next = 0;
  for (let tick = 0; tick < durationS * stepsPerSecond; tick++) {
    for (let step = steps[next]; step && step.atS * stepsPerSecond <= tick; step = steps[++next]) {
      if (step.by === 'player') run.act(step.command, 'script');
      else run.inject(step.command);
    }
    run.step();
  }
  return run;
}

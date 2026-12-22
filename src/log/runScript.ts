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

export interface ScriptedRun extends RecordedRun {
  /** True once the time is up or the plant has tripped. Stepping then does nothing. */
  readonly finished: boolean;
}

/** A recorded run that plays its script as it goes, and still takes commands from a player. */
export function createScriptedRun(script: RunScript, config: PlantConfig): ScriptedRun {
  const { id, seed, initialLoadFrac, durationS, steps } = script;
  const run = createRecordedRun({
    config,
    seed,
    initialLoadFrac,
    scenario: { id, hash: hashText(JSON.stringify(script)) },
  });
  let next = 0;
  const isFinished = (): boolean => {
    const { tick, trip } = run.panel();
    return trip !== null || tick >= durationS * stepsPerSecond;
  };
  return {
    ...run,
    get finished() {
      return isFinished();
    },
    step() {
      if (isFinished()) return;
      const { tick } = run.panel();
      for (
        let step = steps[next];
        step && step.atS * stepsPerSecond <= tick;
        step = steps[++next]
      ) {
        if (step.by === 'player') run.act(step.command, 'script');
        else run.inject(step.command);
      }
      run.step();
    },
  };
}

export function runScript(script: RunScript, config: PlantConfig): ScriptedRun {
  const run = createScriptedRun(script, config);
  while (!run.finished) run.step();
  return run;
}

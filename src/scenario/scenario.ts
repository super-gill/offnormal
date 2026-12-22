import type { RunLog } from '../log/runLog.ts';
import type { RunScript } from '../log/runScript.ts';
import type { Trip } from '../sim/protection.ts';

/** True level has to stay this close to target, from this time until the end. */
export interface LevelGoal {
  targetFrac: number;
  bandFrac: number;
  fromS: number;
}

/** One shift: what happens, what the player is told, and what they learn afterwards. */
export interface Scenario {
  id: string;
  /** Must not give the fault away. */
  title: string;
  /** What the last shift says before leaving. */
  handover: string[];
  goal: string;
  levelGoal: LevelGoal;
  script: RunScript;
  /** For the debrief only. */
  answer: { cause: string; evidence: string; remedy: string };
}

export interface Outcome {
  trip: Trip | null;
  /** False when the player ended the shift before its time was up. */
  ranFullTime: boolean;
  /** The furthest true level got from target while the goal applied, or null if it never did. */
  worstLevelErrorFrac: number | null;
  goalMet: boolean;
}

export function judgeOutcome({ levelGoal, script }: Scenario, log: RunLog): Outcome {
  const { targetFrac, bandFrac, fromS } = levelGoal;
  const { events, header, sampleCount, samples } = log;
  const level = samples['true.narrowRangeLevelFrac'] ?? new Float32Array();
  const judged = level.subarray(fromS * header.stepsPerSecond);
  const worstLevelErrorFrac =
    judged.length === 0
      ? null
      : judged.reduce((worst, value) => Math.max(worst, Math.abs(value - targetFrac)), 0);
  const trip = events.find((event) => event.kind === 'trip')?.trip ?? null;
  const ranFullTime = sampleCount - 1 >= script.durationS * header.stepsPerSecond;
  return {
    trip,
    ranFullTime,
    worstLevelErrorFrac,
    goalMet:
      trip === null &&
      ranFullTime &&
      worstLevelErrorFrac !== null &&
      worstLevelErrorFrac <= bandFrac,
  };
}

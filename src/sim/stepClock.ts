import { stepsPerSecond } from './simulation.ts';

export type GameSpeed = 0 | 1 | 2 | 4;

export const maxStepsPerFrame = 50;

export interface StepClock {
  /** Whole sim steps to run for a frame that took this much real time. */
  stepsForFrame(elapsedS: number, speed: GameSpeed): number;
}

/**
 * Turns uneven frame times into whole fixed steps, carrying the remainder forward.
 * Time beyond the frame cap is dropped, so a slow machine falls behind instead of freezing.
 */
export function createStepClock(): StepClock {
  let pendingSteps = 0;
  return {
    stepsForFrame(elapsedS, speed) {
      pendingSteps += Math.max(elapsedS, 0) * speed * stepsPerSecond;
      if (pendingSteps >= maxStepsPerFrame) {
        pendingSteps = 0;
        return maxStepsPerFrame;
      }
      const steps = Math.floor(pendingSteps);
      pendingSteps -= steps;
      return steps;
    },
  };
}

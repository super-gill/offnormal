import { describe, expect, it } from 'vitest';
import {
  type FeedValveState,
  feedTrainForFlow,
  solveFeedFlowKgS,
  stepFeedValve,
} from '../src/sim/components/feedTrain.ts';
import { referencePlant } from '../src/sim/data/referencePlant.ts';
import { stepS } from '../src/sim/simulation.ts';

const steamPressurePa = 6.9e6;

function moveValve(state: FeedValveState, demandFrac: number, seconds: number): FeedValveState {
  let valve = state;
  for (let i = 0; i < seconds / stepS; i++) {
    valve = stepFeedValve(referencePlant.feedValve, valve, demandFrac, stepS);
  }
  return valve;
}

describe('feed flow', () => {
  it('delivers the flow the train was set up for', () => {
    const { speedFrac, valveFrac } = feedTrainForFlow(referencePlant, 300, steamPressurePa, 1e6);
    expect(solveFeedFlowKgS(referencePlant, speedFrac, valveFrac, steamPressurePa)).toBeCloseTo(
      300,
      6,
    );
  });

  it('rises with valve opening and pump speed, and falls with steam pressure', () => {
    const base = solveFeedFlowKgS(referencePlant, 1, 0.7, steamPressurePa);
    expect(solveFeedFlowKgS(referencePlant, 1, 0.8, steamPressurePa)).toBeGreaterThan(base);
    expect(solveFeedFlowKgS(referencePlant, 1.05, 0.7, steamPressurePa)).toBeGreaterThan(base);
    expect(solveFeedFlowKgS(referencePlant, 1, 0.7, steamPressurePa + 2e5)).toBeLessThan(base);
  });

  it('is zero with the valve shut or the pump too slow to beat steam pressure', () => {
    expect(solveFeedFlowKgS(referencePlant, 1, 0, steamPressurePa)).toBe(0);
    expect(solveFeedFlowKgS(referencePlant, 0.5, 1, steamPressurePa)).toBe(0);
  });
});

describe('feed valve', () => {
  const healthy: FeedValveState = { positionFrac: 0.5, breakawayFrac: 0, moving: false };
  const sticky: FeedValveState = { ...healthy, breakawayFrac: 0.05 };

  it('travels at its rate limit and stops on demand', () => {
    expect(moveValve(healthy, 0.8, 1).positionFrac).toBeCloseTo(0.6, 9);
    expect(moveValve(healthy, 0.8, 5)).toEqual({ ...healthy, positionFrac: 0.8 });
  });

  it('holds still when sticking until demand passes the breakaway point, then slips to demand', () => {
    expect(moveValve(sticky, 0.54, 60).positionFrac).toBe(0.5);
    const slipped = moveValve(sticky, 0.56, 5);
    expect(slipped.positionFrac).toBe(0.56);
    expect(moveValve(slipped, 0.52, 60).positionFrac).toBe(0.56);
  });
});

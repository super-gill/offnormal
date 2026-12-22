import { describe, expect, it } from 'vitest';
import { referencePlant } from '../src/sim/data/referencePlant.ts';
import type { PlantConfig } from '../src/sim/plantConfig.ts';
import {
  type SimSnapshot,
  type Simulation,
  createSimulation,
  stepsPerSecond,
} from '../src/sim/simulation.ts';

const program = 0.44;

function startSim(config: PlantConfig = referencePlant): Simulation {
  return createSimulation({ config, seed: 5, initialLoadFrac: 1 });
}

function run(sim: Simulation, seconds: number, onStep?: (snapshot: SimSnapshot) => void): void {
  for (let i = 0; i < seconds * stepsPerSecond; i++) {
    sim.step();
    if (onStep) onStep(sim.snapshot());
  }
}

describe('automatic control', () => {
  it('holds true level within 5% of program through a drop from 100% to 80% load', () => {
    const sim = startSim();
    let worstErrorFrac = 0;
    const watch = ({ plant }: SimSnapshot): void => {
      worstErrorFrac = Math.max(worstErrorFrac, Math.abs(plant.narrowRangeLevelFrac - program));
    };
    run(sim, 300, watch);
    expect(worstErrorFrac).toBeLessThan(0.005);
    sim.send({ kind: 'setTurbineLoad', loadFrac: 0.8 });
    run(sim, 1500, watch);
    expect(worstErrorFrac).toBeLessThan(0.05);
    const { plant, trip } = sim.snapshot();
    expect(trip).toBeNull();
    expect(plant.narrowRangeLevelFrac).toBeCloseTo(program, 2);
    expect(plant.feedPumpDischargePressurePa - plant.steamPressurePa).toBeCloseTo(1.03e6, -5);
  });

  it('ignores hand settings in auto and freezes demand on the change to manual', () => {
    const sim = startSim();
    run(sim, 10);
    const before = sim.panel().demands;
    sim.send({ kind: 'setFeedValve', demandFrac: 0.2 });
    sim.send({ kind: 'setFeedPumpSpeed', speedFrac: 0.2 });
    expect(sim.panel().demands).toEqual(before);
    sim.send({ kind: 'setFeedValveMode', mode: 'manual' });
    sim.send({ kind: 'setFeedPumpMode', mode: 'manual' });
    run(sim, 60);
    expect(sim.panel().demands).toEqual(before);
  });

  it('goes back to auto without a bump', () => {
    const sim = startSim();
    sim.send({ kind: 'setFeedValveMode', mode: 'manual' });
    sim.send({ kind: 'setFeedValve', demandFrac: 0.7 });
    run(sim, 30);
    sim.send({ kind: 'setFeedValveMode', mode: 'auto' });
    run(sim, 0.1);
    expect(sim.panel().demands.feedValveFrac).toBeCloseTo(0.7, 1);
  });

  it('bumps the valve when switched to a channel that disagrees', () => {
    const sim = startSim();
    const fault = { kind: 'offset', bias: 0.05 } as const;
    sim.send({ kind: 'injectChannelFault', channel: 'narrowRangeLevel3', fault });
    run(sim, 10);
    const before = sim.panel().demands.feedValveFrac;
    sim.send({ kind: 'selectLevelChannel', channel: 3 });
    run(sim, 0.1);
    expect(sim.panel().demands.feedValveFrac).toBeLessThan(before - 0.08);
  });
});

describe('faults in the running plant', () => {
  it('lowers true level when the controlling channel drifts high, until a real trip', () => {
    const sim = startSim();
    const fault = { kind: 'drift', ratePerMinute: 0.02 } as const;
    sim.send({ kind: 'injectChannelFault', channel: 'narrowRangeLevel2', fault });
    run(sim, 600);
    expect(sim.snapshot().plant.narrowRangeLevelFrac).toBeLessThan(program - 0.15);
    expect(sim.panel().displayed.narrowRangeLevel2).toBeCloseTo(program, 1);
    run(sim, 600);
    expect(sim.panel().trip).toBe('lowLowLevel');
  });

  it('recovers when the player selects a healthy channel', () => {
    const sim = startSim();
    const fault = { kind: 'drift', ratePerMinute: 0.02 } as const;
    sim.send({ kind: 'injectChannelFault', channel: 'narrowRangeLevel2', fault });
    run(sim, 400);
    sim.send({ kind: 'selectLevelChannel', channel: 1 });
    run(sim, 600);
    expect(sim.snapshot().plant.narrowRangeLevelFrac).toBeCloseTo(program, 2);
  });

  it('makes level hunt when the feed valve sticks', () => {
    const sim = startSim();
    sim.send({ kind: 'injectFeedValveStiction', breakawayFrac: 0.08 });
    run(sim, 600);
    let low = 1;
    let high = 0;
    run(sim, 600, ({ plant }) => {
      low = Math.min(low, plant.narrowRangeLevelFrac);
      high = Math.max(high, plant.narrowRangeLevelFrac);
    });
    expect(high - low).toBeGreaterThan(0.01);
  });

  it('can show where the valve was told to go instead of where it is', () => {
    const readingWithStuckStem = (feedValvePositionReads: 'demand' | 'actual'): number => {
      const sim = startSim({ ...referencePlant, feedValvePositionReads });
      sim.send({ kind: 'injectFeedValveStiction', breakawayFrac: 1 });
      sim.send({ kind: 'setFeedValveMode', mode: 'manual' });
      sim.send({ kind: 'setFeedValve', demandFrac: 0.6 });
      run(sim, 10);
      return sim.panel().displayed.feedValvePosition;
    };
    expect(readingWithStuckStem('demand')).toBeCloseTo(0.6, 1);
    expect(readingWithStuckStem('actual')).toBeCloseTo(0.75, 1);
  });
});

describe('trips', () => {
  it('needs two channels, and believes them even when they are wrong', () => {
    const sim = startSim();
    const fault = { kind: 'failHigh' } as const;
    sim.send({ kind: 'injectChannelFault', channel: 'narrowRangeLevel1', fault });
    run(sim, 30);
    expect(sim.panel().trip).toBeNull();
    sim.send({ kind: 'injectChannelFault', channel: 'narrowRangeLevel3', fault });
    run(sim, 1);
    expect(sim.panel().trip).toBe('highHighLevel');
    expect(sim.snapshot().plant.narrowRangeLevelFrac).toBeCloseTo(program, 1);
  });

  it('ends the run', () => {
    const sim = startSim();
    sim.send({ kind: 'setFeedValveMode', mode: 'manual' });
    sim.send({ kind: 'setFeedValve', demandFrac: 0 });
    run(sim, 60);
    const ended = sim.snapshot();
    expect(ended.trip).toBe('lowLowLevel');
    run(sim, 10);
    expect(sim.snapshot()).toEqual(ended);
  });
});

describe('alarms', () => {
  it('stay quiet in a healthy steady plant', () => {
    const sim = startSim();
    run(sim, 1800);
    expect(sim.alarmEvents).toEqual([]);
  });

  it('come in once for a drifting channel, without chattering', () => {
    const sim = startSim();
    const fault = { kind: 'drift', ratePerMinute: 0.01 } as const;
    sim.send({ kind: 'injectChannelFault', channel: 'narrowRangeLevel1', fault });
    run(sim, 600);
    expect(sim.alarmEvents).toHaveLength(1);
    expect(sim.alarmEvents[0]).toMatchObject({ alarm: 'levelChannelDeviation', active: true });
  });

  it('clear when the cause goes away', () => {
    const sim = startSim();
    sim.send({ kind: 'setTurbineLoad', loadFrac: 0.8 });
    run(sim, 600);
    expect(sim.alarmEvents.map(({ alarm, active }) => [alarm, active])).toEqual([
      ['flowMismatch', true],
      ['flowMismatch', false],
    ]);
  });

  it('cover level either side of program and the valve at its limit', () => {
    const alarmsAt = (demandFrac: number): string[] => {
      const sim = startSim();
      sim.send({ kind: 'setFeedValveMode', mode: 'manual' });
      sim.send({ kind: 'setFeedValve', demandFrac });
      run(sim, 240);
      return sim.alarmEvents.map(({ alarm }) => alarm);
    };
    expect(alarmsAt(0)).toEqual(expect.arrayContaining(['levelLow', 'feedValveAtLimit']));
    expect(alarmsAt(1)).toEqual(expect.arrayContaining(['levelHigh', 'feedValveAtLimit']));
  });
});

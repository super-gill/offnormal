import { describe, expect, it } from 'vitest';
import { referencePlant } from '../src/sim/data/referencePlant.ts';
import { validatePlantConfig } from '../src/sim/plantConfig.ts';
import { createRng } from '../src/sim/rng.ts';
import { createSimulation } from '../src/sim/simulation.ts';
import { createStepClock, maxStepsPerFrame } from '../src/sim/stepClock.ts';

describe('simulation', () => {
  const start = (seed = 7) => {
    const sim = createSimulation({ config: referencePlant, seed, initialLoadFrac: 1 });
    sim.send({ kind: 'setFeedValveMode', mode: 'manual' });
    return sim;
  };

  it('applies commands at the start of the next step, stamped with that tick', () => {
    const sim = start();
    sim.step();
    const before = sim.snapshot();
    sim.send({ kind: 'setFeedValve', demandFrac: 0.5 });
    expect(sim.snapshot().plant).toEqual(before.plant);
    expect(sim.snapshot().demands.feedValveFrac).toBe(0.5);
    sim.step();
    expect(sim.snapshot().plant.feedValveFrac).toBeLessThan(before.plant.feedValveFrac);
    expect(sim.appliedCommands.slice(1)).toEqual([
      { tick: 1, command: { kind: 'setFeedValve', demandFrac: 0.5 } },
    ]);
  });

  it('gives identical results for identical commands', () => {
    const play = (seed: number) => {
      const sim = start(seed);
      for (let i = 0; i < 3000; i++) {
        if (i === 100) sim.send({ kind: 'setTurbineLoad', loadFrac: 0.9 });
        if (i === 900) sim.send({ kind: 'injectFeedValveStiction', breakawayFrac: 0.03 });
        if (i === 1000) {
          const fault = { kind: 'drift', ratePerMinute: 0.01 } as const;
          sim.send({ kind: 'injectChannelFault', channel: 'narrowRangeLevel2', fault });
        }
        if (i === 1200) sim.send({ kind: 'setFeedValve', demandFrac: 0.68 });
        sim.step();
      }
      return sim.snapshot();
    };
    expect(play(7)).toEqual(play(7));
    expect(play(7).displayed).not.toEqual(play(8).displayed);
  });

  it('refuses a command that is not a finite number', () => {
    expect(() => {
      start().send({ kind: 'setTurbineLoad', loadFrac: NaN });
    }).toThrow(RangeError);
  });
});

describe('step clock', () => {
  it('carries leftover time into the next frame', () => {
    const clock = createStepClock();
    expect([0.0625, 0.0625, 0.0625, 0.0625].map((s) => clock.stepsForFrame(s, 1))).toEqual([
      0, 1, 0, 1,
    ]);
  });

  it('scales with game speed and stops when paused', () => {
    const clock = createStepClock();
    expect(clock.stepsForFrame(0.5, 4)).toBe(20);
    expect(clock.stepsForFrame(10, 0)).toBe(0);
  });

  it('caps a slow frame and drops the backlog', () => {
    const clock = createStepClock();
    expect(clock.stepsForFrame(60, 1)).toBe(maxStepsPerFrame);
    expect(clock.stepsForFrame(0, 1)).toBe(0);
  });
});

describe('seeded random', () => {
  const draw = (seed: number) => {
    const rng = createRng(seed);
    return Array.from({ length: 10_000 }, () => rng.next());
  };

  it('repeats for the same seed and differs for another', () => {
    expect(draw(42)).toEqual(draw(42));
    expect(draw(42)).not.toEqual(draw(43));
  });

  it('stays in range and averages one half', () => {
    const values = draw(1);
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(values.reduce((sum, v) => sum + v, 0) / values.length).toBeCloseTo(0.5, 1);
  });

  it('refuses a seed it cannot represent', () => {
    expect(() => createRng(1.5)).toThrow(RangeError);
    expect(() => createRng(-1)).toThrow(RangeError);
  });
});

describe('plant configuration', () => {
  it('accepts the reference plant', () => {
    expect(() => {
      validatePlantConfig(referencePlant);
    }).not.toThrow();
  });

  it('names the value that is wrong', () => {
    const broken = structuredClone(referencePlant);
    broken.steamGenerator.riserVolumeM3 = NaN;
    expect(() => {
      validatePlantConfig(broken);
    }).toThrow('steamGenerator.riserVolumeM3');
    const negative = structuredClone(referencePlant);
    negative.primary.tempLagS = 0;
    expect(() => {
      validatePlantConfig(negative);
    }).toThrow('primary.tempLagS');
  });
});

import { describe, expect, it } from 'vitest';
import {
  type ChannelConfig,
  type ChannelFault,
  settledChannel,
  stepChannel,
  withFault,
} from '../src/instruments/channel.ts';
import { createRng } from '../src/sim/rng.ts';
import { stepS, stepsPerSecond } from '../src/sim/simulation.ts';

const quiet: ChannelConfig = {
  lagS: 1,
  noiseSigma: 0,
  resolution: 0.001,
  refreshS: 0.5,
  rangeLow: 0,
  rangeHigh: 1,
};

/** Displayed value at each step, for a channel that starts settled on the first true value. */
function readings(
  config: ChannelConfig,
  fault: ChannelFault,
  seconds: number,
  truth: (timeS: number) => number,
): number[] {
  const rng = createRng(1);
  let channel = withFault(settledChannel(config, truth(0)), fault);
  return Array.from({ length: seconds * stepsPerSecond }, (_, i) => {
    channel = stepChannel(config, channel, truth((i + 1) * stepS), rng, stepS);
    return channel.displayed;
  });
}

const steady = () => 0.44;
const rising = (timeS: number) => 0.4 + timeS * 0.005;

describe('healthy channel', () => {
  it('follows the true value after its lag', () => {
    const values = readings(quiet, { kind: 'healthy' }, 10, (t) => (t > 0 ? 0.6 : 0.4));
    expect(values[5]).toBeLessThan(0.55);
    expect(values.at(-1)).toBe(0.6);
  });

  it('has noise of the configured size and no bias', () => {
    const noisy = { ...quiet, noiseSigma: 0.01, refreshS: stepS };
    const values = readings(noisy, { kind: 'healthy' }, 1000, steady);
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
    expect(mean).toBeCloseTo(0.44, 3);
    expect(Math.sqrt(variance)).toBeCloseTo(0.01, 3);
  });

  it('changes only when it refreshes, in steps of its resolution', () => {
    const values = readings(quiet, { kind: 'healthy' }, 20, rising);
    const changes = values.flatMap((v, i) => (i > 0 && v !== values[i - 1] ? [i] : []));
    expect(changes.every((i) => (i + 1) % 5 === 0)).toBe(true);
    expect(values.every((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-9)).toBe(true);
  });

  it('stays inside its range', () => {
    expect(readings(quiet, { kind: 'healthy' }, 10, () => 1.4).at(-1)).toBe(1);
  });
});

describe('channel faults', () => {
  it('drifts further from the truth every minute', () => {
    const values = readings(quiet, { kind: 'drift', ratePerMinute: 0.05 }, 120, steady);
    expect(values[60 * stepsPerSecond - 1]).toBeCloseTo(0.49, 3);
    expect(values.at(-1)).toBeCloseTo(0.54, 3);
  });

  it('holds a fixed offset', () => {
    expect(readings(quiet, { kind: 'offset', bias: 0.03 }, 10, steady).at(-1)).toBeCloseTo(0.47, 9);
  });

  it('sticks flat while the truth moves', () => {
    const noisy = { ...quiet, noiseSigma: 0.01 };
    expect(new Set(readings(noisy, { kind: 'stuck' }, 60, rising))).toEqual(new Set([0.4]));
  });

  it('fails to either end of its range', () => {
    expect(readings(quiet, { kind: 'failHigh' }, 1, steady).at(-1)).toBe(1);
    expect(readings(quiet, { kind: 'failLow' }, 1, steady).at(-1)).toBe(0);
  });

  it('goes stale, updating only at the slower rate', () => {
    const values = readings(quiet, { kind: 'stale', refreshS: 20 }, 60, rising);
    expect(new Set(values).size).toBe(4);
  });
});

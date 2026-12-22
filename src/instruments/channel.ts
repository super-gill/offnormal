import { clamp } from '../sim/numeric.ts';
import type { Rng } from '../sim/rng.ts';

export interface ChannelConfig {
  lagS: number;
  noiseSigma: number;
  /** Smallest change the display can show. */
  resolution: number;
  refreshS: number;
  rangeLow: number;
  rangeHigh: number;
}

export type ChannelFault =
  | { kind: 'healthy' }
  | { kind: 'drift'; ratePerMinute: number }
  | { kind: 'offset'; bias: number }
  | { kind: 'stuck' }
  | { kind: 'failHigh' }
  | { kind: 'failLow' }
  | { kind: 'stale'; refreshS: number };

export interface ChannelState {
  lagged: number;
  displayed: number;
  fault: ChannelFault;
  faultAgeS: number;
  sinceRefreshS: number;
}

const refreshToleranceS = 1e-6;

function display(config: ChannelConfig, value: number): number {
  const inRange = clamp(value, config.rangeLow, config.rangeHigh);
  return Math.round(inRange / config.resolution) * config.resolution;
}

/** A channel that has settled on a steady value. */
export function settledChannel(config: ChannelConfig, sensed: number): ChannelState {
  return {
    lagged: sensed,
    displayed: display(config, sensed),
    fault: { kind: 'healthy' },
    faultAgeS: 0,
    sinceRefreshS: 0,
  };
}

export function withFault(state: ChannelState, fault: ChannelFault): ChannelState {
  return { ...state, fault, faultAgeS: 0 };
}

/**
 * Standard normal value from twelve uniform ones. Uses only sums, so every browser gets the same
 * bits, which Math.log and Math.cos do not promise.
 */
function drawNormal(rng: Rng): number {
  let sum = -6;
  for (let i = 0; i < 12; i++) sum += rng.next();
  return sum;
}

function faultedReading(config: ChannelConfig, state: ChannelState, noise: number): number {
  const { fault, lagged, faultAgeS } = state;
  switch (fault.kind) {
    case 'healthy':
    case 'stale':
      return lagged + noise;
    case 'drift':
      return lagged + (fault.ratePerMinute * faultAgeS) / 60 + noise;
    case 'offset':
      return lagged + fault.bias + noise;
    case 'stuck':
      return state.displayed;
    case 'failHigh':
      return config.rangeHigh;
    case 'failLow':
      return config.rangeLow;
  }
}

/** One step of sense, lag, fault, noise, then quantise and hold. */
export function stepChannel(
  config: ChannelConfig,
  previous: ChannelState,
  sensed: number,
  rng: Rng,
  stepS: number,
): ChannelState {
  // Drawn every step whatever the fault, so a fault on one channel never changes another's noise.
  const noise = drawNormal(rng) * config.noiseSigma;
  const state: ChannelState = {
    ...previous,
    lagged: previous.lagged + (sensed - previous.lagged) * Math.min(stepS / config.lagS, 1),
    faultAgeS: previous.faultAgeS + stepS,
    sinceRefreshS: previous.sinceRefreshS + stepS,
  };
  const refreshS = state.fault.kind === 'stale' ? state.fault.refreshS : config.refreshS;
  if (state.sinceRefreshS < refreshS - refreshToleranceS) return state;
  return {
    ...state,
    displayed: display(config, faultedReading(config, state, noise)),
    sinceRefreshS: 0,
  };
}
